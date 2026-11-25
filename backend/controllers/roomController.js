const roomService = require('../services/roomService');
const { asyncHandler } = require('../utils/errors');

const listRooms = asyncHandler(async (req, res) => {
  const rooms = await roomService.getRooms({
    q: req.query.q,
    type: req.query.type,
    status: req.query.status,
    block: req.query.block,
    available: req.query.available
  });
  res.json({ success: true, data: rooms });
});

const getAvailableRooms = asyncHandler(async (_req, res) => {
  const rooms = await roomService.getRooms({ available: 'true' });
  res.json({ success: true, data: rooms });
});

const getMyAllocation = asyncHandler(async (req, res) => {
  const allocation = await roomService.getMyRoomAllocation(req.session.user.studentId);
  res.json({ success: true, data: allocation });
});

const getRoomById = asyncHandler(async (req, res) => {
  const room = await roomService.getRoomById(parseInt(req.params.id, 10));
  res.json({ success: true, data: room });
});

const createRoom = asyncHandler(async (req, res) => {
  const room = await roomService.createRoom(req.body, req.session.user.id);
  res.status(201).json({
    success: true,
    message: `Room ${room.roomNumber} created successfully.`,
    data: room
  });
});

const updateRoom = asyncHandler(async (req, res) => {
  const room = await roomService.updateRoom(parseInt(req.params.id, 10), req.body, req.session.user.id);
  res.json({
    success: true,
    message: `Room ${room.roomNumber} updated successfully.`,
    data: room
  });
});

const deleteRoom = asyncHandler(async (req, res) => {
  await roomService.deleteRoom(parseInt(req.params.id, 10), req.session.user.id);
  res.json({
    success: true,
    message: 'Room deleted successfully.'
  });
});

const assignBed = asyncHandler(async (req, res) => {
  const roomId = parseInt(req.params.id, 10);
  const { studentId, bedId, notes } = req.body;
  const allocation = await roomService.assignBed(
    {
      roomId,
      studentId: parseInt(studentId, 10),
      bedId: bedId ? parseInt(bedId, 10) : null,
      notes
    },
    req.session.user.id
  );
  res.json({
    success: true,
    message: 'Bed assigned successfully.',
    data: allocation
  });
});

const transferStudent = asyncHandler(async (req, res) => {
  const { studentId, targetRoomId, targetBedId, notes } = req.body;
  const allocation = await roomService.transferStudent(
    {
      studentId: parseInt(studentId, 10),
      targetRoomId: parseInt(targetRoomId, 10),
      targetBedId: targetBedId ? parseInt(targetBedId, 10) : null,
      notes
    },
    req.session.user.id
  );
  res.json({
    success: true,
    message: 'Student transferred successfully.',
    data: allocation
  });
});

module.exports = {
  listRooms,
  getAvailableRooms,
  getMyAllocation,
  getRoomById,
  createRoom,
  updateRoom,
  deleteRoom,
  assignBed,
  transferStudent
};

