const express = require('express');
const reportController = require('../controllers/reportController');
const { requireAdmin, requireStudent } = require('../middleware/auth');

const router = express.Router();

router.get('/dashboard/stats', requireAdmin, reportController.getDashboardStats);
router.get('/dashboard/activities', requireAdmin, reportController.getActivities);
router.get('/dashboard/student-summary', requireStudent, reportController.getStudentSummary);
router.get('/reports/:type', requireAdmin, reportController.getReport);

module.exports = router;

