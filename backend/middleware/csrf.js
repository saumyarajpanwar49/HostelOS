const crypto = require('crypto');
const { AppError } = require('../utils/errors');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function ensureCsrfToken(session) {
  if (!session.csrfToken) {
    session.csrfToken = crypto.randomBytes(24).toString('hex');
  }
  return session.csrfToken;
}

function timingSafeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Protects session-authenticated state-changing endpoints against CSRF:
 * 1. Verifies Origin / Referer matches server Host if supplied by browser.
 * 2. Requires matching X-CSRF-Token header for authenticated mutating requests.
 */
function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const host = req.get('host');
  const origin = req.get('origin');
  const referer = req.get('referer');

  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (host && originHost !== host) {
        return next(new AppError('CSRF validation failed: Cross-origin request blocked.', 403));
      }
    } catch (_e) {
      return next(new AppError('CSRF validation failed: Invalid Origin header.', 403));
    }
  } else if (referer) {
    try {
      const refererHost = new URL(referer).host;
      if (host && refererHost !== host) {
        return next(new AppError('CSRF validation failed: Cross-origin referer blocked.', 403));
      }
    } catch (_e) {
      return next(new AppError('CSRF validation failed: Invalid Referer header.', 403));
    }
  }

  // Enforce per-session CSRF token on authenticated mutating requests
  if (req.session && req.session.user) {
    const providedToken = req.get('x-csrf-token');
    const sessionToken = req.session.csrfToken;
    if (!sessionToken || !providedToken || !timingSafeCompare(providedToken, sessionToken)) {
      return next(new AppError('Invalid or missing CSRF token.', 403));
    }
  }

  return next();
}

module.exports = {
  ensureCsrfToken,
  csrfProtection
};

