const { AppError } = require('../utils/errors');

function notFoundHandler(req, res, next) {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      success: false,
      message: `API endpoint not found: ${req.method} ${req.originalUrl}`
    });
  }
  return next();
}

function errorHandler(err, req, res, _next) {
  // Handle known AppError
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(err.details ? { details: err.details } : {})
    });
  }

  // Handle PostgreSQL constraint errors cleanly
  if (err && err.code) {
    if (err.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'Duplicate value violates unique constraint.'
      });
    }
    if (err.code === '23503') {
      return res.status(409).json({
        success: false,
        message: 'Operation blocked because related records depend on this entry.'
      });
    }
    if (err.code === '23514') {
      return res.status(400).json({
        success: false,
        message: 'Input value violates database validation constraint.'
      });
    }
    if (err.code === '22P02') {
      return res.status(400).json({
        success: false,
        message: 'Invalid identifier or parameter format.'
      });
    }
  }

  // Handle malformed JSON body
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON request body.'
    });
  }

  console.error('[ErrorHandler]', err.message);
  return res.status(500).json({
    success: false,
    message: 'An unexpected server error occurred.'
  });
}

module.exports = {
  notFoundHandler,
  errorHandler
};

