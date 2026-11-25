const { query, withTransaction } = require('../config/db');
const { AppError } = require('../utils/errors');
const { logActivity } = require('../utils/activityLogger');

function mapMenuRow(row) {
  return {
    id: row.id,
    day: row.day_of_week,
    mealType: row.meal_type,
    items: row.items,
    specialTag: row.special_tag || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapAttendanceRow(row) {
  return {
    id: row.id,
    date: row.attendance_date ? new Date(row.attendance_date).toISOString().split('T')[0] : '',
    mealType: row.meal_type,
    studentId: row.student_id,
    studentRoll: row.student_roll || '',
    studentName: row.student_name || '',
    status: row.status,
    createdAt: row.created_at
  };
}

async function getMenus(filters = {}) {
  const params = [];
  const conditions = [];

  if (filters.day) {
    params.push(filters.day);
    conditions.push(`LOWER(day_of_week) = LOWER($${params.length})`);
  }
  if (filters.mealType) {
    params.push(filters.mealType);
    conditions.push(`LOWER(meal_type) = LOWER($${params.length})`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await query(
    `SELECT * FROM mess_menus ${whereClause}
     ORDER BY CASE day_of_week
       WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
       WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6 WHEN 'Sunday' THEN 7
     END,
     CASE meal_type
       WHEN 'Breakfast' THEN 1 WHEN 'Lunch' THEN 2 WHEN 'Snacks' THEN 3 WHEN 'Dinner' THEN 4
     END`,
    params
  );
  return res.rows.map(mapMenuRow);
}

async function saveMenuItem(data, actorUserId = null) {
  const { id, day, mealType, items, specialTag = '' } = data;
  return withTransaction(async (client) => {
    let res;
    if (id) {
      res = await client.query(
        `UPDATE mess_menus
         SET day_of_week = $1, meal_type = $2, items = $3, special_tag = $4, updated_at = NOW()
         WHERE id = $5
         RETURNING *`,
        [day, mealType, items.trim(), specialTag.trim(), id]
      );
      if (!res.rows.length) throw new AppError('Menu item not found.', 404);
    } else {
      res = await client.query(
        `INSERT INTO mess_menus (day_of_week, meal_type, items, special_tag)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (day_of_week, meal_type)
         DO UPDATE SET items = EXCLUDED.items, special_tag = EXCLUDED.special_tag, updated_at = NOW()
         RETURNING *`,
        [day, mealType, items.trim(), specialTag.trim()]
      );
    }

    await logActivity(client, {
      userId: actorUserId,
      type: 'mess',
      title: 'Mess Menu Updated',
      description: `${day} ${mealType} menu saved`,
      icon: 'coffee'
    });

    return mapMenuRow(res.rows[0]);
  });
}

async function deleteMenuItem(id, actorUserId = null) {
  const res = await query(`DELETE FROM mess_menus WHERE id = $1 RETURNING day_of_week, meal_type`, [id]);
  if (!res.rows.length) {
    throw new AppError('Menu item not found.', 404);
  }
  await logActivity(null, {
    userId: actorUserId,
    type: 'mess',
    title: 'Mess Menu Removed',
    description: `${res.rows[0].day_of_week} ${res.rows[0].meal_type} menu deleted`,
    icon: 'coffee'
  });
  return true;
}

async function getAttendance(filters = {}) {
  const params = [];
  const conditions = [];

  if (filters.date) {
    params.push(filters.date);
    conditions.push(`ma.attendance_date = $${params.length}`);
  }
  if (filters.mealType) {
    params.push(filters.mealType);
    conditions.push(`LOWER(ma.meal_type) = LOWER($${params.length})`);
  }
  if (filters.studentId) {
    params.push(filters.studentId);
    conditions.push(`ma.student_id = $${params.length}`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await query(
    `SELECT ma.*, s.roll_no AS student_roll, s.name AS student_name
     FROM mess_attendance ma
     JOIN students s ON s.id = ma.student_id
     ${whereClause}
     ORDER BY ma.attendance_date DESC, ma.meal_type ASC, s.name ASC`,
    params
  );
  return res.rows.map(mapAttendanceRow);
}

async function markAttendance({ date, mealType, attendanceMap }, actorUserId = null) {
  const entries = Object.entries(attendanceMap || {});
  if (!entries.length) {
    throw new AppError('Attendance map must contain at least one student record.', 400);
  }

  return withTransaction(async (client) => {
    for (const [studentIdStr, status] of entries) {
      const studentId = parseInt(studentIdStr, 10);
      if (!studentId || !['Present', 'Absent'].includes(status)) {
        throw new AppError('Invalid studentId or attendance status.', 400);
      }

      await client.query(
        `INSERT INTO mess_attendance (attendance_date, meal_type, student_id, status, marked_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (attendance_date, meal_type, student_id)
         DO UPDATE SET status = EXCLUDED.status, marked_by = EXCLUDED.marked_by, updated_at = NOW()`,
        [date, mealType, studentId, status, actorUserId]
      );
    }

    await logActivity(client, {
      userId: actorUserId,
      type: 'mess',
      title: 'Mess Attendance Marked',
      description: `Recorded ${mealType} attendance for ${date} (${entries.length} students)`,
      icon: 'check'
    });

    return getAttendance({ date, mealType });
  });
}

module.exports = {
  getMenus,
  saveMenuItem,
  deleteMenuItem,
  getAttendance,
  markAttendance
};

