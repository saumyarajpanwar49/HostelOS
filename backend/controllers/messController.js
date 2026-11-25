const messService = require('../services/messService');
const { asyncHandler, AppError } = require('../utils/errors');

const getMenus = asyncHandler(async (req, res) => {
  const menus = await messService.getMenus({
    day: req.query.day,
    mealType: req.query.mealType
  });
  res.json({ success: true, data: menus });
});

const saveMenu = asyncHandler(async (req, res) => {
  const item = await messService.saveMenuItem(req.body, req.session.user.id);
  res.status(req.body.id ? 200 : 201).json({
    success: true,
    message: `${item.day} ${item.mealType} menu saved.`,
    data: item
  });
});

const updateMenu = asyncHandler(async (req, res) => {
  const item = await messService.saveMenuItem({ ...req.body, id: parseInt(req.params.id, 10) }, req.session.user.id);
  res.json({
    success: true,
    message: `${item.day} ${item.mealType} menu updated.`,
    data: item
  });
});

const deleteMenu = asyncHandler(async (req, res) => {
  await messService.deleteMenuItem(parseInt(req.params.id, 10), req.session.user.id);
  res.json({ success: true, message: 'Menu item removed.' });
});

const getAttendance = asyncHandler(async (req, res) => {
  const records = await messService.getAttendance({
    date: req.query.date,
    mealType: req.query.mealType,
    studentId: req.query.studentId ? parseInt(req.query.studentId, 10) : undefined
  });
  res.json({ success: true, data: records });
});

const getMyAttendance = asyncHandler(async (req, res) => {
  if (!req.session.user.studentId) {
    throw new AppError('No student profile linked to this account.', 404);
  }
  const records = await messService.getAttendance({
    date: req.query.date,
    mealType: req.query.mealType,
    studentId: req.session.user.studentId
  });
  res.json({ success: true, data: records });
});

const markAttendance = asyncHandler(async (req, res) => {
  const records = await messService.markAttendance(req.body, req.session.user.id);
  res.json({
    success: true,
    message: `Attendance saved for ${req.body.mealType} on ${req.body.date}.`,
    data: records
  });
});

module.exports = {
  getMenus,
  saveMenu,
  updateMenu,
  deleteMenu,
  getAttendance,
  getMyAttendance,
  markAttendance
};

