const express = require('express');
const { body, param } = require('express-validator');
const visitorController = require('../controllers/visitorController');
const { requireAdmin } = require('../middleware/auth');
const { handleValidationErrors } = require('../middleware/validate');

const router = express.Router();

const idParamValidation = [
  param('id').isInt({ min: 1 }).withMessage('Invalid visitor ID.'),
  handleValidationErrors
];

const visitorValidation = [
  body('visitorName').trim().notEmpty().withMessage('Visitor name is required.').isLength({ max: 150 }),
  body('phone').trim().notEmpty().withMessage('Visitor phone number is required.').isLength({ max: 30 }),
  body('studentId').isInt({ min: 1 }).withMessage('Valid studentId is required.'),
  body('relation').optional().trim().isLength({ max: 80 }),
  body('purpose').optional().trim().isLength({ max: 500 }),
  body('idProof').optional().trim().isLength({ max: 150 }),
  handleValidationErrors
];

router.use(requireAdmin);

router.get('/', visitorController.listVisitors);
router.get('/:id', idParamValidation, visitorController.getVisitorById);
router.post('/', visitorValidation, visitorController.registerVisitor);
router.put('/:id', idParamValidation, visitorValidation, visitorController.updateVisitor);
router.patch('/:id/checkout', idParamValidation, visitorController.checkOutVisitor);
router.delete('/:id', idParamValidation, visitorController.deleteVisitor);

module.exports = router;

