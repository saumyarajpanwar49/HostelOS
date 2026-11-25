const settingsService = require('../services/settingsService');
const { asyncHandler } = require('../utils/errors');

const getSystemInfo = asyncHandler(async (_req, res) => {
  const info = await settingsService.getSystemInfo();
  res.json({ success: true, data: info });
});

const exportBackup = asyncHandler(async (_req, res) => {
  const backup = await settingsService.exportBackup();
  res.json({ success: true, data: backup });
});

const restoreBackup = asyncHandler(async (req, res) => {
  await settingsService.restoreBackup(req.body, req.session.user.id);
  res.json({ success: true, message: 'Database backup restored successfully.' });
});

const resetDemoData = asyncHandler(async (req, res) => {
  await settingsService.resetDemoData(req.session.user.id);
  res.json({ success: true, message: 'System data reset to demonstration dataset.' });
});

module.exports = {
  getSystemInfo,
  exportBackup,
  restoreBackup,
  resetDemoData
};

