const express = require('express');
const { body, param } = require('express-validator');
const messController = require('../controllers/messController');
const { requireAuth, requireAdmin, requireStudent } = require('../middleware/auth');
const { handleValidationErrors } = require('../middleware/validate');

const router = express.Router();

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MEALS = ['Breakfast', 'Lunch', 'Snacks', 'Dinner'];

const menuValidation = [
  body('day').isIn(DAYS).withMessage('Invalid day of week.'),
  body('mealType').isIn(MEALS).withMessage('Invalid meal type.'),
  body('items').trim().notEmpty().withMessage('Menu items text is required.'),
  body('specialTag').optional().isString().isLength({ max: 100 }),
  handleValidationErrors
];

router.get('/menus', requireAuth, messController.getMenus);
router.post('/menus', requireAdmin, menuValidation, messController.saveMenu);
router.put(
  '/menus/:id',
  requireAdmin,
  [param('id').isInt({ min: 1 }).withMessage('Invalid menu ID.'), ...menuValidation],
  messController.updateMenu
);
router.delete(
  '/menus/:id',
  requireAdmin,
  [param('id').isInt({ min: 1 }).withMessage('Invalid menu ID.'), handleValidationErrors],
  messController.deleteMenu
);

router.get('/attendance/me', requireStudent, messController.getMyAttendance);
router.get('/attendance', requireAdmin, messController.getAttendance);
router.post(
  '/attendance',
  requireAdmin,
  [
    body('date').isISO8601().withMessage('Valid attendance date (YYYY-MM-DD) is required.'),
    body('mealType').isIn(MEALS).withMessage('Invalid meal type.'),
    body('attendanceMap').isObject().withMessage('attendanceMap object is required.'),
    handleValidationErrors
  ],
  messController.markAttendance
);

module.exports = router;

