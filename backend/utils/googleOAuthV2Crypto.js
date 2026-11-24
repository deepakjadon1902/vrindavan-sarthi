const crypto = require('node:crypto');

const TRANSACTION_TTL_MS = 5 * 60 * 1000;
const HANDOFF_TTL_MS = 2 * 60 * 1000;
const PROCESSING_LEASE_MS = 2 * 60 * 1000;
const CLEANUP_RETENTION_MS = 24 * 60 * 60 * 1000;
const REDIRECT_VALIDATION_ORIGIN = 'https://oauth-redirect.invalid';
const CLIENT_TRANSACTION_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const randomBase64Url = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256Hex = (value) => crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');

const constantTimeStringEqual = (left, right) => {
  const leftBuffer = Buffer.from(String(left || ''), 'utf8');
  const rightBuffer = Buffer.from(String(right || ''), 'utf8');
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

const isPkceChallenge = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const isPkceVerifier = (value) => typeof value === 'string' && /^[A-Za-z0-9._~-]{43,128}$/.test(value);
const isClientTransactionId = (value) => typeof value === 'string' && CLIENT_TRANSACTION_ID_PATTERN.test(value);

const pkceChallengeFromVerifier = (verifier) =>
  crypto.createHash('sha256').update(String(verifier), 'ascii').digest('base64url');

const normalizeInternalRedirectPath = (value) => {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return null;
  if (/[\\\u0000-\u001f\u007f#]/.test(value) || /%(?:2f|5c)/i.test(value)) return null;

  try {
    const parsed = new URL(value, REDIRECT_VALIDATION_ORIGIN);
    if (parsed.origin !== REDIRECT_VALIDATION_ORIGIN || parsed.username || parsed.password || parsed.hash) return null;
    const params = new URLSearchParams(parsed.search);
    for (const key of ['token', 'code', 'state', 'access_token', 'id_token']) {
      if (params.has(key)) return null;
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
};

const callbackFragmentUrl = (callbackUrl, values) => {
  const url = new URL(callbackUrl);
  const fragment = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'string' && value) fragment.set(key, value);
  }
  url.hash = fragment.toString();
  return url.toString();
};

module.exports = {
  CLEANUP_RETENTION_MS,
  HANDOFF_TTL_MS,
  PROCESSING_LEASE_MS,
  TRANSACTION_TTL_MS,
  CLIENT_TRANSACTION_ID_PATTERN,
  callbackFragmentUrl,
  constantTimeStringEqual,
  isPkceChallenge,
  isPkceVerifier,
  isClientTransactionId,
  normalizeInternalRedirectPath,
  pkceChallengeFromVerifier,
  randomBase64Url,
  sha256Hex,
};
