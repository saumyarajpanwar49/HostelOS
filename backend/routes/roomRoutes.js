const express = require('express');
const { body, param } = require('express-validator');
const roomController = require('../controllers/roomController');
const { requireAdmin, requireStudent } = require('../middleware/auth');
const { handleValidationErrors } = require('../middleware/validate');

const router = express.Router();

const idParamValidation = [
  param('id').isInt({ min: 1 }).withMessage('Invalid room ID.'),
  handleValidationErrors
];

const roomValidation = [
  body('roomNumber').trim().notEmpty().withMessage('Room number is required.').isLength({ max: 30 }),
  body('block').optional().trim().notEmpty().isLength({ max: 20 }),
  body('floor').optional().isInt({ min: 0, max: 50 }).withMessage('Floor must be between 0 and 50.'),
  body('type').optional().isIn(['Single', 'Double', 'Triple', 'Dormitory']).withMessage('Invalid room type.'),
  body('capacity').isInt({ min: 1, max: 20 }).withMessage('Capacity must be between 1 and 20.'),
  body('pricePerSem').optional().isFloat({ min: 0 }).withMessage('Price must be 0 or greater.'),
  body('status').optional().isIn(['Available', 'Partially Occupied', 'Occupied', 'Maintenance']).withMessage('Invalid status.'),
  handleValidationErrors
];

router.get('/my-allocation', requireStudent, roomController.getMyAllocation);
router.get('/availability', requireAdmin, roomController.getAvailableRooms);
router.get('/', requireAdmin, roomController.listRooms);
router.get('/:id', requireAdmin, idParamValidation, roomController.getRoomById);
router.post('/', requireAdmin, roomValidation, roomController.createRoom);
router.put('/:id', requireAdmin, idParamValidation, roomValidation, roomController.updateRoom);
router.delete('/:id', requireAdmin, idParamValidation, roomController.deleteRoom);

router.post(
  '/:id/assign',
  requireAdmin,
  idParamValidation,
  [
    body('studentId').isInt({ min: 1 }).withMessage('Valid studentId is required.'),
    body('bedId').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('Invalid bedId.'),
    handleValidationErrors
  ],
  roomController.assignBed
);

router.post(
  '/transfer',
  requireAdmin,
  [
    body('studentId').isInt({ min: 1 }).withMessage('Valid studentId is required.'),
    body('targetRoomId').isInt({ min: 1 }).withMessage('Valid targetRoomId is required.'),
    body('targetBedId').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('Invalid targetBedId.'),
    handleValidationErrors
  ],
  roomController.transferStudent
);

module.exports = router;

