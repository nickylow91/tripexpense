import crypto from 'node:crypto';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  return trimmed.length > 0 && trimmed.length <= 254 && EMAIL_RE.test(trimmed);
}

export function hashInviteToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function resolveAppBaseUrl(req) {
  const configured = process.env.APP_BASE_URL;
  if (configured && configured.trim()) {
    return configured.trim().replace(/\/+$/, '');
  }
  const proto = req.protocol || 'http';
  const host = req.get('host') || 'localhost:4000';
  return `${proto}://${host}`;
}

export function buildInviteUrl(req, token) {
  return `${resolveAppBaseUrl(req)}/?invite=${encodeURIComponent(token)}`;
}

export function createUserInvitation(
  db,
  { userId, tripId = null, email = '', invitedBy = null, ttlDays = 7 }
) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashInviteToken(token);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO user_invitations (token_hash, user_id, trip_id, email, invited_by, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, userId, tripId, email || '', invitedBy, expiresAt);

  return { token, tokenHash, expiresAt };
}
