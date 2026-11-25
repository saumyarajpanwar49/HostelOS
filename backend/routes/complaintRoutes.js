const express = require('express');
const { body, param } = require('express-validator');
const complaintController = require('../controllers/complaintController');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { handleValidationErrors } = require('../middleware/validate');

const router = express.Router();

const idParamValidation = [
  param('id').isInt({ min: 1 }).withMessage('Invalid complaint ID.'),
  handleValidationErrors
];

router.get('/', requireAuth, complaintController.listComplaints);
router.get('/:id', requireAuth, idParamValidation, complaintController.getComplaintById);

router.post(
  '/',
  requireAuth,
  [
    body('studentId').optional().isInt({ min: 1 }).withMessage('Invalid studentId.'),
    body('title').trim().notEmpty().withMessage('Complaint title is required.').isLength({ max: 255 }),
    body('description').trim().notEmpty().withMessage('Complaint description is required.'),
    body('category').optional().trim().isLength({ max: 80 }),
    body('priority').optional().isIn(['Low', 'Medium', 'High', 'Urgent']).withMessage('Invalid priority.'),
    handleValidationErrors
  ],
  complaintController.createComplaint
);

router.put(
  '/:id',
  requireAdmin,
  idParamValidation,
  [
    body('title').trim().notEmpty().withMessage('Complaint title is required.').isLength({ max: 255 }),
    body('description').trim().notEmpty().withMessage('Complaint description is required.'),
    body('priority').optional().isIn(['Low', 'Medium', 'High', 'Urgent']),
    handleValidationErrors
  ],
  complaintController.updateComplaint
);

router.patch(
  '/:id/status',
  requireAdmin,
  idParamValidation,
  [
    body('status').isIn(['Pending', 'In Progress', 'Resolved', 'Rejected']).withMessage('Invalid complaint status.'),
    body('assignedTo').optional({ values: 'null' }).isString().isLength({ max: 150 }),
    body('resolutionNotes').optional({ values: 'null' }).isString(),
    handleValidationErrors
  ],
  complaintController.updateComplaintStatus
);

router.delete('/:id', requireAdmin, idParamValidation, complaintController.deleteComplaint);

module.exports = router;

