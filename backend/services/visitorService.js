const { query, withTransaction } = require('../config/db');
const { AppError } = require('../utils/errors');
const { logActivity } = require('../utils/activityLogger');

function mapVisitorRow(row) {
  return {
    id: row.id,
    visitorName: row.visitor_name,
    phone: row.phone,
    studentId: row.student_id,
    studentRoll: row.student_roll || '',
    studentName: row.student_name || '',
    relation: row.relation || 'Relative',
    purpose: row.purpose || 'Personal Visit',
    idProof: row.id_proof || 'ID Verified',
    checkInTime: row.check_in_time,
    checkOutTime: row.check_out_time,
    status: row.status,
    createdAt: row.created_at
  };
}

async function getVisitors(filters = {}) {
  const params = [];
  const conditions = [];

  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conditions.push(`LOWER(v.status) = LOWER($${params.length})`);
  }
  if (filters.date) {
    params.push(filters.date);
    conditions.push(`DATE(v.check_in_time) = $${params.length}::DATE`);
  }
  if (filters.q) {
    params.push(`%${filters.q.trim().toLowerCase()}%`);
    conditions.push(`(
      LOWER(v.visitor_name) LIKE $${params.length}
      OR LOWER(v.phone) LIKE $${params.length}
      OR LOWER(s.name) LIKE $${params.length}
      OR LOWER(s.roll_no) LIKE $${params.length}
    )`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await query(
    `SELECT v.*, s.roll_no AS student_roll, s.name AS student_name
     FROM visitors v
     JOIN students s ON s.id = v.student_id
     ${whereClause}
     ORDER BY v.check_in_time DESC, v.id DESC`,
    params
  );
  return res.rows.map(mapVisitorRow);
}

async function getVisitorById(visitorId) {
  const res = await query(
    `SELECT v.*, s.roll_no AS student_roll, s.name AS student_name
     FROM visitors v
     JOIN students s ON s.id = v.student_id
     WHERE v.id = $1`,
    [visitorId]
  );
  if (!res.rows.length) {
    throw new AppError('Visitor record not found.', 404);
  }
  return mapVisitorRow(res.rows[0]);
}

async function registerVisitor(data, actorUserId = null) {
  const studentId = parseInt(data.studentId, 10);
  const visitorName = String(data.visitorName || '').trim();
  const phone = String(data.phone || '').trim();

  return withTransaction(async (client) => {
    const stuRes = await client.query(`SELECT id, name, roll_no FROM students WHERE id = $1`, [studentId]);
    if (!stuRes.rows.length) {
      throw new AppError('Selected student does not exist.', 404);
    }
    const student = stuRes.rows[0];

    const res = await client.query(
      `INSERT INTO visitors (visitor_name, phone, student_id, relation, purpose, id_proof, check_in_time, status)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::TIMESTAMPTZ, NOW()), 'In Campus')
       RETURNING *`,
      [
        visitorName,
        phone,
        studentId,
        data.relation || 'Relative',
        data.purpose || 'Personal Visit',
        data.idProof || 'ID Verified',
        data.checkInTime || null
      ]
    );

    await logActivity(client, {
      userId: actorUserId,
      type: 'visitor',
      title: 'Visitor Checked In',
      description: `${visitorName} checked in to visit ${student.name}`,
      icon: 'badge'
    });

    return mapVisitorRow({ ...res.rows[0], student_roll: student.roll_no, student_name: student.name });
  });
}

async function updateVisitor(visitorId, data, actorUserId = null) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(`SELECT * FROM visitors WHERE id = $1 FOR UPDATE`, [visitorId]);
    if (!existingRes.rows.length) {
      throw new AppError('Visitor entry not found.', 404);
    }
    const existing = existingRes.rows[0];

    const studentId = data.studentId ? parseInt(data.studentId, 10) : existing.student_id;
    const stuRes = await client.query(`SELECT id, name, roll_no FROM students WHERE id = $1`, [studentId]);
    if (!stuRes.rows.length) {
      throw new AppError('Selected student does not exist.', 404);
    }
    const student = stuRes.rows[0];

    const res = await client.query(
      `UPDATE visitors
       SET visitor_name = $1, phone = $2, student_id = $3, relation = $4, purpose = $5, id_proof = $6, updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [
        data.visitorName !== undefined ? String(data.visitorName).trim() : existing.visitor_name,
        data.phone !== undefined ? String(data.phone).trim() : existing.phone,
        studentId,
        data.relation !== undefined ? data.relation : existing.relation,
        data.purpose !== undefined ? data.purpose : existing.purpose,
        data.idProof !== undefined ? data.idProof : existing.id_proof,
        visitorId
      ]
    );

    await logActivity(client, {
      userId: actorUserId,
      type: 'visitor',
      title: 'Visitor Updated',
      description: `Visitor ${res.rows[0].visitor_name} details updated`,
      icon: 'badge'
    });

    return mapVisitorRow({ ...res.rows[0], student_roll: student.roll_no, student_name: student.name });
  });
}

async function checkOutVisitor(visitorId, actorUserId = null) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT v.*, s.roll_no AS student_roll, s.name AS student_name
       FROM visitors v
       JOIN students s ON s.id = v.student_id
       WHERE v.id = $1 FOR UPDATE OF v`,
      [visitorId]
    );
    if (!existingRes.rows.length) {
      throw new AppError('Visitor record not found.', 404);
    }
    const existing = existingRes.rows[0];
    if (existing.status === 'Checked Out') {
      throw new AppError('Visitor is already checked out.', 400);
    }

    const updated = await client.query(
      `UPDATE visitors
       SET check_out_time = NOW(), status = 'Checked Out', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [visitorId]
    );

    await logActivity(client, {
      userId: actorUserId,
      type: 'visitor',
      title: 'Visitor Checked Out',
      description: `${existing.visitor_name} has departed`,
      icon: 'badge'
    });

    return mapVisitorRow({
      ...updated.rows[0],
      student_roll: existing.student_roll,
      student_name: existing.student_name
    });
  });
}

async function deleteVisitor(visitorId, actorUserId = null) {
  const res = await query(`DELETE FROM visitors WHERE id = $1 RETURNING visitor_name`, [visitorId]);
  if (!res.rows.length) {
    throw new AppError('Visitor record not found.', 404);
  }
  await logActivity(null, {
    userId: actorUserId,
    type: 'visitor',
    title: 'Visitor Deleted',
    description: `Visitor record for ${res.rows[0].visitor_name} deleted`,
    icon: 'badge'
  });
  return true;
}

module.exports = {
  getVisitors,
  getVisitorById,
  registerVisitor,
  updateVisitor,
  checkOutVisitor,
  deleteVisitor
};

