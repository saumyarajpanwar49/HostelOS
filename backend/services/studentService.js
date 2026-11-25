const { query, withTransaction } = require('../config/db');
const { AppError } = require('../utils/errors');
const { logActivity } = require('../utils/activityLogger');
const { assignStudentToRoomInTx, syncRoomStatus } = require('./roomService');

function mapStudentRow(row) {
  const portalEnabled = row.portal_enabled !== false && (row.user_is_active !== false);
  const verified = Boolean(row.user_is_verified);
  return {
    id: row.id,
    userId: row.user_id || null,
    hasLoginAccount: Boolean(row.user_id),
    isVerified: verified,
    portalEnabled,
    rollNo: row.roll_no,
    name: row.name,
    email: row.email || '',
    phone: row.phone || '',
    gender: row.gender || 'Other',
    dob: row.dob ? new Date(row.dob).toISOString().split('T')[0] : '',
    bloodGroup: row.blood_group || '',
    course: row.course || '',
    year: row.year || '1st Year',
    address: row.address || '',
    guardianName: row.guardian_name || '',
    guardianRelation: row.guardian_relation || 'Father',
    guardianPhone: row.guardian_phone || '',
    roomId: row.room_id || null,
    roomNumber: row.room_number || 'Unassigned',
    roomBlock: row.room_block || null,
    roomFloor: row.room_floor !== null && row.room_floor !== undefined ? Number(row.room_floor) : null,
    roomType: row.room_type || null,
    bedId: row.bed_id || null,
    bedNumber: row.bed_number || null,
    bedLabel: row.bed_label || null,
    admissionDate: row.admission_date ? new Date(row.admission_date).toISOString().split('T')[0] : '',
    status: row.status,
    avatar: row.avatar || 'ST',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function buildInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'ST';
  return parts.map((p) => p[0]).join('').substring(0, 2).toUpperCase();
}

const STUDENT_SELECT_SQL = `
  SELECT s.*,
         u.is_active AS user_is_active, u.is_verified AS user_is_verified,
         r.id AS room_id, r.room_number, r.block AS room_block, r.floor AS room_floor, r.type AS room_type,
         b.id AS bed_id, b.bed_number, b.bed_label
  FROM students s
  LEFT JOIN users u ON u.id = s.user_id
  LEFT JOIN room_allocations ra ON ra.student_id = s.id AND ra.is_active = TRUE
  LEFT JOIN rooms r ON r.id = ra.room_id
  LEFT JOIN beds b ON b.id = ra.bed_id
`;

async function getStudents(filters = {}) {
  const params = [];
  const conditions = [];

  if (filters.q) {
    params.push(`%${filters.q.trim().toLowerCase()}%`);
    conditions.push(`(
      LOWER(s.name) LIKE $${params.length}
      OR LOWER(s.roll_no) LIKE $${params.length}
      OR LOWER(COALESCE(s.email, '')) LIKE $${params.length}
      OR LOWER(COALESCE(s.phone, '')) LIKE $${params.length}
      OR LOWER(COALESCE(r.room_number, '')) LIKE $${params.length}
    )`);
  }
  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conditions.push(`LOWER(s.status) = LOWER($${params.length})`);
  }
  if (filters.gender && filters.gender !== 'all') {
    params.push(filters.gender);
    conditions.push(`LOWER(s.gender) = LOWER($${params.length})`);
  }
  if (filters.roomNumber && filters.roomNumber !== 'all') {
    params.push(filters.roomNumber);
    conditions.push(`r.room_number = $${params.length}`);
  }
  if (filters.roomId) {
    params.push(parseInt(filters.roomId, 10));
    conditions.push(`r.id = $${params.length}`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await query(`${STUDENT_SELECT_SQL} ${whereClause} ORDER BY s.id DESC`, params);
  return res.rows.map(mapStudentRow);
}

async function getStudentById(studentId, includeRelated = false) {
  const res = await query(`${STUDENT_SELECT_SQL} WHERE s.id = $1`, [studentId]);
  if (!res.rows.length) {
    throw new AppError('Student not found.', 404);
  }
  const student = mapStudentRow(res.rows[0]);

  if (includeRelated) {
    const [feesRes, compRes, visRes] = await Promise.all([
      query(`SELECT id, invoice_no, fee_type, total_amount, paid_amount, balance, due_date, status FROM invoices WHERE student_id = $1 ORDER BY id DESC`, [studentId]),
      query(`SELECT id, ticket_no, category, title, priority, status, assigned_to, created_at FROM complaints WHERE student_id = $1 ORDER BY created_at DESC`, [studentId]),
      query(`SELECT id, visitor_name, relation, purpose, check_in_time, check_out_time, status FROM visitors WHERE student_id = $1 ORDER BY check_in_time DESC`, [studentId])
    ]);

    student.fees = feesRes.rows.map((f) => ({
      id: f.id,
      invoiceNo: f.invoice_no,
      feeType: f.fee_type,
      totalAmount: Number(f.total_amount),
      paidAmount: Number(f.paid_amount),
      balance: Number(f.balance),
      dueDate: f.due_date ? new Date(f.due_date).toISOString().split('T')[0] : '',
      status: f.status
    }));
    student.complaints = compRes.rows.map((c) => ({
      id: c.id,
      ticketNo: c.ticket_no,
      category: c.category,
      title: c.title,
      priority: c.priority,
      status: c.status,
      assignedTo: c.assigned_to,
      createdAt: c.created_at
    }));
    student.visitors = visRes.rows.map((v) => ({
      id: v.id,
      visitorName: v.visitor_name,
      relation: v.relation,
      purpose: v.purpose,
      checkInTime: v.check_in_time,
      checkOutTime: v.check_out_time,
      status: v.status
    }));
  }

  return student;
}

async function createStudent(data, actorUserId = null) {
  const rollNo = String(data.rollNo || '').trim();
  const name = String(data.name || '').trim();
  const email = data.email ? String(data.email).trim().toLowerCase() : null;
  const phoneDisplay = data.phone ? String(data.phone).trim() : '';

  return withTransaction(async (client) => {
    const dupRoll = await client.query(`SELECT id, name FROM students WHERE LOWER(roll_no) = LOWER($1)`, [rollNo]);
    if (dupRoll.rows.length) {
      throw new AppError(`Roll number "${rollNo}" is already assigned to ${dupRoll.rows[0].name}.`, 409);
    }

    if (email) {
      const dupEmail = await client.query(`SELECT id FROM students WHERE LOWER(email) = LOWER($1)`, [email]);
      if (dupEmail.rows.length) {
        throw new AppError(`Email "${email}" is already registered to another student.`, 409);
      }
    }

    const avatar = buildInitials(name);
    const inserted = await client.query(
      `INSERT INTO students (
        user_id, roll_no, name, email, phone, gender, dob, blood_group, course, year,
        address, guardian_name, guardian_relation, guardian_phone, admission_date, status, avatar
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      RETURNING id`,
      [
        null,
        rollNo,
        name,
        email,
        phoneDisplay,
        data.gender || 'Other',
        data.dob || null,
        data.bloodGroup || '',
        data.course || '',
        data.year || '1st Year',
        data.address || '',
        data.guardianName || '',
        data.guardianRelation || 'Father',
        data.guardianPhone || '',
        data.admissionDate || new Date().toISOString().split('T')[0],
        data.status || 'Active',
        avatar
      ]
    );
    const studentId = inserted.rows[0].id;

    if (data.roomId) {
      await assignStudentToRoomInTx(client, {
        studentId,
        roomId: parseInt(data.roomId, 10),
        notes: 'Initial admission allocation'
      });
    }

    await logActivity(client, {
      userId: actorUserId,
      type: 'student',
      title: 'Student Admitted',
      description: `${name} (${rollNo}) admitted`,
      icon: 'user'
    });

    const fullRes = await client.query(`${STUDENT_SELECT_SQL} WHERE s.id = $1`, [studentId]);
    return mapStudentRow(fullRes.rows[0]);
  });
}

async function updateStudent(studentId, data, actorUserId = null) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(`SELECT * FROM students WHERE id = $1 FOR UPDATE`, [studentId]);
    if (!existingRes.rows.length) {
      throw new AppError('Student not found.', 404);
    }
    const existing = existingRes.rows[0];

    const rollNo = data.rollNo !== undefined ? String(data.rollNo).trim() : existing.roll_no;
    const name = data.name !== undefined ? String(data.name).trim() : existing.name;
    const email = data.email !== undefined
      ? (data.email ? String(data.email).trim().toLowerCase() : null)
      : existing.email;

    const dupRoll = await client.query(
      `SELECT id, name FROM students WHERE LOWER(roll_no) = LOWER($1) AND id <> $2`,
      [rollNo, studentId]
    );
    if (dupRoll.rows.length) {
      throw new AppError(`Roll number "${rollNo}" is already assigned to ${dupRoll.rows[0].name}.`, 409);
    }

    if (email) {
      const dupEmail = await client.query(
        `SELECT id FROM students WHERE LOWER(email) = LOWER($1) AND id <> $2`,
        [email, studentId]
      );
      if (dupEmail.rows.length) {
        throw new AppError(`Email "${email}" is already used by another student.`, 409);
      }
    }

    const nextStatus = data.status || existing.status;
    const avatar = buildInitials(name);
    const phoneDisplay = data.phone !== undefined ? String(data.phone || '').trim() : (existing.phone || '');

    await client.query(
      `UPDATE students
       SET roll_no = $1, name = $2, email = $3, phone = $4, gender = $5,
           dob = $6, blood_group = $7, course = $8, year = $9, address = $10,
           guardian_name = $11, guardian_relation = $12, guardian_phone = $13,
           admission_date = $14, status = $15, avatar = $16, updated_at = NOW()
       WHERE id = $17`,
      [
        rollNo,
        name,
        email,
        phoneDisplay,
        data.gender || existing.gender,
        data.dob !== undefined ? (data.dob || null) : existing.dob,
        data.bloodGroup !== undefined ? data.bloodGroup : existing.blood_group,
        data.course !== undefined ? data.course : existing.course,
        data.year || existing.year,
        data.address !== undefined ? data.address : existing.address,
        data.guardianName !== undefined ? data.guardianName : existing.guardian_name,
        data.guardianRelation || existing.guardian_relation,
        data.guardianPhone !== undefined ? data.guardianPhone : existing.guardian_phone,
        data.admissionDate || existing.admission_date,
        nextStatus,
        avatar,
        studentId
      ]
    );

    if (existing.user_id && email) {
      const emailTakenByOther = await client.query(
        `SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2`,
        [email, existing.user_id]
      );
      if (emailTakenByOther.rows.length) {
        throw new AppError(`Email "${email}" is already used by another user account.`, 409);
      }
      await client.query(
        `UPDATE users SET email = $1, full_name = $2, updated_at = NOW() WHERE id = $3`,
        [email, name, existing.user_id]
      );
    }

    // Handle room assignment or release
    if (nextStatus !== 'Active') {
      // Inactive/Graduated/Suspended students release their bed if not explicitly kept
      await assignStudentToRoomInTx(client, { studentId, roomId: null });
    } else if (data.roomId !== undefined) {
      const targetRoomId = data.roomId ? parseInt(data.roomId, 10) : null;
      await assignStudentToRoomInTx(client, { studentId, roomId: targetRoomId });
    }

    await logActivity(client, {
      userId: actorUserId,
      type: 'student',
      title: 'Student Updated',
      description: `${name} (${rollNo}) profile was updated`,
      icon: 'user'
    });

    const fullRes = await client.query(`${STUDENT_SELECT_SQL} WHERE s.id = $1`, [studentId]);
    return mapStudentRow(fullRes.rows[0]);
  });
}

async function deleteStudent(studentId, actorUserId = null) {
  return withTransaction(async (client) => {
    const stuRes = await client.query(`SELECT * FROM students WHERE id = $1 FOR UPDATE`, [studentId]);
    if (!stuRes.rows.length) {
      throw new AppError('Student not found.', 404);
    }
    const student = stuRes.rows[0];

    const unpaidRes = await client.query(
      `SELECT COALESCE(SUM(balance), 0)::NUMERIC AS total_due, COUNT(*)::INT AS unpaid_count
       FROM invoices
       WHERE student_id = $1 AND balance > 0`,
      [studentId]
    );
    const totalDue = Number(unpaidRes.rows[0].total_due);
    if (totalDue > 0) {
      throw new AppError(
        `Cannot delete ${student.name}: Outstanding unpaid fee balance of ₹${totalDue.toLocaleString('en-IN')}. Please settle outstanding invoices first.`,
        409
      );
    }

    // Check active allocation and free bed/room
    const allocRes = await client.query(
      `SELECT id, room_id, bed_id FROM room_allocations WHERE student_id = $1 AND is_active = TRUE FOR UPDATE`,
      [studentId]
    );
    if (allocRes.rows.length) {
      const alloc = allocRes.rows[0];
      await client.query(`UPDATE room_allocations SET is_active = FALSE, vacated_at = NOW() WHERE id = $1`, [alloc.id]);
      await client.query(`UPDATE beds SET is_occupied = FALSE, updated_at = NOW() WHERE id = $1`, [alloc.bed_id]);
      await syncRoomStatus(client, alloc.room_id);
    }

    // Delete paid invoices for this student cleanly (payments cascade) so FK on invoices allows student deletion
    await client.query(`DELETE FROM invoices WHERE student_id = $1`, [studentId]);
    await client.query(`DELETE FROM students WHERE id = $1`, [studentId]);

    if (student.user_id) {
      await client.query(`DELETE FROM users WHERE id = $1 AND role = 'Student'`, [student.user_id]);
    }

    await logActivity(client, {
      userId: actorUserId,
      type: 'student',
      title: 'Student Deleted',
      description: `${student.name} (${student.roll_no}) removed from system`,
      icon: 'user'
    });

    return true;
  });
}

module.exports = {
  getStudents,
  getStudentById,
  createStudent,
  updateStudent,
  deleteStudent
};

