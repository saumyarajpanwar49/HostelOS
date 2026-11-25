const express = require('express');
const { body, param } = require('express-validator');
const feeController = require('../controllers/feeController');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { handleValidationErrors } = require('../middleware/validate');

const router = express.Router();

const idParamValidation = [
  param('id').isInt({ min: 1 }).withMessage('Invalid fee invoice ID.'),
  handleValidationErrors
];

router.get('/', requireAuth, feeController.listFees);
router.get('/:id', requireAuth, idParamValidation, feeController.getFeeById);
router.get('/:id/receipt', requireAuth, idParamValidation, feeController.getFeeReceipt);

router.post(
  '/',
  requireAdmin,
  [
    body('studentId').isInt({ min: 1 }).withMessage('Valid student is required.'),
    body('totalAmount').isFloat({ gt: 0 }).withMessage('Total amount must be greater than zero.'),
    body('paidAmount').optional().isFloat({ min: 0 }).withMessage('Paid amount cannot be negative.'),
    body('feeType').optional().trim().notEmpty().isLength({ max: 150 }),
    body('dueDate').optional().isISO8601().withMessage('Invalid due date.'),
    body('paymentMethod').optional().isIn(['Cash', 'UPI', 'Bank Transfer', 'Card']),
    handleValidationErrors
  ],
  feeController.createInvoice
);

router.put(
  '/:id',
  requireAdmin,
  idParamValidation,
  [
    body('studentId').optional().isInt({ min: 1 }),
    body('totalAmount').optional().isFloat({ gt: 0 }).withMessage('Total amount must be greater than zero.'),
    body('dueDate').optional().isISO8601().withMessage('Invalid due date.'),
    handleValidationErrors
  ],
  feeController.updateInvoice
);

router.post(
  '/:id/payments',
  requireAdmin,
  idParamValidation,
  [
    body('amount').isFloat({ gt: 0 }).withMessage('Payment amount must be greater than zero.'),
    body('method').optional().isIn(['Cash', 'UPI', 'Bank Transfer', 'Card']).withMessage('Invalid payment method.'),
    body('date').optional().isISO8601().withMessage('Invalid payment date.'),
    handleValidationErrors
  ],
  feeController.recordPayment
);

router.delete('/:id', requireAdmin, idParamValidation, feeController.deleteInvoice);

module.exports = router;

