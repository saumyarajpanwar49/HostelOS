const feeService = require('../services/feeService');
const { asyncHandler, AppError } = require('../utils/errors');

const listFees = asyncHandler(async (req, res) => {
  const { role, studentId } = req.session.user;
  const effectiveStudentId = role === 'Student'
    ? studentId
    : (req.query.studentId ? parseInt(req.query.studentId, 10) : undefined);

  if (role === 'Student' && !studentId) {
    throw new AppError('Student profile not linked to this account.', 404);
  }

  const fees = await feeService.getFees({
    studentId: effectiveStudentId,
    status: req.query.status,
    q: req.query.q
  });
  res.json({ success: true, data: fees });
});

const getFeeById = asyncHandler(async (req, res) => {
  const fee = await feeService.getFeeById(parseInt(req.params.id, 10));
  if (req.session.user.role === 'Student' && fee.studentId !== req.session.user.studentId) {
    throw new AppError('Forbidden: You can only view your own fee invoices.', 403);
  }
  res.json({ success: true, data: fee });
});

const getFeeReceipt = asyncHandler(async (req, res) => {
  const fee = await feeService.getFeeById(parseInt(req.params.id, 10));
  if (req.session.user.role === 'Student' && fee.studentId !== req.session.user.studentId) {
    throw new AppError('Forbidden: You can only view your own fee receipts.', 403);
  }
  res.json({
    success: true,
    data: {
      receiptTitle: 'HOSTEL MANAGEMENT SYSTEM - OFFICIAL FEE RECEIPT',
      generatedAt: new Date().toISOString(),
      invoice: fee
    }
  });
});

const createInvoice = asyncHandler(async (req, res) => {
  const invoice = await feeService.createInvoice(req.body, req.session.user.id);
  res.status(201).json({
    success: true,
    message: `Fee invoice ${invoice.invoiceNo} created.`,
    data: invoice
  });
});

const updateInvoice = asyncHandler(async (req, res) => {
  const invoice = await feeService.updateInvoice(parseInt(req.params.id, 10), req.body, req.session.user.id);
  res.json({
    success: true,
    message: `Fee invoice ${invoice.invoiceNo} updated.`,
    data: invoice
  });
});

const recordPayment = asyncHandler(async (req, res) => {
  const invoice = await feeService.recordPayment(parseInt(req.params.id, 10), req.body, req.session.user.id);
  res.status(201).json({
    success: true,
    message: 'Payment recorded successfully.',
    data: invoice
  });
});

const deleteInvoice = asyncHandler(async (req, res) => {
  await feeService.deleteInvoice(parseInt(req.params.id, 10), req.session.user.id);
  res.json({ success: true, message: 'Fee invoice deleted.' });
});

module.exports = {
  listFees,
  getFeeById,
  getFeeReceipt,
  createInvoice,
  updateInvoice,
  recordPayment,
  deleteInvoice
};

