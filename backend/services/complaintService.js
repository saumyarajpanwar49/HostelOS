const { query, withTransaction } = require('../config/db');
const { AppError } = require('../utils/errors');
const { logActivity } = require('../utils/activityLogger');

function mapComplaintRow(row, updates = undefined) {
  const mapped = {
    id: row.id,
    ticketNo: row.ticket_no,
    studentId: row.student_id,
    studentRoll: row.student_roll || '',
    studentName: row.student_name || '',
    category: row.category,
    title: row.title,
    description: row.description,
    priority: row.priority,
    status: row.status,
    assignedTo: row.assigned_to || 'Unassigned',
    resolutionNotes: row.resolution_notes || '',
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    updatedAt: row.updated_at
  };
  if (updates !== undefined) {
    mapped.updates = updates;
  }
  return mapped;
}

async function getComplaints(filters = {}) {
  const params = [];
  const conditions = [];

  if (filters.studentId) {
    params.push(parseInt(filters.studentId, 10));
    conditions.push(`c.student_id = $${params.length}`);
  }
  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conditions.push(`LOWER(c.status) = LOWER($${params.length})`);
  }
  if (filters.priority && filters.priority !== 'all') {
    params.push(filters.priority);
    conditions.push(`LOWER(c.priority) = LOWER($${params.length})`);
  }
  if (filters.category && filters.category !== 'all') {
    params.push(filters.category);
    conditions.push(`LOWER(c.category) = LOWER($${params.length})`);
  }
  if (filters.q) {
    params.push(`%${filters.q.trim().toLowerCase()}%`);
    conditions.push(`(
      LOWER(c.ticket_no) LIKE $${params.length}
      OR LOWER(c.title) LIKE $${params.length}
      OR LOWER(c.description) LIKE $${params.length}
      OR LOWER(s.name) LIKE $${params.length}
      OR LOWER(s.roll_no) LIKE $${params.length}
    )`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await query(
    `SELECT c.*, s.roll_no AS student_roll, s.name AS student_name
     FROM complaints c
     JOIN students s ON s.id = c.student_id
     ${whereClause}
     ORDER BY c.created_at DESC, c.id DESC`,
    params
  );
  return res.rows.map((r) => mapComplaintRow(r));
}

async function getComplaintById(complaintId) {
  const res = await query(
    `SELECT c.*, s.roll_no AS student_roll, s.name AS student_name
     FROM complaints c
     JOIN students s ON s.id = c.student_id
     WHERE c.id = $1`,
    [complaintId]
  );
  if (!res.rows.length) {
    throw new AppError('Complaint ticket not found.', 404);
  }

  const updatesRes = await query(
    `SELECT cu.*, u.full_name AS updated_by_name, u.role AS updated_by_role
     FROM complaint_updates cu
     LEFT JOIN users u ON u.id = cu.updated_by
     WHERE cu.complaint_id = $1
     ORDER BY cu.created_at ASC, cu.id ASC`,
    [complaintId]
  );

  const updates = updatesRes.rows.map((u) => ({
    id: u.id,
    previousStatus: u.previous_status,
    newStatus: u.new_status,
    assignedTo: u.assigned_to,
    notes: u.notes,
    updatedBy: u.updated_by_name || 'System',
    updatedByRole: u.updated_by_role || null,
    createdAt: u.created_at
  }));

  return mapComplaintRow(res.rows[0], updates);
}

async function createComplaint(data, actorUserId = null) {
  const studentId = parseInt(data.studentId, 10);
  const title = String(data.title || '').trim();
  const description = String(data.description || '').trim();
  const category = data.category || 'General';
  const priority = data.priority || 'Medium';
  const assignedTo = (data.assignedTo || '').trim() || 'Unassigned';

  return withTransaction(async (client) => {
    const stuRes = await client.query(`SELECT id, name, roll_no FROM students WHERE id = $1`, [studentId]);
    if (!stuRes.rows.length) {
      throw new AppError('Student not found.', 404);
    }
    const student = stuRes.rows[0];

    const year = new Date().getFullYear();
    const suffix = `${Date.now().toString().slice(-3)}${Math.floor(10 + Math.random() * 89)}`;
    const ticketNo = `TKT-${year}-${suffix}`;

    const res = await client.query(
      `INSERT INTO complaints (ticket_no, student_id, category, title, description, priority, status, assigned_to)
       VALUES ($1, $2, $3, $4, $5, $6, 'Pending', $7)
       RETURNING *`,
      [ticketNo, studentId, category, title, description, priority, assignedTo]
    );
    const complaint = res.rows[0];

    await client.query(
      `INSERT INTO complaint_updates (complaint_id, updated_by, previous_status, new_status, assigned_to, notes)
       VALUES ($1, $2, NULL, 'Pending', $3, 'Complaint submitted')`,
      [complaint.id, actorUserId, assignedTo]
    );

    await logActivity(client, {
      userId: actorUserId,
      type: 'complaint',
      title: 'Complaint Logged',
      description: `New ticket ${ticketNo} submitted by ${student.name}`,
      icon: 'alert'
    });

    return mapComplaintRow({ ...complaint, student_roll: student.roll_no, student_name: student.name });
  });
}

async function updateComplaint(complaintId, data, actorUserId = null) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(`SELECT * FROM complaints WHERE id = $1 FOR UPDATE`, [complaintId]);
    if (!existingRes.rows.length) {
      throw new AppError('Complaint not found.', 404);
    }
    const existing = existingRes.rows[0];

    const studentId = data.studentId ? parseInt(data.studentId, 10) : existing.student_id;
    const stuRes = await client.query(`SELECT id, name, roll_no FROM students WHERE id = $1`, [studentId]);
    if (!stuRes.rows.length) {
      throw new AppError('Student not found.', 404);
    }
    const student = stuRes.rows[0];

    const res = await client.query(
      `UPDATE complaints
       SET student_id = $1, category = $2, title = $3, description = $4, priority = $5,
           assigned_to = $6, updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [
        studentId,
        data.category || existing.category,
        data.title !== undefined ? String(data.title).trim() : existing.title,
        data.description !== undefined ? String(data.description).trim() : existing.description,
        data.priority || existing.priority,
        data.assignedTo !== undefined ? (String(data.assignedTo).trim() || 'Unassigned') : existing.assigned_to,
        complaintId
      ]
    );

    await logActivity(client, {
      userId: actorUserId,
      type: 'complaint',
      title: 'Complaint Updated',
      description: `Ticket ${existing.ticket_no} details updated`,
      icon: 'alert'
    });

    return mapComplaintRow({ ...res.rows[0], student_roll: student.roll_no, student_name: student.name });
  });
}

async function updateComplaintStatus(complaintId, { status, resolutionNotes = '', assignedTo = null }, actorUserId = null) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT c.*, s.roll_no AS student_roll, s.name AS student_name
       FROM complaints c
       JOIN students s ON s.id = c.student_id
       WHERE c.id = $1 FOR UPDATE OF c`,
      [complaintId]
    );
    if (!existingRes.rows.length) {
      throw new AppError('Complaint not found.', 404);
    }
    const existing = existingRes.rows[0];

    const nextAssigned = assignedTo !== null && assignedTo !== undefined
      ? (String(assignedTo).trim() || 'Unassigned')
      : existing.assigned_to;
    const nextNotes = resolutionNotes !== undefined && resolutionNotes !== null
      ? String(resolutionNotes).trim()
      : existing.resolution_notes;
    const resolvedAt = status === 'Resolved' ? (existing.resolved_at || new Date()) : null;

    const updatedRes = await client.query(
      `UPDATE complaints
       SET status = $1, assigned_to = $2, resolution_notes = $3, resolved_at = $4, updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [status, nextAssigned, nextNotes, resolvedAt, complaintId]
    );

    await client.query(
      `INSERT INTO complaint_updates (complaint_id, updated_by, previous_status, new_status, assigned_to, notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [complaintId, actorUserId, existing.status, status, nextAssigned, nextNotes || `Status updated to ${status}`]
    );

    await logActivity(client, {
      userId: actorUserId,
      type: 'complaint',
      title: 'Complaint Status Changed',
      description: `Ticket ${existing.ticket_no} marked as ${status}`,
      icon: 'alert'
    });

    return mapComplaintRow({
      ...updatedRes.rows[0],
      student_roll: existing.student_roll,
      student_name: existing.student_name
    });
  });
}

async function deleteComplaint(complaintId, actorUserId = null) {
  const res = await query(`DELETE FROM complaints WHERE id = $1 RETURNING ticket_no`, [complaintId]);
  if (!res.rows.length) {
    throw new AppError('Complaint not found.', 404);
  }
  await logActivity(null, {
    userId: actorUserId,
    type: 'complaint',
    title: 'Complaint Deleted',
    description: `Ticket ${res.rows[0].ticket_no} deleted`,
    icon: 'alert'
  });
  return true;
}

module.exports = {
  getComplaints,
  getComplaintById,
  createComplaint,
  updateComplaint,
  updateComplaintStatus,
  deleteComplaint
};

