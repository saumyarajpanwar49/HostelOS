const express = require('express');
const { body, param } = require('express-validator');
const studentController = require('../controllers/studentController');
const { requireAuth, requireAdmin, requireStudent } = require('../middleware/auth');
const { handleValidationErrors } = require('../middleware/validate');

const router = express.Router();

const idParamValidation = [
  param('id').isInt({ min: 1 }).withMessage('Invalid student ID.'),
  handleValidationErrors
];

const studentValidation = [
  body('rollNo').trim().notEmpty().withMessage('Student roll number is required.').isLength({ max: 50 }),
  body('name').trim().notEmpty().withMessage('Student full name is required.').isLength({ max: 150 }),
  body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Invalid email format.'),
  body('gender').optional().isIn(['Male', 'Female', 'Other']).withMessage('Invalid gender value.'),
  body('status').optional().isIn(['Active', 'Inactive', 'Suspended', 'Graduated']).withMessage('Invalid status value.'),
  body('roomId').optional({ values: 'null' }).custom((val) => val === '' || val === null || Number.isInteger(Number(val))).withMessage('Invalid room ID.'),
  body('admissionDate').optional({ values: 'falsy' }).isISO8601().withMessage('Invalid admission date.'),
  handleValidationErrors
];

router.get('/me', requireStudent, studentController.getMyProfile);
router.get('/', requireAdmin, studentController.listStudents);
router.get('/:id', requireAuth, idParamValidation, studentController.getStudentById);
router.post('/', requireAdmin, studentValidation, studentController.createStudent);
router.put('/:id', requireAdmin, idParamValidation, studentValidation, studentController.updateStudent);
router.delete('/:id', requireAdmin, idParamValidation, studentController.deleteStudent);

router.post(
  '/:id/account',
  requireAdmin,
  idParamValidation,
  [
    body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Valid email address is required.'),
    body('isActive').optional().isBoolean(),
    handleValidationErrors
  ],
  studentController.configureStudentAccount
);

module.exports = router;
