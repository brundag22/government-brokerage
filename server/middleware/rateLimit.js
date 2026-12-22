// Lightweight sliding-window in-memory rate limiter (no external dependency required)
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  message = 'Too many attempts. Please wait and try again.',
  keyFn = (req) => req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.socket?.remoteAddress || 'unknown',
} = {}) {
  const hits = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  }, Math.max(windowMs, 60_000));
  if (cleanupTimer.unref) cleanupTimer.unref();

  return (req, res, next) => {
    const key = keyFn(req);
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) || []).filter((t) => t > cutoff);

    if (recent.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: message, retry_after_seconds: retryAfterSec });
    }

    recent.push(now);
    hits.set(key, recent);
    next();
  };
}
