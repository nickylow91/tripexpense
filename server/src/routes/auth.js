import express from 'express';
import { shouldUseSecureCookie } from '../config.js';
import { withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import {
  createSession,
  formatUser,
  hashPassword,
  revokeOtherUserSessions,
  revokeSession,
  verifyPassword,
} from '../services/auth.js';
import { asyncHandler, httpError } from '../utils/http.js';

const USERNAME_RE = /^[a-zA-Z0-9._-]{2,32}$/;

function setSessionCookie(res, req, config, token, expiresAt) {
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(req, config.cookieSecure),
    path: '/',
    expires: new Date(expiresAt),
  });
}

function clearSessionCookie(res, req, config) {
  res.clearCookie(config.cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(req, config.cookieSecure),
    path: '/',
  });
}

export function createAuthRouter({ db, config, loginRateLimiter }) {
  const router = express.Router();

  router.get('/status', (req, res) => {
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get();
    const needsSetup = Number(countRow.count) === 0;
    const user = req.user
      ? {
          id: req.user.id,
          username: req.user.username,
          displayName: req.user.displayName,
          role: req.user.role,
          defaultAccess: req.user.defaultAccess,
          isActive: req.user.isActive,
          createdAt: req.user.createdAt,
        }
      : null;
    res.json({ needsSetup, user });
  });

  router.post(
    '/setup',
    asyncHandler(async (req, res) => {
      const username = String(req.body?.username || 'admin').trim();
      const displayName = String(req.body?.displayName || 'Administrator').trim();
      const password = String(req.body?.password || '');

      if (!USERNAME_RE.test(username)) {
        throw httpError(
          400,
          'Username must be 2–32 characters using letters, numbers, dots, underscores, or hyphens'
        );
      }
      if (!displayName || displayName.length > 64) {
        throw httpError(400, 'Display name is required (max 64 characters)');
      }
      if (password.length < 8) {
        throw httpError(400, 'Admin password must be at least 8 characters');
      }

      const passwordHash = hashPassword(password);

      const userRow = withTransaction(db, () => {
        const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get();
        if (Number(countRow.count) > 0) {
          throw httpError(403, 'Initial setup has already been completed');
        }
        const info = db
          .prepare(
            `INSERT INTO users (username, display_name, password_hash, role, default_access, is_active)
             VALUES (?, ?, ?, 'admin', 'write', 1)`
          )
          .run(username, displayName, passwordHash);
        const userId = Number(info.lastInsertRowid);
        return db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      });

      const session = createSession(db, userRow.id, config.sessionTtlDays);
      setSessionCookie(res, req, config, session.token, session.expiresAt);
      res.status(201).json({ user: formatUser(userRow) });
    })
  );

  router.post(
    '/login',
    loginRateLimiter,
    asyncHandler(async (req, res) => {
      const username = String(req.body?.username || '').trim();
      const password = String(req.body?.password || '');
      if (!username || !password) {
        throw httpError(400, 'Username and password are required');
      }

      const userRow = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
      if (!userRow || !userRow.is_active || !verifyPassword(password, userRow.password_hash)) {
        throw httpError(401, 'Invalid username or password');
      }

      const session = createSession(db, userRow.id, config.sessionTtlDays);
      setSessionCookie(res, req, config, session.token, session.expiresAt);
      res.json({ user: formatUser(userRow) });
    })
  );

  router.post('/logout', (req, res) => {
    const rawToken = req.cookies?.[config.cookieName];
    if (rawToken) {
      revokeSession(db, rawToken);
    }
    clearSessionCookie(res, req, config);
    res.json({ ok: true });
  });

  router.post(
    '/change-password',
    requireAuth,
    asyncHandler(async (req, res) => {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      if (!currentPassword || !newPassword) {
        throw httpError(400, 'Current and new passwords are required');
      }
      if (newPassword.length < 8) {
        throw httpError(400, 'New password must be at least 8 characters');
      }

      const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (!userRow || !verifyPassword(currentPassword, userRow.password_hash)) {
        throw httpError(401, 'Current password is incorrect');
      }

      const newHash = hashPassword(newPassword);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user.id);
      revokeOtherUserSessions(db, req.user.id, req.user.tokenHash);
      res.json({ ok: true });
    })
  );

  return router;
}
