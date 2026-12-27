import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { httpError } from '../utils/http.js';
import { decryptSecret, encryptSecret } from './crypto.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  return trimmed.length > 0 && trimmed.length <= 254 && EMAIL_RE.test(trimmed);
}

export function hashInviteToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function getSmtpSettingsRaw(db) {
  return (
    db.prepare('SELECT * FROM smtp_settings WHERE id = 1').get() || {
      id: 1,
      enabled: 0,
      host: '',
      port: 587,
      secure: 0,
      username: '',
      password_enc: '',
      from_name: 'TripExpense',
      from_email: '',
      app_base_url: '',
      updated_at: null,
    }
  );
}

export function getSmtpSettingsPublic(db) {
  const row = getSmtpSettingsRaw(db);
  return {
    enabled: Boolean(row.enabled),
    host: row.host || '',
    port: Number(row.port || 587),
    secure: Boolean(row.secure),
    username: row.username || '',
    hasPassword: Boolean(row.password_enc),
    fromName: row.from_name || 'TripExpense',
    fromEmail: row.from_email || '',
    appBaseUrl: row.app_base_url || '',
    updatedAt: row.updated_at || null,
  };
}

export function saveSmtpSettings(db, dataDir, body) {
  const existing = getSmtpSettingsRaw(db);
  const enabled = Boolean(body?.enabled);
  const host = String(body?.host ?? '').trim().slice(0, 255);
  const port = Number(body?.port ?? 587);
  const secure = Boolean(body?.secure);
  const username = String(body?.username ?? '').trim().slice(0, 255);
  const fromName = String(body?.fromName ?? 'TripExpense').trim().slice(0, 120) || 'TripExpense';
  const fromEmail = String(body?.fromEmail ?? '').trim().slice(0, 254);
  const appBaseUrl = String(body?.appBaseUrl ?? '').trim().replace(/\/+$/, '').slice(0, 500);
  const clearPassword = Boolean(body?.clearPassword);
  const rawPassword = typeof body?.password === 'string' ? body.password : '';

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw httpError(400, 'SMTP port must be an integer between 1 and 65535');
  }
  if (fromEmail && !isValidEmail(fromEmail)) {
    throw httpError(400, 'From email address is invalid');
  }
  if (appBaseUrl && !/^https?:\/\/.+/i.test(appBaseUrl)) {
    throw httpError(400, 'Web app base URL must start with http:// or https://');
  }
  if (enabled) {
    if (!host) {
      throw httpError(400, 'SMTP host is required when email is enabled');
    }
    if (!fromEmail) {
      throw httpError(400, 'From email is required when email is enabled');
    }
  }

  let passwordEnc = existing.password_enc || '';
  if (clearPassword) {
    passwordEnc = '';
  } else if (rawPassword !== '') {
    passwordEnc = encryptSecret(rawPassword, dataDir);
  }

  db.prepare(
    `INSERT INTO smtp_settings (id, enabled, host, port, secure, username, password_enc, from_name, from_email, app_base_url, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET
       enabled = excluded.enabled,
       host = excluded.host,
       port = excluded.port,
       secure = excluded.secure,
       username = excluded.username,
       password_enc = excluded.password_enc,
       from_name = excluded.from_name,
       from_email = excluded.from_email,
       app_base_url = excluded.app_base_url,
       updated_at = datetime('now')`
  ).run(enabled ? 1 : 0, host, port, secure ? 1 : 0, username, passwordEnc, fromName, fromEmail, appBaseUrl);

  return getSmtpSettingsPublic(db);
}

export function resolveAppBaseUrl(db, req) {
  const row = getSmtpSettingsRaw(db);
  if (row.app_base_url && row.app_base_url.trim()) {
    return row.app_base_url.trim().replace(/\/+$/, '');
  }
  const proto = req.protocol || 'http';
  const host = req.get('host') || 'localhost:4000';
  return `${proto}://${host}`;
}

export async function sendSmtpEmail({
  db,
  dataDir,
  transportFactory,
  to,
  subject,
  text,
  html,
}) {
  if (!isValidEmail(to)) {
    throw httpError(400, 'Recipient email address is invalid');
  }
  const settings = getSmtpSettingsRaw(db);
  if (!settings.enabled) {
    throw httpError(400, 'SMTP email is disabled. Configure and enable it under Admin → SMTP Email.');
  }
  if (!settings.host || !settings.from_email) {
    throw httpError(400, 'SMTP host and From email must be configured under Admin → SMTP Email.');
  }

  const password = decryptSecret(settings.password_enc, dataDir);
  const transportConfig = {
    host: settings.host,
    port: Number(settings.port || 587),
    secure: Boolean(settings.secure),
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  };
  if (settings.username) {
    transportConfig.auth = {
      user: settings.username,
      pass: password,
    };
  }

  const createTransport = transportFactory || ((cfg) => nodemailer.createTransport(cfg));
  const transporter = createTransport(transportConfig);

  const safeFromName = String(settings.from_name || 'TripExpense').replace(/["\r\n]/g, '');
  const from = `"${safeFromName}" <${settings.from_email}>`;

  try {
    const info = await transporter.sendMail({
      from,
      to: to.trim(),
      subject,
      text,
      html,
    });
    return { messageId: info?.messageId || null };
  } catch (err) {
    throw httpError(502, `Failed to send email via SMTP: ${err?.message || 'Unknown SMTP error'}`);
  }
}

export function createUserInvitation(db, { userId, tripId = null, email = '', invitedBy = null, ttlDays = 7 }) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashInviteToken(token);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    `INSERT INTO user_invitations (token_hash, user_id, trip_id, email, invited_by, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, userId, tripId, email || '', invitedBy, expiresAt);

  return { token, tokenHash, expiresAt };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendInvitationEmail({
  db,
  dataDir,
  transportFactory,
  req,
  user,
  tripName = null,
  accessLevel = null,
  inviterName = 'An admin',
  token,
}) {
  const baseUrl = resolveAppBaseUrl(db, req);
  const inviteUrl = `${baseUrl}/?invite=${encodeURIComponent(token)}`;
  const targetLine = tripName
    ? `to join the trip "${tripName}"${accessLevel ? ` (${accessLevel === 'write' ? 'Write' : 'Read Only'} access)` : ''}`
    : 'to join TripExpense';

  const subject = tripName
    ? `You're invited to "${tripName}" on TripExpense`
    : `You're invited to TripExpense`;

  const text = [
    `Hi ${user.displayName},`,
    '',
    `${inviterName} has invited you ${targetLine}.`,
    '',
    `Username: ${user.username}`,
    `Accept your invitation and set your password here (valid for 7 days):`,
    inviteUrl,
    '',
    'If you were not expecting this invitation, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#f7f5f0;color:#1a2226;">
      <div style="background:#ffffff;border:1px solid #e3ded4;border-radius:16px;padding:28px;">
        <div style="font-size:20px;font-weight:800;color:#0f4c5c;margin-bottom:14px;">TripExpense</div>
        <p style="margin:0 0 12px;font-size:15px;">Hi <strong>${escapeHtml(user.displayName)}</strong>,</p>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">
          ${escapeHtml(inviterName)} has invited you ${escapeHtml(targetLine)}.
        </p>
        <div style="background:#f7f5f0;border-radius:10px;padding:12px 14px;margin-bottom:20px;font-size:14px;">
          <strong>Username:</strong> ${escapeHtml(user.username)}
        </div>
        <p style="margin:0 0 20px;">
          <a href="${escapeHtml(inviteUrl)}" style="display:inline-block;background:#0f4c5c;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;">
            Set Password &amp; Join
          </a>
        </p>
        <p style="margin:0 0 6px;font-size:12px;color:#5a666c;">This invitation link expires in 7 days. Or copy this URL:</p>
        <p style="margin:0;font-size:12px;word-break:break-all;color:#0f4c5c;">${escapeHtml(inviteUrl)}</p>
      </div>
    </div>
  `.trim();

  const { messageId } = await sendSmtpEmail({
    db,
    dataDir,
    transportFactory,
    to: user.email,
    subject,
    text,
    html,
  });

  return { inviteUrl, messageId };
}
