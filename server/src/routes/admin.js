import express from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { formatUser, hashPassword, revokeAllUserSessions } from '../services/auth.js';
import { asyncHandler, httpError, parsePositiveInt } from '../utils/http.js';

const USERNAME_RE = /^[a-zA-Z0-9._-]{2,32}$/;

export function createAdminRouter({ db }) {
  const adminRouter = express.Router();

  adminRouter.use(requireAdmin);

  adminRouter.get('/users', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM users ORDER BY role DESC, display_name COLLATE NOCASE ASC')
      .all();
    res.json({ users: rows.map(formatUser) });
  });

  adminRouter.post(
    '/users',
    asyncHandler(async (req, res) => {
      const username = String(req.body?.username || '').trim();
      const displayName = String(req.body?.displayName || '').trim();
      const password = String(req.body?.password || '');
      const role = req.body?.role === 'admin' ? 'admin' : 'user';
      const defaultAccess = req.body?.defaultAccess === 'read' ? 'read' : 'write';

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
        throw httpError(400, 'Password must be at least 8 characters');
      }

      const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (existing) {
        throw httpError(409, 'A user with that username already exists');
      }

      const passwordHash = hashPassword(password);
      const info = db
        .prepare(
          `INSERT INTO users (username, display_name, password_hash, role, default_access, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`
        )
        .run(username, displayName, passwordHash, role, role === 'admin' ? 'write' : defaultAccess);
      const created = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ user: formatUser(created) });
    })
  );

  adminRouter.patch(
    '/users/:id',
    asyncHandler(async (req, res) => {
      const userId = parsePositiveInt(req.params.id, 'user ID');
      const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      if (!target) {
        throw httpError(404, 'User not found');
      }

      const nextDisplayName =
        req.body?.displayName !== undefined
          ? String(req.body.displayName).trim()
          : target.display_name;
      const nextRole =
        req.body?.role !== undefined
          ? req.body.role === 'admin'
            ? 'admin'
            : 'user'
          : target.role;
      const nextDefaultAccess =
        req.body?.defaultAccess !== undefined
          ? req.body.defaultAccess === 'read'
            ? 'read'
            : 'write'
          : target.default_access;
      const nextIsActive =
        req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : target.is_active;
      const newPassword =
        req.body?.password !== undefined && String(req.body.password) !== ''
          ? String(req.body.password)
          : null;

      if (!nextDisplayName || nextDisplayName.length > 64) {
        throw httpError(400, 'Display name is required (max 64 characters)');
      }
      if (newPassword !== null && newPassword.length < 8) {
        throw httpError(400, 'Password must be at least 8 characters');
      }

      const removingAdminPower =
        target.role === 'admin' &&
        target.is_active === 1 &&
        (nextRole !== 'admin' || nextIsActive === 0);

      if (removingAdminPower) {
        const activeAdmins = db
          .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1")
          .get();
        if (Number(activeAdmins.count) <= 1) {
          throw httpError(400, 'Cannot deactivate or demote the last active admin');
        }
      }

      if (req.user.id === userId && nextIsActive === 0) {
        throw httpError(400, 'You cannot deactivate your own account');
      }

      const finalAccess = nextRole === 'admin' ? 'write' : nextDefaultAccess;
      if (newPassword !== null) {
        const passwordHash = hashPassword(newPassword);
        db.prepare(
          `UPDATE users
           SET display_name = ?, role = ?, default_access = ?, is_active = ?, password_hash = ?
           WHERE id = ?`
        ).run(nextDisplayName, nextRole, finalAccess, nextIsActive, passwordHash, userId);
        if (req.user.id !== userId) {
          revokeAllUserSessions(db, userId);
        }
      } else {
        db.prepare(
          `UPDATE users
           SET display_name = ?, role = ?, default_access = ?, is_active = ?
           WHERE id = ?`
        ).run(nextDisplayName, nextRole, finalAccess, nextIsActive, userId);
      }

      if (nextIsActive === 0) {
        revokeAllUserSessions(db, userId);
      }

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      res.json({ user: formatUser(updated) });
    })
  );

  adminRouter.delete(
    '/users/:id',
    asyncHandler(async (req, res) => {
      const userId = parsePositiveInt(req.params.id, 'user ID');
      if (userId === req.user.id) {
        throw httpError(400, 'You cannot delete your own account');
      }
      const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      if (!target) {
        throw httpError(404, 'User not found');
      }
      if (target.role === 'admin' && target.is_active === 1) {
        const activeAdmins = db
          .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1")
          .get();
        if (Number(activeAdmins.count) <= 1) {
          throw httpError(400, 'Cannot delete the last active admin');
        }
      }
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      res.json({ ok: true });
    })
  );

  const directoryRouter = express.Router();
  directoryRouter.get('/directory', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        'SELECT id, username, display_name, role, default_access FROM users WHERE is_active = 1 ORDER BY display_name COLLATE NOCASE ASC'
      )
      .all();
    res.json({
      users: rows.map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        role: r.role,
        defaultAccess: r.default_access,
      })),
    });
  });

  return { adminRouter, directoryRouter };
}
