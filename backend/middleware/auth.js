const { AppError } = require('../utils/errors');

function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    return next(new AppError('Authentication required. Please log in.', 401));
  }
  return next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      return next(new AppError('Authentication required. Please log in.', 401));
    }
    if (!allowedRoles.includes(req.session.user.role)) {
      return next(new AppError('Forbidden: You do not have permission to access this resource.', 403));
    }
    return next();
  };
}

const requireAdmin = requireRole('Admin');
const requireStudent = requireRole('Student');

module.exports = {
  requireAuth,
  requireRole,
  requireAdmin,
  requireStudent
};

