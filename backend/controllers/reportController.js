const reportService = require('../services/reportService');
const { asyncHandler, AppError } = require('../utils/errors');

const getDashboardStats = asyncHandler(async (_req, res) => {
  const stats = await reportService.getDashboardStats();
  res.json({ success: true, data: stats });
});

const getActivities = asyncHandler(async (req, res) => {
  const activities = await reportService.getActivities(req.query.limit);
  res.json({ success: true, data: activities });
});

const getStudentSummary = asyncHandler(async (req, res) => {
  const studentId = req.session.user.studentId;
  if (!studentId) {
    throw new AppError('No student profile linked to this account.', 404);
  }
  const summary = await reportService.getStudentDashboardSummary(studentId);
  res.json({ success: true, data: summary });
});

const getReport = asyncHandler(async (req, res) => {
  const report = await reportService.generateReport(req.params.type, {
    startDate: req.query.startDate,
    endDate: req.query.endDate,
    q: req.query.q
  });
  res.json({ success: true, data: report });
});

module.exports = {
  getDashboardStats,
  getActivities,
  getStudentSummary,
  getReport
};

