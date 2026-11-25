const fs = require('fs');
const path = require('path');
const { query, withTransaction } = require('../config/db');
const { AppError } = require('../utils/errors');
const { logActivity } = require('../utils/activityLogger');

async function getSystemInfo() {
  const [countsRes, dbSizeRes, pgVersionRes] = await Promise.all([
    query(`
      SELECT
        (SELECT COUNT(*) FILTER (WHERE status = 'Active') FROM students)::INT AS active_students,
        (SELECT COUNT(*) FROM students)::INT AS total_students,
        (SELECT COUNT(*) FROM rooms)::INT AS total_rooms,
        (SELECT COUNT(*) FROM invoices)::INT AS total_invoices,
        (SELECT COUNT(*) FROM complaints)::INT AS total_complaints,
        (SELECT COUNT(*) FROM visitors)::INT AS total_visitors,
        (SELECT COUNT(*) FROM mess_menus)::INT AS total_menus
    `),
    query(`SELECT pg_database_size(current_database())::BIGINT AS size_bytes`),
    query(`SELECT version() AS pg_version`)
  ]);

  const counts = countsRes.rows[0];
  const sizeBytes = Number(dbSizeRes.rows[0].size_bytes) || 0;

  return {
    totalStudents: counts.active_students,
    allStudentsCount: counts.total_students,
    totalRooms: counts.total_rooms,
    totalInvoices: counts.total_invoices,
    totalComplaints: counts.total_complaints,
    totalVisitors: counts.total_visitors,
    totalMenus: counts.total_menus,
    databaseSizeBytes: sizeBytes,
    databaseSizeDisplay: sizeBytes >= 1048576
      ? `${(sizeBytes / 1048576).toFixed(2)} MB`
      : `${(sizeBytes / 1024).toFixed(2)} KB`,
    databaseEngine: 'PostgreSQL',
    postgresVersion: pgVersionRes.rows[0].pg_version.split(',')[0]
  };
}

async function exportBackup() {
  const [rooms, beds, students, allocations, messMenus, messAttendance, invoices, payments, visitors, complaints, complaintUpdates, activityLogs] = await Promise.all([
    query(`SELECT * FROM rooms ORDER BY id ASC`),
    query(`SELECT * FROM beds ORDER BY id ASC`),
    query(`SELECT id, roll_no, name, email, phone, portal_enabled, gender, dob, blood_group, course, year, address, guardian_name, guardian_relation, guardian_phone, admission_date, status, avatar, created_at FROM students ORDER BY id ASC`),
    query(`SELECT * FROM room_allocations ORDER BY id ASC`),
    query(`SELECT * FROM mess_menus ORDER BY id ASC`),
    query(`SELECT * FROM mess_attendance ORDER BY id ASC`),
    query(`SELECT id, invoice_no, student_id, fee_type, total_amount, paid_amount, due_date, status, created_at FROM invoices ORDER BY id ASC`),
    query(`SELECT * FROM payments ORDER BY id ASC`),
    query(`SELECT * FROM visitors ORDER BY id ASC`),
    query(`SELECT * FROM complaints ORDER BY id ASC`),
    query(`SELECT * FROM complaint_updates ORDER BY id ASC`),
    query(`SELECT * FROM activity_logs ORDER BY id DESC LIMIT 100`)
  ]);

  return {
    format: 'HostelOS-PostgreSQL-Backup-V2',
    exportedAt: new Date().toISOString(),
    data: {
      rooms: rooms.rows,
      beds: beds.rows,
      students: students.rows,
      room_allocations: allocations.rows,
      mess_menus: messMenus.rows,
      mess_attendance: messAttendance.rows,
      invoices: invoices.rows,
      payments: payments.rows,
      visitors: visitors.rows,
      complaints: complaints.rows,
      complaint_updates: complaintUpdates.rows,
      activity_logs: activityLogs.rows
    }
  };
}

async function restoreBackup(payload, actorUserId = null) {
  if (!payload || typeof payload !== 'object') {
    throw new AppError('Invalid backup payload.', 400);
  }

  // Support both V2 structured backup ({ format, data: { ... } }) and legacy flat JSON format ({ rooms, students, ... })
  const data = payload.data && typeof payload.data === 'object' ? payload.data : payload;

  if (!Array.isArray(data.rooms) || !Array.isArray(data.students)) {
    throw new AppError('Backup is missing required rooms or students arrays.', 400);
  }

  // Validate unique room numbers and roll numbers before touching the database
  const roomNumSet = new Set();
  for (const r of data.rooms) {
    const rn = String(r.room_number ?? r.roomNumber ?? '').trim();
    if (!rn) throw new AppError('Corrupted backup: room without roomNumber found.', 400);
    if (roomNumSet.has(rn.toLowerCase())) {
      throw new AppError(`Data integrity error: duplicate room number "${rn}".`, 400);
    }
    roomNumSet.add(rn.toLowerCase());
  }

  const rollSet = new Set();
  for (const s of data.students) {
    const roll = String(s.roll_no ?? s.rollNo ?? '').trim();
    if (!roll) throw new AppError('Corrupted backup: student without rollNo found.', 400);
    if (rollSet.has(roll.toLowerCase())) {
      throw new AppError(`Data integrity error: duplicate roll number "${roll}".`, 400);
    }
    rollSet.add(roll.toLowerCase());
  }

  return withTransaction(async (client) => {
    // Clear operational tables cleanly (preserving Admin users in `users`)
    await client.query(`
      TRUNCATE TABLE
        complaint_updates,
        complaints,
        visitors,
        payments,
        invoices,
        mess_attendance,
        mess_menus,
        room_allocations,
        beds,
        students,
        rooms,
        activity_logs
      RESTART IDENTITY CASCADE
    `);

    const roomMap = new Map(); // old room key (id or roomNumber) -> new room id
    for (const r of data.rooms) {
      const roomNumber = String(r.room_number ?? r.roomNumber).trim();
      const capacity = Math.max(1, parseInt(r.capacity, 10) || 1);
      const status = r.status === 'Maintenance' ? 'Maintenance' : 'Available';
      const ins = await client.query(
        `INSERT INTO rooms (room_number, block, floor, type, capacity, status, price_per_sem, amenities)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          roomNumber,
          r.block || 'A',
          parseInt(r.floor, 10) || 1,
          r.type || 'Double',
          capacity,
          status,
          Number(r.price_per_sem ?? r.pricePerSem ?? 0),
          Array.isArray(r.amenities) ? r.amenities : []
        ]
      );
      const newRoomId = ins.rows[0].id;
      roomMap.set(String(r.id), newRoomId);
      roomMap.set(roomNumber, newRoomId);

      for (let i = 1; i <= capacity; i++) {
        await client.query(
          `INSERT INTO beds (room_id, bed_number, bed_label, is_occupied) VALUES ($1, $2, $3, FALSE)`,
          [newRoomId, i, `Bed ${i}`]
        );
      }
    }

    const studentMap = new Map();
    for (const s of data.students) {
      const rollNo = String(s.roll_no ?? s.rollNo).trim();
      const email = s.email ? String(s.email).trim().toLowerCase() : null;
      const phone = s.phone || '';
      const portalEnabled = (s.portal_enabled ?? s.portalEnabled) !== false;
      const ins = await client.query(
        `INSERT INTO students (
           roll_no, name, email, phone, portal_enabled, gender, dob, blood_group, course, year,
           address, guardian_name, guardian_relation, guardian_phone, admission_date, status, avatar
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         RETURNING id`,
        [
          rollNo,
          String(s.name).trim(),
          email,
          phone,
          portalEnabled,
          s.gender || 'Other',
          s.dob || null,
          s.blood_group ?? s.bloodGroup ?? '',
          s.course || '',
          s.year || '1st Year',
          s.address || '',
          s.guardian_name ?? s.guardianName ?? '',
          s.guardian_relation ?? s.guardianRelation ?? 'Father',
          s.guardian_phone ?? s.guardianPhone ?? '',
          s.admission_date ?? s.admissionDate ?? new Date().toISOString().split('T')[0],
          s.status || 'Active',
          s.avatar || 'ST'
        ]
      );
      const newStuId = ins.rows[0].id;
      studentMap.set(String(s.id), newStuId);
      studentMap.set(rollNo, newStuId);

      // Re-link existing Student user account if email matches
      if (email) {
        const uRes = await client.query(
          `SELECT id FROM users WHERE role = 'Student' AND email IS NOT NULL AND LOWER(email) = $1 LIMIT 1`,
          [email]
        );
        if (uRes.rows.length) {
          await client.query(`UPDATE students SET user_id = $1 WHERE id = $2`, [uRes.rows[0].id, newStuId]);
        }
      }

      // Handle legacy flat roomId on student object if room_allocations array isn't provided
      if (!Array.isArray(data.room_allocations) && (s.roomId || s.roomNumber) && (s.status || 'Active') === 'Active') {
        const targetRoomId = roomMap.get(String(s.roomId)) || roomMap.get(String(s.roomNumber));
        if (targetRoomId) {
          const freeBed = await client.query(
            `SELECT id FROM beds WHERE room_id = $1 AND is_occupied = FALSE ORDER BY bed_number ASC LIMIT 1`,
            [targetRoomId]
          );
          if (freeBed.rows.length) {
            await client.query(`UPDATE beds SET is_occupied = TRUE WHERE id = $1`, [freeBed.rows[0].id]);
            await client.query(
              `INSERT INTO room_allocations (student_id, room_id, bed_id, is_active, notes)
               VALUES ($1, $2, $3, TRUE, 'Restored from backup')`,
              [newStuId, targetRoomId, freeBed.rows[0].id]
            );
          }
        }
      }
    }

    if (Array.isArray(data.room_allocations)) {
      for (const a of data.room_allocations) {
        if (a.is_active === false) continue;
        const newStuId = studentMap.get(String(a.student_id));
        const newRoomId = roomMap.get(String(a.room_id));
        if (!newStuId || !newRoomId) continue;
        const freeBed = await client.query(
          `SELECT id FROM beds WHERE room_id = $1 AND is_occupied = FALSE ORDER BY bed_number ASC LIMIT 1`,
          [newRoomId]
        );
        if (!freeBed.rows.length) {
          throw new AppError('Backup violates room capacity constraints.', 400);
        }
        await client.query(`UPDATE beds SET is_occupied = TRUE WHERE id = $1`, [freeBed.rows[0].id]);
        await client.query(
          `INSERT INTO room_allocations (student_id, room_id, bed_id, allocated_at, is_active, notes)
           VALUES ($1, $2, $3, COALESCE($4::TIMESTAMPTZ, NOW()), TRUE, $5)`,
          [newStuId, newRoomId, freeBed.rows[0].id, a.allocated_at || null, a.notes || 'Restored allocation']
        );
      }
    }

    // Recompute all room statuses
    await client.query(`
      UPDATE rooms r
      SET status = CASE
        WHEN r.status = 'Maintenance' THEN 'Maintenance'
        WHEN COALESCE(occ.cnt, 0) = 0 THEN 'Available'
        WHEN COALESCE(occ.cnt, 0) >= r.capacity THEN 'Occupied'
        ELSE 'Partially Occupied'
      END
      FROM (
        SELECT room_id, COUNT(*)::INT AS cnt FROM room_allocations WHERE is_active = TRUE GROUP BY room_id
      ) occ
      WHERE r.id = occ.room_id
    `);

    const menus = data.mess_menus || data.messMenu || [];
    for (const m of menus) {
      await client.query(
        `INSERT INTO mess_menus (day_of_week, meal_type, items, special_tag)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (day_of_week, meal_type) DO UPDATE SET items = EXCLUDED.items, special_tag = EXCLUDED.special_tag`,
        [m.day_of_week ?? m.day, m.meal_type ?? m.mealType, m.items, m.special_tag ?? m.specialTag ?? '']
      );
    }

    const attendance = data.mess_attendance || data.messAttendance || [];
    for (const a of attendance) {
      const stuId = studentMap.get(String(a.student_id ?? a.studentId)) || studentMap.get(String(a.studentRoll));
      if (!stuId) continue;
      await client.query(
        `INSERT INTO mess_attendance (attendance_date, meal_type, student_id, status)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (attendance_date, meal_type, student_id) DO UPDATE SET status = EXCLUDED.status`,
        [a.attendance_date ?? a.date, a.meal_type ?? a.mealType, stuId, a.status]
      );
    }

    const invoices = data.invoices || data.fees || [];
    const invoiceMap = new Map();
    for (const inv of invoices) {
      const stuId = studentMap.get(String(inv.student_id ?? inv.studentId)) || studentMap.get(String(inv.studentRoll));
      if (!stuId) continue;
      const totalAmt = Number(inv.total_amount ?? inv.totalAmount);
      const paidAmt = Number(inv.paid_amount ?? inv.paidAmount ?? 0);
      if (paidAmt > totalAmt) throw new AppError(`Invalid invoice ${inv.invoice_no || inv.invoiceNo}: paid exceeds total.`, 400);

      const insInv = await client.query(
        `INSERT INTO invoices (invoice_no, student_id, fee_type, total_amount, paid_amount, due_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          inv.invoice_no ?? inv.invoiceNo,
          stuId,
          inv.fee_type ?? inv.feeType ?? 'Semester Hostel & Mess Fee',
          totalAmt,
          paidAmt,
          inv.due_date ?? inv.dueDate,
          inv.status || 'Pending'
        ]
      );
      invoiceMap.set(String(inv.id), insInv.rows[0].id);

      if (Array.isArray(inv.payments)) {
        for (const p of inv.payments) {
          await client.query(
            `INSERT INTO payments (invoice_id, amount, payment_date, method, transaction_id, notes)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [insInv.rows[0].id, Number(p.amount), p.date, p.method || 'Cash', p.transactionId || '', p.notes || '']
          );
        }
      }
    }

    if (Array.isArray(data.payments)) {
      for (const p of data.payments) {
        const newInvId = invoiceMap.get(String(p.invoice_id));
        if (!newInvId) continue;
        await client.query(
          `INSERT INTO payments (invoice_id, amount, payment_date, method, transaction_id, notes)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [newInvId, Number(p.amount), p.payment_date, p.method || 'Cash', p.transaction_id || '', p.notes || '']
        );
      }
    }

    const visitors = data.visitors || [];
    for (const v of visitors) {
      const stuId = studentMap.get(String(v.student_id ?? v.studentId)) || studentMap.get(String(v.studentRoll));
      if (!stuId) continue;
      await client.query(
        `INSERT INTO visitors (visitor_name, phone, student_id, relation, purpose, id_proof, check_in_time, check_out_time, status)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::TIMESTAMPTZ, NOW()), $8::TIMESTAMPTZ, $9)`,
        [
          v.visitor_name ?? v.visitorName,
          v.phone,
          stuId,
          v.relation || 'Relative',
          v.purpose || 'Personal Visit',
          v.id_proof ?? v.idProof ?? 'ID Verified',
          v.check_in_time ?? v.checkInTime ?? null,
          v.check_out_time ?? v.checkOutTime ?? null,
          v.status || 'Checked Out'
        ]
      );
    }

    const complaints = data.complaints || [];
    for (const c of complaints) {
      const stuId = studentMap.get(String(c.student_id ?? c.studentId)) || studentMap.get(String(c.studentRoll));
      if (!stuId) continue;
      const insComp = await client.query(
        `INSERT INTO complaints (ticket_no, student_id, category, title, description, priority, status, assigned_to, resolution_notes, created_at, resolved_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::TIMESTAMPTZ, NOW()), $11::TIMESTAMPTZ)
         RETURNING id`,
        [
          c.ticket_no ?? c.ticketNo,
          stuId,
          c.category || 'General',
          c.title,
          c.description,
          c.priority || 'Medium',
          c.status || 'Pending',
          c.assigned_to ?? c.assignedTo ?? 'Unassigned',
          c.resolution_notes ?? c.resolutionNotes ?? '',
          c.created_at ?? c.createdAt ?? null,
          c.resolved_at ?? c.resolvedAt ?? null
        ]
      );
      await client.query(
        `INSERT INTO complaint_updates (complaint_id, previous_status, new_status, assigned_to, notes)
         VALUES ($1, NULL, $2, $3, 'Restored from backup')`,
        [insComp.rows[0].id, c.status || 'Pending', c.assigned_to ?? c.assignedTo ?? 'Unassigned']
      );
    }

    await logActivity(client, {
      userId: actorUserId,
      type: 'system',
      title: 'System Data Restored',
      description: 'Full PostgreSQL database backup was validated and restored',
      icon: 'info'
    });

    return true;
  });
}

async function resetDemoData(actorUserId = null) {
  const seedSqlPath = path.resolve(__dirname, '../database/seed.sql');
  const seedSql = fs.readFileSync(seedSqlPath, 'utf8');

  return withTransaction(async (client) => {
    await client.query(`
      TRUNCATE TABLE
        complaint_updates,
        complaints,
        visitors,
        payments,
        invoices,
        mess_attendance,
        mess_menus,
        room_allocations,
        beds,
        students,
        rooms,
        activity_logs
      RESTART IDENTITY CASCADE
    `);

    // Execute seed.sql statements (strip BEGIN;/COMMIT; since we are already inside withTransaction)
    const innerSql = seedSql.replace(/^\s*BEGIN;\s*$/im, '').replace(/^\s*COMMIT;\s*$/im, '');
    await client.query(innerSql);

    // Re-link any existing Student users by email
    await client.query(`
      UPDATE students s
      SET user_id = u.id
      FROM users u
      WHERE u.role = 'Student' AND u.email IS NOT NULL AND LOWER(u.email) = LOWER(s.email)
    `);

    await logActivity(client, {
      userId: actorUserId,
      type: 'system',
      title: 'System Reset',
      description: 'Operational records reset to initial demonstration dataset',
      icon: 'info'
    });

    return true;
  });
}

module.exports = {
  getSystemInfo,
  exportBackup,
  restoreBackup,
  resetDemoData
};

