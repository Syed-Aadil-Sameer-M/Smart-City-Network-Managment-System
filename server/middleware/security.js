const RATE_BUCKETS = new Map();

/**
 * Sets strict HTTP security headers on every response.
 */
export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; frame-ancestors 'none'; base-uri 'self';"
  );
  res.removeHeader('X-Powered-By');
  next();
}

/**
 * Recursively strips MongoDB operator keys ($...) and __proto__/constructor/prototype
 * from untrusted request payloads to mitigate NoSQL injection & prototype pollution.
 */
export function stripNoSqlOperators(value) {
  if (Array.isArray(value)) {
    return value.map(stripNoSqlOperators);
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith('$') || k === '__proto__' || k === 'constructor' || k === 'prototype') {
        continue;
      }
      if (k.includes('.')) {
        continue;
      }
      clean[k] = stripNoSqlOperators(v);
    }
    return clean;
  }
  return value;
}

export function sanitizeRequestBody(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = stripNoSqlOperators(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    for (const [k, v] of Object.entries(req.query)) {
      if (k.startsWith('$') || typeof v === 'object') {
        delete req.query[k];
      }
    }
  }
  next();
}

/**
 * Escapes/strips dangerous HTML/script payloads from plain text fields.
 */
export function sanitizeText(value, maxLen = 500) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/<\s*\/?\s*(script|iframe|object|embed|style|link|meta)[^>]*>/gi, '')
    .replace(/on\w+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/javascript:/gi, '')
    .trim()
    .slice(0, maxLen);
}

export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function isValidUsername(username) {
  if (typeof username !== 'string') return false;
  const trimmed = username.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(trimmed);
}

export function isValidPhone(phone) {
  if (!phone) return true;
  if (typeof phone !== 'string') return false;
  const trimmed = phone.trim();
  return trimmed === '' || /^[+\d\s()-]{7,20}$/.test(trimmed);
}

export function validatePasswordStrength(password) {
  if (typeof password !== 'string') {
    return 'Password is required';
  }
  if (password.length < 8) {
    return 'Password must be at least 8 characters long';
  }
  if (password.length > 128) {
    return 'Password must not exceed 128 characters';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include uppercase, lowercase, and numeric characters';
  }
  return null;
}

export function isValidObjectIdString(id) {
  return typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
}

export function createRateLimiter({
  name = 'default',
  windowMs = 15 * 60 * 1000,
  max = 20,
  message = 'Too many requests. Please try again later.',
  keyGenerator = (req) => req.ip || req.headers['x-forwarded-for'] || 'unknown',
} = {}) {
  return (req, res, next) => {
    if (process.env.DISABLE_RATE_LIMIT === 'true') return next();
    const now = Date.now();
    const bucketKey = `${name}:${String(keyGenerator(req))}`;
    const entry = RATE_BUCKETS.get(bucketKey);

    if (!entry || entry.resetAt <= now) {
      RATE_BUCKETS.set(bucketKey, { count: 1, resetAt: now + windowMs });
      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - 1)));
      return next();
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: message, retry_after_seconds: retryAfterSec });
    }

    return next();
  };
}

export function resetRateLimiter(prefix) {
  if (!prefix) {
    RATE_BUCKETS.clear();
    return;
  }
  for (const key of RATE_BUCKETS.keys()) {
    if (key.startsWith(`${prefix}:`)) RATE_BUCKETS.delete(key);
  }
}
