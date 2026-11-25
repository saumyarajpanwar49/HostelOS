const { query, withTransaction } = require('../config/db');
const { AppError } = require('../utils/errors');
const { logActivity } = require('../utils/activityLogger');

function mapRoomRow(row) {
  const occupied = Number(row.occupied) || 0;
  const capacity = Number(row.capacity) || 0;
  return {
    id: row.id,
    roomNumber: row.room_number,
    block: row.block,
    floor: Number(row.floor),
    type: row.type,
    capacity,
    occupied,
    availableBeds: Math.max(0, capacity - occupied),
    status: row.status,
    pricePerSem: Number(row.price_per_sem),
    amenities: Array.isArray(row.amenities) ? row.amenities : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * Recomputes room status based on active allocations inside a transaction.
 */
async function syncRoomStatus(client, roomId) {
  const res = await client.query(
    `SELECT r.id, r.capacity, r.status,
            COUNT(ra.id) FILTER (WHERE ra.is_active = TRUE)::INT AS occupied
     FROM rooms r
     LEFT JOIN room_allocations ra ON ra.room_id = r.id AND ra.is_active = TRUE
     WHERE r.id = $1
     GROUP BY r.id`,
    [roomId]
  );

  if (!res.rows.length) return null;
  const room = res.rows[0];
  let nextStatus = room.status;

  if (room.status !== 'Maintenance') {
    if (room.occupied === 0) nextStatus = 'Available';
    else if (room.occupied >= room.capacity) nextStatus = 'Occupied';
    else nextStatus = 'Partially Occupied';

    if (nextStatus !== room.status) {
      await client.query(`UPDATE rooms SET status = $1, updated_at = NOW() WHERE id = $2`, [nextStatus, roomId]);
    }
  }
  return { occupied: room.occupied, status: nextStatus };
}

async function getRooms(filters = {}) {
  const params = [];
  const conditions = [];

  if (filters.q) {
    params.push(`%${filters.q.trim().toLowerCase()}%`);
    conditions.push(`(LOWER(r.room_number) LIKE $${params.length} OR LOWER(r.block) LIKE $${params.length} OR LOWER(r.type) LIKE $${params.length} OR CAST(r.floor AS TEXT) LIKE $${params.length})`);
  }
  if (filters.type && filters.type !== 'all') {
    params.push(filters.type);
    conditions.push(`LOWER(r.type) = LOWER($${params.length})`);
  }
  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conditions.push(`LOWER(r.status) = LOWER($${params.length})`);
  }
  if (filters.block && filters.block !== 'all') {
    params.push(filters.block);
    conditions.push(`LOWER(r.block) = LOWER($${params.length})`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const havingClause = filters.available === 'true' ? `HAVING (r.capacity - COUNT(ra.id)) > 0 AND r.status <> 'Maintenance'` : '';

  const sql = `
    SELECT r.*, COUNT(ra.id)::INT AS occupied
    FROM rooms r
    LEFT JOIN room_allocations ra ON ra.room_id = r.id AND ra.is_active = TRUE
    ${whereClause}
    GROUP BY r.id
    ${havingClause}
    ORDER BY r.block ASC, r.floor ASC, r.room_number ASC
  `;

  const res = await query(sql, params);
  return res.rows.map(mapRoomRow);
}

async function getRoomById(roomId) {
  const res = await query(
    `SELECT r.*, COUNT(ra.id)::INT AS occupied
     FROM rooms r
     LEFT JOIN room_allocations ra ON ra.room_id = r.id AND ra.is_active = TRUE
     WHERE r.id = $1
     GROUP BY r.id`,
    [roomId]
  );
  if (!res.rows.length) {
    throw new AppError('Room not found.', 404);
  }

  const room = mapRoomRow(res.rows[0]);

  const bedsRes = await query(
    `SELECT b.id, b.bed_number, b.bed_label, b.is_occupied,
            s.id AS student_id, s.roll_no, s.name AS student_name, s.course, s.phone, s.admission_date, s.avatar
     FROM beds b
     LEFT JOIN room_allocations ra ON ra.bed_id = b.id AND ra.is_active = TRUE
     LEFT JOIN students s ON s.id = ra.student_id
     WHERE b.room_id = $1
     ORDER BY b.bed_number ASC`,
    [roomId]
  );

  room.beds = bedsRes.rows.map((b) => ({
    id: b.id,
    bedNumber: b.bed_number,
    bedLabel: b.bed_label,
    isOccupied: b.is_occupied,
    occupant: b.student_id ? {
      id: b.student_id,
      rollNo: b.roll_no,
      name: b.student_name,
      course: b.course,
      phone: b.phone,
      admissionDate: b.admission_date,
      avatar: b.avatar
    } : null
  }));

  room.occupants = room.beds.filter((b) => b.occupant).map((b) => ({
    ...b.occupant,
    bedNumber: b.bedNumber,
    bedLabel: b.bedLabel
  }));

  return room;
}

async function createRoom(data, actorUserId = null) {
  const roomNumber = String(data.roomNumber || '').trim();
  const block = String(data.block || 'A').trim().toUpperCase();
  const floor = parseInt(data.floor, 10);
  const type = data.type || 'Double';
  const capacity = parseInt(data.capacity, 10);
  const pricePerSem = parseFloat(data.pricePerSem) || 0;
  const status = data.status === 'Maintenance' ? 'Maintenance' : 'Available';
  const amenities = Array.isArray(data.amenities) ? data.amenities : [];

  return withTransaction(async (client) => {
    const dup = await client.query(`SELECT id FROM rooms WHERE LOWER(room_number) = LOWER($1)`, [roomNumber]);
    if (dup.rows.length) {
      throw new AppError(`Room number "${roomNumber}" already exists.`, 409);
    }

    const roomRes = await client.query(
      `INSERT INTO rooms (room_number, block, floor, type, capacity, status, price_per_sem, amenities)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [roomNumber, block, Number.isNaN(floor) ? 1 : floor, type, capacity, status, pricePerSem, amenities]
    );
    const room = roomRes.rows[0];

    for (let i = 1; i <= capacity; i++) {
      await client.query(
        `INSERT INTO beds (room_id, bed_number, bed_label, is_occupied)
         VALUES ($1, $2, $3, FALSE)`,
        [room.id, i, `Bed ${i}`]
      );
    }

    await logActivity(client, {
      userId: actorUserId,
      type: 'room',
      title: 'Room Created',
      description: `New Room ${roomNumber} (Block ${block}, ${capacity} beds) added`,
      icon: 'home'
    });

    return mapRoomRow({ ...room, occupied: 0 });
  });
}

async function updateRoom(roomId, data, actorUserId = null) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(`SELECT * FROM rooms WHERE id = $1 FOR UPDATE`, [roomId]);
    if (!existingRes.rows.length) {
      throw new AppError('Room not found.', 404);
    }
    const existing = existingRes.rows[0];

    const roomNumber = data.roomNumber !== undefined ? String(data.roomNumber).trim() : existing.room_number;
    const dup = await client.query(
      `SELECT id FROM rooms WHERE LOWER(room_number) = LOWER($1) AND id <> $2`,
      [roomNumber, roomId]
    );
    if (dup.rows.length) {
      throw new AppError(`Room number "${roomNumber}" already exists.`, 409);
    }

    const occRes = await client.query(
      `SELECT COUNT(*)::INT AS occupied FROM room_allocations WHERE room_id = $1 AND is_active = TRUE`,
      [roomId]
    );
    const currentOccupied = occRes.rows[0].occupied;

    const newCapacity = data.capacity !== undefined ? parseInt(data.capacity, 10) : existing.capacity;
    if (newCapacity < currentOccupied) {
      throw new AppError(`Cannot decrease capacity to ${newCapacity}. Room currently has ${currentOccupied} active occupant(s).`, 400);
    }

    let nextStatus = data.status || existing.status;
    if (nextStatus === 'Maintenance' && currentOccupied > 0) {
      throw new AppError(`Cannot mark Room ${roomNumber} as Maintenance while ${currentOccupied} student(s) occupy it.`, 400);
    }
    if (nextStatus !== 'Maintenance') {
      if (currentOccupied === 0) nextStatus = 'Available';
      else if (currentOccupied >= newCapacity) nextStatus = 'Occupied';
      else nextStatus = 'Partially Occupied';
    }

    const block = data.block !== undefined ? String(data.block).trim().toUpperCase() : existing.block;
    const floor = data.floor !== undefined ? parseInt(data.floor, 10) : existing.floor;
    const type = data.type || existing.type;
    const pricePerSem = data.pricePerSem !== undefined ? parseFloat(data.pricePerSem) : existing.price_per_sem;
    const amenities = Array.isArray(data.amenities) ? data.amenities : existing.amenities;

    const updatedRes = await client.query(
      `UPDATE rooms
       SET room_number = $1, block = $2, floor = $3, type = $4, capacity = $5,
           status = $6, price_per_sem = $7, amenities = $8, updated_at = NOW()
       WHERE id = $9
       RETURNING *`,
      [roomNumber, block, floor, type, newCapacity, nextStatus, pricePerSem, amenities, roomId]
    );

    // Sync beds when capacity changes
    if (newCapacity > existing.capacity) {
      for (let i = existing.capacity + 1; i <= newCapacity; i++) {
        await client.query(
          `INSERT INTO beds (room_id, bed_number, bed_label, is_occupied)
           VALUES ($1, $2, $3, FALSE)
           ON CONFLICT (room_id, bed_number) DO NOTHING`,
          [roomId, i, `Bed ${i}`]
        );
      }
    } else if (newCapacity < existing.capacity) {
      const occupiedHighBeds = await client.query(
        `SELECT id, bed_number FROM beds WHERE room_id = $1 AND bed_number > $2 AND is_occupied = TRUE`,
        [roomId, newCapacity]
      );
      if (occupiedHighBeds.rows.length > 0) {
        // Re-compact or block if higher-numbered bed is occupied
        throw new AppError('Cannot shrink capacity because a higher-numbered bed is currently occupied. Transfer the occupant first.', 409);
      }
      await client.query(`DELETE FROM beds WHERE room_id = $1 AND bed_number > $2`, [roomId, newCapacity]);
    }

    await logActivity(client, {
      userId: actorUserId,
      type: 'room',
      title: 'Room Updated',
      description: `Room ${roomNumber} details updated`,
      icon: 'home'
    });

    return mapRoomRow({ ...updatedRes.rows[0], occupied: currentOccupied });
  });
}

async function deleteRoom(roomId, actorUserId = null) {
  return withTransaction(async (client) => {
    const roomRes = await client.query(`SELECT * FROM rooms WHERE id = $1 FOR UPDATE`, [roomId]);
    if (!roomRes.rows.length) {
      throw new AppError('Room does not exist.', 404);
    }
    const room = roomRes.rows[0];

    const occRes = await client.query(
      `SELECT COUNT(*)::INT AS occupied FROM room_allocations WHERE room_id = $1 AND is_active = TRUE`,
      [roomId]
    );
    const activeCount = occRes.rows[0].occupied;
    if (activeCount > 0) {
      throw new AppError(`Cannot delete Room ${room.room_number}: It currently houses ${activeCount} student(s). Reassign or remove occupants first.`, 409);
    }

    await client.query(`DELETE FROM room_allocations WHERE room_id = $1`, [roomId]);
    await client.query(`DELETE FROM rooms WHERE id = $1`, [roomId]);

    await logActivity(client, {
      userId: actorUserId,
      type: 'room',
      title: 'Room Deleted',
      description: `Room ${room.room_number} was removed`,
      icon: 'home'
    });

    return true;
  });
}

/**
 * Assigns or transfers a student to a target room (and optional bed) inside an existing transaction.
 */
async function assignStudentToRoomInTx(client, { studentId, roomId, bedId = null, notes = '', actorUserId = null }) {
  const stuRes = await client.query(`SELECT id, name, roll_no, status FROM students WHERE id = $1 FOR UPDATE`, [studentId]);
  if (!stuRes.rows.length) {
    throw new AppError('Student not found.', 404);
  }
  const student = stuRes.rows[0];

  if (roomId && student.status !== 'Active') {
    throw new AppError(`Cannot allocate a bed to ${student.name}: student status is "${student.status}". Only Active students can occupy a bed.`, 400);
  }

  // Check current active allocation
  const currentAllocRes = await client.query(
    `SELECT id, room_id, bed_id FROM room_allocations WHERE student_id = $1 AND is_active = TRUE FOR UPDATE`,
    [studentId]
  );
  const currentAlloc = currentAllocRes.rows[0] || null;

  // If roomId is null, vacate any active allocation
  if (!roomId) {
    if (currentAlloc) {
      await client.query(
        `UPDATE room_allocations SET is_active = FALSE, vacated_at = NOW() WHERE id = $1`,
        [currentAlloc.id]
      );
      await client.query(`UPDATE beds SET is_occupied = FALSE, updated_at = NOW() WHERE id = $1`, [currentAlloc.bed_id]);
      await syncRoomStatus(client, currentAlloc.room_id);
    }
    return null;
  }

  // Already in the requested room (and bed if specified)
  if (currentAlloc && currentAlloc.room_id === Number(roomId) && (!bedId || currentAlloc.bed_id === Number(bedId))) {
    return currentAlloc;
  }

  // Lock target room
  const targetRoomRes = await client.query(`SELECT * FROM rooms WHERE id = $1 FOR UPDATE`, [roomId]);
  if (!targetRoomRes.rows.length) {
    throw new AppError('Selected room is invalid.', 404);
  }
  const targetRoom = targetRoomRes.rows[0];

  if (targetRoom.status === 'Maintenance') {
    throw new AppError(`Room ${targetRoom.room_number} is currently under maintenance. Please choose another room.`, 400);
  }

  // Vacate old allocation first (if transferring)
  let oldRoomId = null;
  if (currentAlloc) {
    oldRoomId = currentAlloc.room_id;
    await client.query(
      `UPDATE room_allocations SET is_active = FALSE, vacated_at = NOW() WHERE id = $1`,
      [currentAlloc.id]
    );
    await client.query(`UPDATE beds SET is_occupied = FALSE, updated_at = NOW() WHERE id = $1`, [currentAlloc.bed_id]);
  }

  // Find available bed in target room
  let targetBed;
  if (bedId) {
    const bedRes = await client.query(
      `SELECT * FROM beds WHERE id = $1 AND room_id = $2 FOR UPDATE`,
      [bedId, roomId]
    );
    if (!bedRes.rows.length) {
      throw new AppError('Selected bed does not belong to the target room.', 400);
    }
    if (bedRes.rows[0].is_occupied) {
      throw new AppError(`Bed ${bedRes.rows[0].bed_number} in Room ${targetRoom.room_number} is already occupied.`, 409);
    }
    targetBed = bedRes.rows[0];
  } else {
    const freeBedRes = await client.query(
      `SELECT * FROM beds WHERE room_id = $1 AND is_occupied = FALSE ORDER BY bed_number ASC LIMIT 1 FOR UPDATE`,
      [roomId]
    );
    if (!freeBedRes.rows.length) {
      throw new AppError(`Room ${targetRoom.room_number} is full (${targetRoom.capacity}/${targetRoom.capacity} beds occupied). Please select another room.`, 409);
    }
    targetBed = freeBedRes.rows[0];
  }

  await client.query(`UPDATE beds SET is_occupied = TRUE, updated_at = NOW() WHERE id = $1`, [targetBed.id]);

  const allocRes = await client.query(
    `INSERT INTO room_allocations (student_id, room_id, bed_id, is_active, notes)
     VALUES ($1, $2, $3, TRUE, $4)
     RETURNING *`,
    [studentId, roomId, targetBed.id, notes || (oldRoomId ? 'Room transfer' : 'Room allocation')]
  );

  if (oldRoomId && oldRoomId !== Number(roomId)) {
    await syncRoomStatus(client, oldRoomId);
  }
  await syncRoomStatus(client, roomId);

  if (actorUserId !== undefined) {
    await logActivity(client, {
      userId: actorUserId,
      type: 'room',
      title: oldRoomId ? 'Student Transferred' : 'Bed Allocated',
      description: `${student.name} (${student.roll_no}) assigned to Room ${targetRoom.room_number} (${targetBed.bed_label})`,
      icon: 'home'
    });
  }

  return allocRes.rows[0];
}

async function assignBed({ roomId, studentId, bedId = null, notes = '' }, actorUserId = null) {
  return withTransaction(async (client) => {
    const alloc = await assignStudentToRoomInTx(client, { studentId, roomId, bedId, notes, actorUserId });
    return alloc;
  });
}

async function transferStudent({ studentId, targetRoomId, targetBedId = null, notes = '' }, actorUserId = null) {
  return withTransaction(async (client) => {
    const alloc = await assignStudentToRoomInTx(client, {
      studentId,
      roomId: targetRoomId,
      bedId: targetBedId,
      notes: notes || 'Room transfer',
      actorUserId
    });
    return alloc;
  });
}

async function getMyRoomAllocation(studentId) {
  if (!studentId) {
    throw new AppError('Student profile not linked to this account.', 404);
  }
  const res = await query(
    `SELECT ra.id AS allocation_id, ra.allocated_at, ra.notes,
            r.id AS room_id, r.room_number, r.block, r.floor, r.type, r.capacity, r.price_per_sem, r.amenities, r.status,
            b.id AS bed_id, b.bed_number, b.bed_label
     FROM room_allocations ra
     JOIN rooms r ON r.id = ra.room_id
     JOIN beds b ON b.id = ra.bed_id
     WHERE ra.student_id = $1 AND ra.is_active = TRUE
     LIMIT 1`,
    [studentId]
  );

  if (!res.rows.length) {
    return null;
  }
  const row = res.rows[0];
  return {
    allocationId: row.allocation_id,
    allocatedAt: row.allocated_at,
    notes: row.notes,
    room: {
      id: row.room_id,
      roomNumber: row.room_number,
      block: row.block,
      floor: Number(row.floor),
      type: row.type,
      capacity: Number(row.capacity),
      pricePerSem: Number(row.price_per_sem),
      amenities: row.amenities || [],
      status: row.status
    },
    bed: {
      id: row.bed_id,
      bedNumber: row.bed_number,
      bedLabel: row.bed_label
    }
  };
}

module.exports = {
  getRooms,
  getRoomById,
  createRoom,
  updateRoom,
  deleteRoom,
  assignBed,
  transferStudent,
  assignStudentToRoomInTx,
  syncRoomStatus,
  getMyRoomAllocation
};

