const express = require('express');
const settingsController = require('../controllers/settingsController');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.use(requireAdmin);

router.get('/info', settingsController.getSystemInfo);
router.get('/backup', settingsController.exportBackup);
router.post('/restore', settingsController.restoreBackup);
router.post('/reset-demo', settingsController.resetDemoData);

module.exports = router;

