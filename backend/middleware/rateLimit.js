/**
 * Simple in-memory login rate limiter middleware (no external dependencies).
 * Limits repeated login attempts per IP address within a rolling time window.
 */
function createLoginRateLimiter({ windowMs = 15 * 60 * 1000, maxAttempts = 15 } = {}) {
  const attempts = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of attempts.entries()) {
      if (entry.resetAt <= now) {
        attempts.delete(key);
      }
    }
  }, windowMs);

  if (cleanupTimer.unref) {
    cleanupTimer.unref();
  }

  return function loginRateLimiter(req, res, next) {
    const key = req.ip || req.connection?.remoteAddress || 'unknown';
    const now = Date.now();
    const record = attempts.get(key);

    if (!record || record.resetAt <= now) {
      attempts.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (record.count >= maxAttempts) {
      const retryAfterSec = Math.ceil((record.resetAt - now) / 1000);
      res.set('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        message: `Too many login attempts. Please try again in ${Math.ceil(retryAfterSec / 60)} minute(s).`
      });
    }

    record.count += 1;
    return next();
  };
}

module.exports = { createLoginRateLimiter };

