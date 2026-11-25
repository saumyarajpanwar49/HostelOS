const express = require('express');
const { body } = require('express-validator');
const authController = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const { handleValidationErrors } = require('../middleware/validate');
const { createLoginRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();

const loginRateLimiter = createLoginRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 20
});

const otpRequestRateLimiter = createLoginRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 25
});

const otpVerifyRateLimiter = createLoginRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 30
});

const loginValidation = [
  body('email').trim().isEmail().withMessage('Please enter a valid email address.'),
  body('password').isString().notEmpty().withMessage('Password is required.'),
  handleValidationErrors
];

const signupOtpRequestValidation = [
  body('rollNo').trim().notEmpty().withMessage('Roll / Registration Number is required.').isLength({ max: 50 }),
  body('email').trim().isEmail().withMessage('Please enter a valid registered email address.'),
  handleValidationErrors
];

const signupOtpVerifyValidation = [
  ...signupOtpRequestValidation.slice(0, 2),
  body('otp').trim().matches(/^\d{6}$/).withMessage('Please enter a valid 6-digit OTP.'),
  handleValidationErrors
];

const loginOtpRequestValidation = [
  body('identifier')
    .trim()
    .notEmpty()
    .withMessage('Registered Email or Roll Number is required.')
    .isLength({ max: 255 }),
  handleValidationErrors
];

const loginOtpVerifyValidation = [
  body('identifier')
    .trim()
    .notEmpty()
    .withMessage('Registered Email or Roll Number is required.')
    .isLength({ max: 255 }),
  body('otp').trim().matches(/^\d{6}$/).withMessage('Please enter a valid 6-digit OTP.'),
  handleValidationErrors
];

const resendOtpValidation = [
  body('purpose').isIn(['signup', 'login']).withMessage('Invalid OTP purpose.'),
  body('rollNo').optional().trim().isLength({ max: 50 }),
  body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Invalid email address.'),
  body('identifier').optional().trim().isLength({ max: 255 }),
  handleValidationErrors
];

// Password-based Admin authentication
router.post('/login', loginRateLimiter, loginValidation, authController.login);
router.post('/admin/login', loginRateLimiter, loginValidation, authController.adminLogin);
router.post('/student/login', loginRateLimiter, loginValidation, authController.studentLogin);

// Passwordless Student Signup + Email OTP Login
router.post('/student/signup/request-otp', otpRequestRateLimiter, signupOtpRequestValidation, authController.requestStudentSignupOtp);
router.post('/student/signup/verify-otp', otpVerifyRateLimiter, signupOtpVerifyValidation, authController.verifyStudentSignupOtp);
router.post('/student/login/request-otp', otpRequestRateLimiter, loginOtpRequestValidation, authController.requestStudentLoginOtp);
router.post('/student/login/verify-otp', otpVerifyRateLimiter, loginOtpVerifyValidation, authController.verifyStudentLoginOtp);
router.post('/student/otp/resend', otpRequestRateLimiter, resendOtpValidation, authController.resendStudentOtp);

// Session endpoints
router.post('/logout', authController.logout);
router.get('/me', requireAuth, authController.getMe);
router.get('/session', authController.verifySession);

module.exports = router;
