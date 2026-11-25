const authService = require('../services/authService');
const otpService = require('../services/otpService');
const { asyncHandler, AppError } = require('../utils/errors');
const { ensureCsrfToken } = require('../middleware/csrf');

async function establishUserSession(req, user) {
  let csrfToken;
  await new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.user = {
        id: user.id,
        email: user.email || null,
        fullName: user.fullName,
        role: user.role,
        studentId: user.studentId,
        rollNo: user.rollNo
      };
      csrfToken = ensureCsrfToken(req.session);
      req.session.save((saveErr) => {
        if (saveErr) return reject(saveErr);
        return resolve();
      });
    });
  });
  return csrfToken;
}

function createLoginHandler(expectedRole = null) {
  return asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const user = await authService.authenticateUser({ email, password, expectedRole });
    const csrfToken = await establishUserSession(req, user);

    res.json({
      success: true,
      message: `Signed in as ${user.role}.`,
      user,
      csrfToken
    });
  });
}

const login = createLoginHandler(null);
const adminLogin = createLoginHandler('Admin');
const studentLogin = asyncHandler(async (_req, _res) => {
  throw new AppError('Student portal accounts use passwordless Email OTP login. Please sign in with Email OTP.', 400);
});

const requestStudentSignupOtp = asyncHandler(async (req, res) => {
  const result = await otpService.requestSignupOtp(req.body);
  res.json({ success: true, ...result });
});

const verifyStudentSignupOtp = asyncHandler(async (req, res) => {
  const user = await otpService.verifySignupOtp(req.body);
  const csrfToken = await establishUserSession(req, user);
  res.json({
    success: true,
    message: 'Student account verified and signed in.',
    user,
    csrfToken
  });
});

const requestStudentLoginOtp = asyncHandler(async (req, res) => {
  const result = await otpService.requestLoginOtp(req.body);
  res.json({ success: true, ...result });
});

const verifyStudentLoginOtp = asyncHandler(async (req, res) => {
  const user = await otpService.verifyLoginOtp(req.body);
  const csrfToken = await establishUserSession(req, user);
  res.json({
    success: true,
    message: 'Signed in as Student.',
    user,
    csrfToken
  });
});

const resendStudentOtp = asyncHandler(async (req, res) => {
  const result = await otpService.resendOtp(req.body);
  res.json({ success: true, ...result });
});

const logout = asyncHandler(async (req, res) => {
  if (req.session) {
    await new Promise((resolve) => {
      req.session.destroy(() => resolve());
    });
  }
  res.clearCookie('hostelos.sid', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true'
  });
  res.json({ success: true, message: 'Logged out successfully.' });
});

const getMe = asyncHandler(async (req, res) => {
  if (!req.session || !req.session.user) {
    throw new AppError('Not authenticated.', 401);
  }
  const user = await authService.getCurrentUserProfile(req.session.user);
  if (!user) {
    req.session.destroy(() => {});
    throw new AppError('Session expired or account inactive.', 401);
  }
  const csrfToken = ensureCsrfToken(req.session);
  res.json({ success: true, user, csrfToken });
});

const verifySession = asyncHandler(async (req, res) => {
  if (!req.session || !req.session.user) {
    return res.json({ success: true, authenticated: false, user: null });
  }
  const user = await authService.getCurrentUserProfile(req.session.user);
  if (!user) {
    return res.json({ success: true, authenticated: false, user: null });
  }
  const csrfToken = ensureCsrfToken(req.session);
  return res.json({ success: true, authenticated: true, user, csrfToken });
});

module.exports = {
  login,
  adminLogin,
  studentLogin,
  requestStudentSignupOtp,
  verifyStudentSignupOtp,
  requestStudentLoginOtp,
  verifyStudentLoginOtp,
  resendStudentOtp,
  logout,
  getMe,
  verifySession
};
