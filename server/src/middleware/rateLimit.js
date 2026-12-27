export function createRateLimiter({ maxAttempts = 20, windowMs = 15 * 60 * 1000 } = {}) {
  const attempts = new Map();

  const middleware = (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (attempts.get(key) || []).filter((ts) => ts > cutoff);

    if (recent.length >= maxAttempts) {
      return res.status(429).json({
        error: 'Too many login attempts. Please wait a few minutes and try again.',
      });
    }

    recent.push(now);
    attempts.set(key, recent);

    if (attempts.size > 1000) {
      for (const [k, list] of attempts.entries()) {
        if (list.every((ts) => ts <= cutoff)) {
          attempts.delete(k);
        }
      }
    }

    return next();
  };

  middleware.reset = () => attempts.clear();
  return middleware;
}
