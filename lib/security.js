/**
 * Security & Sanitization utilities for AWSSBG
 * - Constant-time password verification
 * - Secure signed session tokens with expiry
 * - IP login rate-limiting
 * - HTML escaping to prevent XSS / HTML injection in emails
 * - CSV injection formula neutralization
 */

const crypto = require('crypto');

const SESSION_COOKIE_NAME = 'awssbg_session';
const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

// In-memory rate limiting map: ip -> { count: number, resetAt: number }
const loginAttempts = new Map();
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const MAX_FAILED_ATTEMPTS = 5;

/**
 * Compare two password strings in constant time using SHA-256 hashes.
 * @param {string} provided
 * @param {string} expected
 * @returns {boolean}
 */
function verifyPassword(provided, expected) {
  if (!provided || !expected || typeof provided !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const h1 = crypto.createHash('sha256').update(provided.trim()).digest();
  const h2 = crypto.createHash('sha256').update(expected.trim()).digest();
  return crypto.timingSafeEqual(h1, h2);
}

/**
 * Create a signed session token.
 * Payload includes expiry timestamp.
 * Format: base64url(payload).base64url(signature)
 * @param {string} secret
 * @returns {string}
 */
function createSessionToken(secret) {
  if (!secret) throw new Error('Secret required to create session token');
  const exp = Date.now() + SESSION_MAX_AGE_MS;
  const payload = Buffer.from(JSON.stringify({ exp, iat: Date.now() })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

/**
 * Verify session token validity, expiration, and signature.
 * @param {string} token
 * @param {string} secret
 * @returns {boolean}
 */
function verifySessionToken(token, secret) {
  if (!token || !secret || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;

  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expSigBuf = Buffer.from(expectedSignature);
  if (sigBuf.length !== expSigBuf.length || !crypto.timingSafeEqual(sigBuf, expSigBuf)) {
    return false;
  }

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!data.exp || typeof data.exp !== 'number') return false;
    if (Date.now() > data.exp) return false; // Expired
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if IP is currently rate-limited for login attempts.
 * @param {string} ip
 * @returns {{ allowed: boolean, waitSeconds?: number }}
 */
function checkLoginRateLimit(ip) {
  const now = Date.now();
  const record = loginAttempts.get(ip);
  if (!record || now > record.resetAt) {
    return { allowed: true };
  }
  if (record.count >= MAX_FAILED_ATTEMPTS) {
    const waitSeconds = Math.ceil((record.resetAt - now) / 1000);
    return { allowed: false, waitSeconds };
  }
  return { allowed: true };
}

/**
 * Record a failed login attempt for an IP.
 * @param {string} ip
 */
function recordLoginFailure(ip) {
  const now = Date.now();
  const record = loginAttempts.get(ip);
  if (!record || now > record.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    record.count++;
  }
}

/**
 * Clear failed login attempts on successful login.
 * @param {string} ip
 */
function clearLoginAttempts(ip) {
  loginAttempts.delete(ip);
}

/**
 * Escape HTML special characters to prevent HTML/XSS injection.
 * @param {*} val
 * @returns {string}
 */
function escapeHTML(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Neutralise CSV formula injection characters (=, +, -, @, \t, \r).
 * If a value starts with one of these, prefix it with a single quote.
 * @param {*} val
 * @returns {string}
 */
function sanitizeCSVValue(val) {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

module.exports = {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_MS,
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginAttempts,
  escapeHTML,
  sanitizeCSVValue,
};

