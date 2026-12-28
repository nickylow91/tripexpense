import express from 'express';
import { withTransaction } from '../db.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import {
  formatUser,
  generateUnusablePasswordHash,
  hashPassword,
  revokeAllUserSessions,
} from '../services/auth.js';
import {
  createUserInvitation,
  getSmtpSettingsPublic,
  isValidEmail,
  resolveAppBaseUrl,
  saveSmtpSettings,
  sendInvitationEmail,
  sendSmtpEmail,
} from '../services/mailer.js';
import { asyncHandler, httpError, parsePositiveInt } from '../utils/http.js';

const USERNAME_RE = /^[a-zA-Z0-9._-]{2,32}$/;

export function createAdminRouter({ db, config, transportFactory }) {
  const adminRouter = express.Router();

  adminRouter.use(requireAdmin);

  adminRouter.get('/users', (_req, res) => {
    const nowIso = new Date().toISOString();
    const rows = db
      .prepare(
        `SELECT u.*,
                EXISTS(
                  SELECT 1 FROM user_invitations i
                  WHERE i.user_id = u.id AND i.used_at IS NULL AND i.expires_at > ?
                ) AS has_pending_invite
         FROM users u
         ORDER BY u.role DESC, u.display_name COLLATE NOCASE ASC`
      )
      .all(nowIso);
    res.json({
      users: rows.map((r) => ({
        ...formatUser(r),
        hasPendingInvite: Boolean(r.has_pending_invite),
      })),
    });
  });

  adminRouter.get('/guest-members', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT tm.id AS member_id, tm.trip_id, tm.display_name, tm.email,
                t.name AS trip_name, t.currency
         FROM trip_members tm
         JOIN trips t ON t.id = tm.trip_id
         WHERE tm.user_id IS NULL
         ORDER BY t.updated_at DESC, t.id DESC, tm.display_name COLLATE NOCASE ASC`
      )
      .all();
    res.json({
      guests: rows.map((r) => ({
        memberId: r.member_id,
        tripId: r.trip_id,
        tripName: r.trip_name,
        currency: r.currency,
        displayName: r.display_name,
        email: r.email || '',
      })),
    });
  });

  adminRouter.post(
    '/users',
    asyncHandler(async (req, res) => {
      const username = String(req.body?.username || '').trim();
      const displayName = String(req.body?.displayName || '').trim();
      const email = String(req.body?.email || '').trim().slice(0, 254);
      const rawPassword = String(req.body?.password || '');
      const role = req.body?.role === 'admin' ? 'admin' : 'user';
      const defaultAccess = req.body?.defaultAccess === 'read' ? 'read' : 'write';
      const sendInvite = Boolean(req.body?.sendInvite);
      const generateInvite = Boolean(req.body?.generateInvite) || sendInvite;
      const finalDefaultAccess = role === 'admin' ? 'write' : defaultAccess;

      // Normalize optional guestAssignments / replaceGuestMemberId shorthand
      let rawAssignments = [];
      if (Array.isArray(req.body?.guestAssignments)) {
        rawAssignments = req.body.guestAssignments;
      } else if (
        req.body?.replaceGuestMemberId !== undefined &&
        req.body?.replaceGuestMemberId !== null &&
        String(req.body.replaceGuestMemberId).trim() !== ''
      ) {
        rawAssignments = [
          {
            memberId: req.body.replaceGuestMemberId,
            accessLevel: req.body?.replaceGuestAccessLevel || finalDefaultAccess,
          },
        ];
      }

      const normalizedAssignments = [];
      const seenMemberIds = new Set();
      for (const item of rawAssignments) {
        const memberId = parsePositiveInt(item?.memberId, 'guest member ID');
        if (seenMemberIds.has(memberId)) continue;
        seenMemberIds.add(memberId);
        const accessLevel =
          item?.accessLevel === 'write'
            ? 'write'
            : item?.accessLevel === 'read'
            ? 'read'
            : finalDefaultAccess;
        normalizedAssignments.push({ memberId, accessLevel });
      }

      if (!USERNAME_RE.test(username)) {
        throw httpError(
          400,
          'Username must be 2–32 characters using letters, numbers, dots, underscores, or hyphens'
        );
      }
      if (!displayName || displayName.length > 64) {
        throw httpError(400, 'Display name is required (max 64 characters)');
      }
      if (email && !isValidEmail(email)) {
        throw httpError(400, 'Please enter a valid email address');
      }
      if (sendInvite && !email) {
        throw httpError(400, 'An email address is required to send an invitation email');
      }
      if (!rawPassword && !generateInvite) {
        throw httpError(400, 'Password must be at least 8 characters (or enable email invitation)');
      }
      if (rawPassword && rawPassword.length < 8) {
        throw httpError(400, 'Password must be at least 8 characters');
      }

      const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (existing) {
        throw httpError(409, 'A user with that username already exists');
      }

      const passwordHash = rawPassword ? hashPassword(rawPassword) : generateUnusablePasswordHash();

      const { created, assignedTrips } = withTransaction(db, () => {
        const validatedGuests = [];
        const seenTripIds = new Set();
        for (const a of normalizedAssignments) {
          const guestRow = db
            .prepare(
              `SELECT tm.*, t.name AS trip_name
               FROM trip_members tm
               JOIN trips t ON t.id = tm.trip_id
               WHERE tm.id = ?`
            )
            .get(a.memberId);
          if (!guestRow) {
            throw httpError(404, 'Selected guest member not found');
          }
          if (guestRow.user_id !== null) {
            throw httpError(409, 'Selected trip member is already linked to a user account');
          }
          if (seenTripIds.has(guestRow.trip_id)) {
            throw httpError(400, 'Cannot assign more than one guest from the same trip to the same user');
          }
          seenTripIds.add(guestRow.trip_id);
          validatedGuests.push({
            memberId: guestRow.id,
            tripId: guestRow.trip_id,
            tripName: guestRow.trip_name,
            previousDisplayName: guestRow.display_name,
            accessLevel: role === 'admin' ? 'write' : a.accessLevel,
          });
        }

        const info = db
          .prepare(
            `INSERT INTO users (username, display_name, email, password_hash, role, default_access, is_active)
             VALUES (?, ?, ?, ?, ?, ?, 1)`
          )
          .run(username, displayName, email, passwordHash, role, finalDefaultAccess);
        const userId = Number(info.lastInsertRowid);

        const updateMember = db.prepare(
          `UPDATE trip_members
           SET user_id = ?, display_name = ?, email = ?, access_level = ?
           WHERE id = ?`
        );
        const bumpTrip = db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?");

        for (const g of validatedGuests) {
          updateMember.run(userId, displayName, email, g.accessLevel, g.memberId);
          bumpTrip.run(g.tripId);
        }

        return {
          created: db.prepare('SELECT * FROM users WHERE id = ?').get(userId),
          assignedTrips: validatedGuests,
        };
      });

      const user = formatUser(created);

      let inviteUrl = null;
      let inviteSent = false;
      let inviteError = null;

      if (generateInvite) {
        const singleTrip = assignedTrips.length === 1 ? assignedTrips[0] : null;
        const { token } = createUserInvitation(db, {
          userId: created.id,
          tripId: singleTrip ? singleTrip.tripId : null,
          email,
          invitedBy: req.user.id,
        });
        inviteUrl = `${resolveAppBaseUrl(db, req)}/?invite=${encodeURIComponent(token)}`;
        if (sendInvite && email) {
          try {
            const tripNameLabel =
              assignedTrips.length === 1
                ? assignedTrips[0].tripName
                : assignedTrips.length > 1
                ? assignedTrips.map((t) => t.tripName).join(', ')
                : null;
            const sent = await sendInvitationEmail({
              db,
              dataDir: config.dataDir,
              transportFactory,
              req,
              user,
              tripName: tripNameLabel,
              accessLevel: singleTrip ? singleTrip.accessLevel : null,
              inviterName: req.user.displayName,
              token,
            });
            inviteUrl = sent.inviteUrl;
            inviteSent = true;
          } catch (err) {
            inviteError = err.message;
          }
        }
      }

      res.status(201).json({
        user: { ...user, hasPendingInvite: Boolean(inviteUrl) },
        assignedTrips,
        inviteUrl,
        inviteSent,
        inviteError,
      });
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
      const nextEmail =
        req.body?.email !== undefined
          ? String(req.body.email).trim().slice(0, 254)
          : target.email || '';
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
      if (nextEmail && !isValidEmail(nextEmail)) {
        throw httpError(400, 'Please enter a valid email address');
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
           SET display_name = ?, email = ?, role = ?, default_access = ?, is_active = ?, password_hash = ?
           WHERE id = ?`
        ).run(nextDisplayName, nextEmail, nextRole, finalAccess, nextIsActive, passwordHash, userId);
        if (req.user.id !== userId) {
          revokeAllUserSessions(db, userId);
        }
      } else {
        db.prepare(
          `UPDATE users
           SET display_name = ?, email = ?, role = ?, default_access = ?, is_active = ?
           WHERE id = ?`
        ).run(nextDisplayName, nextEmail, nextRole, finalAccess, nextIsActive, userId);
      }

      if (nextIsActive === 0) {
        revokeAllUserSessions(db, userId);
      }

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      res.json({ user: formatUser(updated) });
    })
  );

  adminRouter.post(
    '/users/:id/invite',
    asyncHandler(async (req, res) => {
      const userId = parsePositiveInt(req.params.id, 'user ID');
      const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      if (!target || !target.is_active) {
        throw httpError(404, 'Active user not found');
      }

      const sendEmail = req.body?.sendEmail !== false;
      const rawEmail =
        req.body?.email !== undefined ? String(req.body.email).trim() : target.email || '';
      if (sendEmail && !isValidEmail(rawEmail)) {
        throw httpError(400, 'A valid email address is required to send an invitation email');
      }
      if (rawEmail && rawEmail !== target.email) {
        db.prepare('UPDATE users SET email = ? WHERE id = ?').run(rawEmail, userId);
      }

      let tripId = null;
      let tripName = null;
      let accessLevel = null;
      if (req.body?.tripId) {
        tripId = parsePositiveInt(req.body.tripId, 'tripId');
        const trip = db.prepare('SELECT id, name FROM trips WHERE id = ?').get(tripId);
        if (trip) {
          tripName = trip.name;
          const m = db
            .prepare('SELECT access_level FROM trip_members WHERE trip_id = ? AND user_id = ?')
            .get(tripId, userId);
          accessLevel = m?.access_level || null;
        } else {
          tripId = null;
        }
      }

      const { token, expiresAt } = createUserInvitation(db, {
        userId,
        tripId,
        email: rawEmail,
        invitedBy: req.user.id,
      });
      const inviteUrl = `${resolveAppBaseUrl(db, req)}/?invite=${encodeURIComponent(token)}`;

      if (!sendEmail) {
        return res.json({
          ok: true,
          inviteSent: false,
          inviteUrl,
          expiresAt,
        });
      }

      try {
        const sent = await sendInvitationEmail({
          db,
          dataDir: config.dataDir,
          transportFactory,
          req,
          user: { ...formatUser(target), email: rawEmail },
          tripName,
          accessLevel,
          inviterName: req.user.displayName,
          token,
        });
        return res.json({
          ok: true,
          inviteSent: true,
          inviteUrl: sent.inviteUrl,
          sentTo: rawEmail,
          expiresAt,
        });
      } catch (err) {
        return res.status(err.status || 502).json({
          error: err.message,
          inviteUrl,
          expiresAt,
        });
      }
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

  // SMTP Settings routes (Admin only)
  adminRouter.get('/smtp', (_req, res) => {
    res.json({ smtp: getSmtpSettingsPublic(db) });
  });

  adminRouter.put(
    '/smtp',
    asyncHandler(async (req, res) => {
      const smtp = saveSmtpSettings(db, config.dataDir, req.body);
      res.json({ smtp });
    })
  );

  adminRouter.post(
    '/smtp/test',
    asyncHandler(async (req, res) => {
      const to = String(req.body?.to || '').trim();
      const result = await sendSmtpEmail({
        db,
        dataDir: config.dataDir,
        transportFactory,
        to,
        subject: 'TripExpense SMTP Test Email',
        text: `Hi,\n\nThis is a test email from TripExpense confirming that your SMTP server settings are working correctly.\n\nSent by: ${req.user.displayName}`,
        html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#f7f5f0;color:#1a2226;"><div style="background:#ffffff;border:1px solid #e3ded4;border-radius:14px;padding:24px;"><div style="font-size:18px;font-weight:800;color:#0f4c5c;margin-bottom:10px;">TripExpense</div><p style="margin:0 0 10px;font-size:15px;">Your SMTP server settings are working correctly!</p><p style="margin:0;font-size:13px;color:#5a666c;">Triggered by ${req.user.displayName}</p></div></div>`,
      });
      res.json({ ok: true, messageId: result.messageId });
    })
  );

  const directoryRouter = express.Router();
  directoryRouter.get('/directory', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        'SELECT id, username, display_name, email, role, default_access FROM users WHERE is_active = 1 ORDER BY display_name COLLATE NOCASE ASC'
      )
      .all();
    res.json({
      users: rows.map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        email: r.email || '',
        role: r.role,
        defaultAccess: r.default_access,
      })),
    });
  });

  return { adminRouter, directoryRouter };
}
