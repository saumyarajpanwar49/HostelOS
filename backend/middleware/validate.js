const { validationResult } = require('express-validator');

function handleValidationErrors(req, res, next) {
  const errors = validationResult(req);
  if (errors.isEmpty()) {
    return next();
  }

  const formatted = errors.array().map((err) => ({
    field: err.path || err.param,
    message: err.msg
  }));

  return res.status(400).json({
    success: false,
    message: formatted[0].message,
    errors: formatted
  });
}

module.exports = { handleValidationErrors };

