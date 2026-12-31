import express from 'express';
import { withTransaction } from '../db.js';
import { requireAuth, requireTripAccess } from '../middleware/auth.js';
import {
  AccountingError,
  computeMultiCurrencySplits,
  convertToBaseCents,
  rescaleExactSplits,
} from '../services/accounting.js';
import {
  formatUser,
  generateUnusablePasswordHash,
  hashPassword,
} from '../services/auth.js';
import {
  buildInviteUrl,
  createUserInvitation,
  isValidEmail,
} from '../services/invites.js';
import { deleteReceiptFile } from '../services/uploads.js';
import { asyncHandler, httpError, parsePositiveInt, sanitizeCsvCell } from '../utils/http.js';

const CURRENCY_RE = /^[A-Z0-9]{2,8}$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]{2,32}$/;

function formatMember(row) {
  return {
    id: row.id,
    tripId: row.trip_id,
    userId: row.user_id,
    username: row.username || null,
    displayName: row.display_name,
    email: row.user_email || row.email || '',
    accessLevel: row.access_level,
    createdAt: row.created_at,
  };
}

function formatRate(row) {
  return {
    id: row.id,
    tripId: row.trip_id,
    currency: row.currency,
    rateToBase: Number(row.rate_to_base),
    note: row.note || '',
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

function getTripRates(db, tripId) {
  return db
    .prepare('SELECT * FROM trip_exchange_rates WHERE trip_id = ? ORDER BY currency ASC')
    .all(tripId)
    .map(formatRate);
}

function getTripSummary(db, tripId) {
  const expenseStats = db
    .prepare(
      `SELECT
         COALESCE(SUM(amount_cents), 0) AS total_expense_cents,
         COALESCE(SUM(CASE WHEN paid_from_pool = 1 THEN amount_cents ELSE 0 END), 0) AS pool_spent_cents,
         COUNT(*) AS expense_count
       FROM expenses WHERE trip_id = ?`
    )
    .get(tripId);

  const poolStats = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'deposit' THEN amount_cents ELSE 0 END), 0) AS deposited_cents,
         COALESCE(SUM(CASE WHEN type = 'refund' THEN amount_cents ELSE 0 END), 0) AS refunded_cents
       FROM pool_transactions WHERE trip_id = ?`
    )
    .get(tripId);

  const memberCount = db
    .prepare('SELECT COUNT(*) AS count FROM trip_members WHERE trip_id = ?')
    .get(tripId);

  const poolNetDeposited = Number(poolStats.deposited_cents) - Number(poolStats.refunded_cents);
  const poolSpent = Number(expenseStats.pool_spent_cents);

  return {
    memberCount: Number(memberCount.count),
    expenseCount: Number(expenseStats.expense_count),
    totalExpenseCents: Number(expenseStats.total_expense_cents),
    poolDepositedCents: Number(poolStats.deposited_cents),
    poolRefundedCents: Number(poolStats.refunded_cents),
    poolSpentCents: poolSpent,
    poolBalanceCents: poolNetDeposited - poolSpent,
  };
}

export function createTripsRouter({ db, config }) {
  const router = express.Router();

  router.use(requireAuth);

  router.get('/', (req, res) => {
    let rows;
    if (req.user.role === 'admin') {
      rows = db
        .prepare(
          `SELECT t.*, COALESCE(tm.access_level, 'write') AS my_access_level
           FROM trips t
           LEFT JOIN trip_members tm ON tm.trip_id = t.id AND tm.user_id = ?
           ORDER BY t.updated_at DESC, t.id DESC`
        )
        .all(req.user.id);
    } else {
      rows = db
        .prepare(
          `SELECT t.*, tm.access_level AS my_access_level
           FROM trips t
           JOIN trip_members tm ON tm.trip_id = t.id AND tm.user_id = ?
           ORDER BY t.updated_at DESC, t.id DESC`
        )
        .all(req.user.id);
    }

    const trips = rows.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      currency: t.currency,
      keyPayerMemberId: t.key_payer_member_id ?? null,
      createdBy: t.created_by,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
      myAccessLevel: req.user.role === 'admin' ? 'write' : t.my_access_level,
      summary: getTripSummary(db, t.id),
    }));

    res.json({ trips });
  });

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      if (req.user.role !== 'admin' && req.user.defaultAccess !== 'write') {
        throw httpError(403, 'Read-only users cannot create new trips');
      }

      const name = String(req.body?.name || '').trim();
      const description = String(req.body?.description || '').trim();
      const currency = String(req.body?.currency || 'MYR')
        .trim()
        .toUpperCase()
        .slice(0, 8);
      const initialMembers = Array.isArray(req.body?.members) ? req.body.members : [];

      if (!name || name.length > 80) {
        throw httpError(400, 'Trip name is required (max 80 characters)');
      }
      if (!CURRENCY_RE.test(currency)) {
        throw httpError(400, 'Currency code must be 2–8 alphanumeric characters (e.g., MYR, USD, JPY)');
      }

      const createdTripId = withTransaction(db, () => {
        const info = db
          .prepare(
            'INSERT INTO trips (name, description, currency, created_by) VALUES (?, ?, ?, ?)'
          )
          .run(name, description, currency, req.user.id);
        const tripId = Number(info.lastInsertRowid);

        // Add creator as write member
        db.prepare(
          `INSERT INTO trip_members (trip_id, user_id, display_name, email, access_level)
           VALUES (?, ?, ?, ?, 'write')`
        ).run(tripId, req.user.id, req.user.displayName, req.user.email || '');

        for (const item of initialMembers) {
          const accessLevel = item?.accessLevel === 'write' ? 'write' : 'read';
          if (item?.userId) {
            const uid = Number(item.userId);
            if (!Number.isInteger(uid) || uid <= 0 || uid === req.user.id) continue;
            const userRow = db
              .prepare('SELECT id, display_name, email FROM users WHERE id = ? AND is_active = 1')
              .get(uid);
            if (!userRow) continue;
            const exists = db
              .prepare('SELECT id FROM trip_members WHERE trip_id = ? AND user_id = ?')
              .get(tripId, uid);
            if (exists) continue;
            db.prepare(
              `INSERT INTO trip_members (trip_id, user_id, display_name, email, access_level)
               VALUES (?, ?, ?, ?, ?)`
            ).run(
              tripId,
              userRow.id,
              item.displayName?.trim() || userRow.display_name,
              userRow.email || '',
              accessLevel
            );
          } else if (item?.displayName && String(item.displayName).trim()) {
            const guestEmail = String(item.email || '').trim().slice(0, 254);
            db.prepare(
              `INSERT INTO trip_members (trip_id, user_id, display_name, email, access_level)
               VALUES (?, NULL, ?, ?, 'read')`
            ).run(tripId, String(item.displayName).trim().slice(0, 64), guestEmail);
          }
        }

        return tripId;
      });

      const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(createdTripId);
      const members = db
        .prepare(
          `SELECT tm.*, u.username, u.email AS user_email
           FROM trip_members tm
           LEFT JOIN users u ON u.id = tm.user_id
           WHERE tm.trip_id = ?
           ORDER BY tm.id ASC`
        )
        .all(createdTripId)
        .map(formatMember);

      res.status(201).json({
        trip: {
          id: trip.id,
          name: trip.name,
          description: trip.description,
          currency: trip.currency,
          keyPayerMemberId: trip.key_payer_member_id ?? null,
          createdBy: trip.created_by,
          createdAt: trip.created_at,
          updatedAt: trip.updated_at,
          myAccessLevel: 'write',
          summary: getTripSummary(db, trip.id),
        },
        members,
        exchangeRates: [],
      });
    })
  );

  router.get('/:tripId', requireTripAccess(db, 'read'), (req, res) => {
    const trip = req.trip;
    const members = db
      .prepare(
        `SELECT tm.*, u.username, u.email AS user_email
         FROM trip_members tm
         LEFT JOIN users u ON u.id = tm.user_id
         WHERE tm.trip_id = ?
         ORDER BY tm.id ASC`
      )
      .all(trip.id)
      .map(formatMember);

    res.json({
      trip: {
        id: trip.id,
        name: trip.name,
        description: trip.description,
        currency: trip.currency,
        keyPayerMemberId: trip.key_payer_member_id ?? null,
        createdBy: trip.created_by,
        createdAt: trip.created_at,
        updatedAt: trip.updated_at,
        myAccessLevel: req.tripAccessLevel,
        myMemberId: req.tripMember?.id ?? null,
        summary: getTripSummary(db, trip.id),
      },
      members,
      exchangeRates: getTripRates(db, trip.id),
    });
  });

  router.patch(
    '/:tripId',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const trip = req.trip;
      const name =
        req.body?.name !== undefined ? String(req.body.name).trim() : trip.name;
      const description =
        req.body?.description !== undefined
          ? String(req.body.description).trim()
          : trip.description;
      const currency =
        req.body?.currency !== undefined
          ? String(req.body.currency).trim().toUpperCase().slice(0, 8)
          : trip.currency;

      let keyPayerMemberId = trip.key_payer_member_id ?? null;
      if (req.body?.keyPayerMemberId !== undefined) {
        if (
          req.body.keyPayerMemberId === null ||
          req.body.keyPayerMemberId === ''
        ) {
          keyPayerMemberId = null;
        } else {
          const parsedId = parsePositiveInt(req.body.keyPayerMemberId, 'keyPayerMemberId');
          const member = db
            .prepare('SELECT id FROM trip_members WHERE id = ? AND trip_id = ?')
            .get(parsedId, trip.id);
          if (!member) {
            throw httpError(400, 'Selected key payer must be a member of this trip');
          }
          keyPayerMemberId = parsedId;
        }
      }

      if (!name || name.length > 80) {
        throw httpError(400, 'Trip name is required (max 80 characters)');
      }
      if (!CURRENCY_RE.test(currency)) {
        throw httpError(400, 'Currency code must be 2–8 alphanumeric characters');
      }

      withTransaction(db, () => {
        db.prepare(
          `UPDATE trips
           SET name = ?, description = ?, currency = ?, key_payer_member_id = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(name, description, currency, keyPayerMemberId, trip.id);
        if (currency !== trip.currency) {
          db.prepare('DELETE FROM trip_exchange_rates WHERE trip_id = ? AND currency = ?').run(
            trip.id,
            currency
          );
        }
      });

      const updated = db.prepare('SELECT * FROM trips WHERE id = ?').get(trip.id);
      res.json({
        trip: {
          id: updated.id,
          name: updated.name,
          description: updated.description,
          currency: updated.currency,
          keyPayerMemberId: updated.key_payer_member_id ?? null,
          createdBy: updated.created_by,
          createdAt: updated.created_at,
          updatedAt: updated.updated_at,
          myAccessLevel: req.tripAccessLevel,
          myMemberId: req.tripMember?.id ?? null,
          summary: getTripSummary(db, updated.id),
        },
        exchangeRates: getTripRates(db, updated.id),
      });
    })
  );

  router.delete(
    '/:tripId',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const trip = req.trip;
      if (req.user.role !== 'admin' && trip.created_by !== req.user.id) {
        throw httpError(403, 'Only an admin or the trip creator can delete this trip');
      }

      const expenseFiles = db
        .prepare(
          'SELECT receipt_filename FROM expenses WHERE trip_id = ? AND receipt_filename IS NOT NULL'
        )
        .all(trip.id)
        .map((r) => r.receipt_filename);
      const poolFiles = db
        .prepare(
          'SELECT receipt_filename FROM pool_transactions WHERE trip_id = ? AND receipt_filename IS NOT NULL'
        )
        .all(trip.id)
        .map((r) => r.receipt_filename);

      withTransaction(db, () => {
        db.prepare(
          'DELETE FROM expense_splits WHERE expense_id IN (SELECT id FROM expenses WHERE trip_id = ?)'
        ).run(trip.id);
        db.prepare('DELETE FROM expenses WHERE trip_id = ?').run(trip.id);
        db.prepare('DELETE FROM pool_transactions WHERE trip_id = ?').run(trip.id);
        db.prepare('DELETE FROM settlements WHERE trip_id = ?').run(trip.id);
        db.prepare('DELETE FROM trip_exchange_rates WHERE trip_id = ?').run(trip.id);
        db.prepare('UPDATE trips SET key_payer_member_id = NULL WHERE id = ?').run(trip.id);
        db.prepare('DELETE FROM trip_members WHERE trip_id = ?').run(trip.id);
        db.prepare('DELETE FROM trips WHERE id = ?').run(trip.id);
      });

      for (const file of [...expenseFiles, ...poolFiles]) {
        deleteReceiptFile(file, config.uploadDir);
      }

      res.json({ ok: true });
    })
  );

  // Fixed Exchange Rates routes
  router.get('/:tripId/rates', requireTripAccess(db, 'read'), (req, res) => {
    res.json({
      baseCurrency: req.trip.currency,
      rates: getTripRates(db, req.trip.id),
    });
  });

  router.put(
    '/:tripId/rates/:currency',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const trip = req.trip;
      const currency = String(req.params.currency || '')
        .trim()
        .toUpperCase()
        .slice(0, 8);
      if (!CURRENCY_RE.test(currency)) {
        throw httpError(400, 'Currency code must be 2–8 alphanumeric characters');
      }
      if (currency === trip.currency) {
        throw httpError(
          400,
          `${currency} is already the main currency of this trip (rate is always 1)`
        );
      }

      const rateToBase = Number(req.body?.rateToBase);
      if (!Number.isFinite(rateToBase) || rateToBase <= 0) {
        throw httpError(400, 'Exchange rate must be a positive number');
      }
      const note = String(req.body?.note || '').trim().slice(0, 200);
      const recalculateExisting = Boolean(req.body?.recalculateExisting);

      let recalculatedCount = 0;

      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO trip_exchange_rates (trip_id, currency, rate_to_base, note, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(trip_id, currency) DO UPDATE SET
             rate_to_base = excluded.rate_to_base,
             note = excluded.note,
             updated_by = excluded.updated_by,
             updated_at = datetime('now')`
        ).run(trip.id, currency, rateToBase, note, req.user.id);

        if (recalculateExisting) {
          const matching = db
            .prepare(
              'SELECT * FROM expenses WHERE trip_id = ? AND original_currency = ?'
            )
            .all(trip.id, currency);

          const updateExp = db.prepare(
            `UPDATE expenses
             SET amount_cents = ?, exchange_rate = ?, updated_at = datetime('now')
             WHERE id = ?`
          );
          const deleteSplits = db.prepare('DELETE FROM expense_splits WHERE expense_id = ?');
          const insertSplit = db.prepare(
            `INSERT INTO expense_splits (expense_id, member_id, amount_cents, original_amount_cents, share_weight)
             VALUES (?, ?, ?, ?, ?)`
          );

          for (const exp of matching) {
            const origCents = Number(exp.original_amount_cents ?? exp.amount_cents);
            let nextBaseCents;
            try {
              nextBaseCents = convertToBaseCents(origCents, rateToBase);
            } catch (err) {
              if (err instanceof AccountingError) throw httpError(err.status, err.message);
              throw err;
            }
            const existingSplits = db
              .prepare('SELECT * FROM expense_splits WHERE expense_id = ? ORDER BY member_id ASC')
              .all(exp.id);

            let newSplits;
            if (exp.split_type === 'equal') {
              newSplits = computeMultiCurrencySplits({
                amountCents: nextBaseCents,
                originalAmountCents: origCents,
                splitType: 'equal',
                splits: existingSplits.map((s) => ({ memberId: s.member_id })),
              });
            } else if (exp.split_type === 'shares') {
              newSplits = computeMultiCurrencySplits({
                amountCents: nextBaseCents,
                originalAmountCents: origCents,
                splitType: 'shares',
                splits: existingSplits.map((s) => ({
                  memberId: s.member_id,
                  shareWeight: s.share_weight,
                })),
              });
            } else {
              const allHaveOrig =
                existingSplits.length > 0 &&
                existingSplits.every(
                  (s) =>
                    s.original_amount_cents !== null &&
                    s.original_amount_cents !== undefined
                );
              const origSum = allHaveOrig
                ? existingSplits.reduce((sum, s) => sum + Number(s.original_amount_cents), 0)
                : -1;
              if (allHaveOrig && origSum === origCents) {
                newSplits = computeMultiCurrencySplits({
                  amountCents: nextBaseCents,
                  originalAmountCents: origCents,
                  splitType: 'exact',
                  splitCurrency: 'original',
                  splits: existingSplits.map((s) => ({
                    memberId: s.member_id,
                    originalAmountCents: Number(s.original_amount_cents),
                  })),
                });
              } else {
                const rescaledBase = rescaleExactSplits(existingSplits, nextBaseCents);
                const rescaledOrig = rescaleExactSplits(existingSplits, origCents);
                const origByMember = new Map(rescaledOrig.map((s) => [s.memberId, s.amountCents]));
                newSplits = rescaledBase.map((s) => ({
                  memberId: s.memberId,
                  amountCents: s.amountCents,
                  originalAmountCents: origByMember.get(s.memberId) ?? 0,
                  shareWeight: 1,
                }));
              }
            }

            updateExp.run(nextBaseCents, rateToBase, exp.id);
            deleteSplits.run(exp.id);
            for (const s of newSplits) {
              insertSplit.run(exp.id, s.memberId, s.amountCents, s.originalAmountCents, s.shareWeight);
            }
            recalculatedCount += 1;
          }
        }

        db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(trip.id);
      });

      const saved = db
        .prepare('SELECT * FROM trip_exchange_rates WHERE trip_id = ? AND currency = ?')
        .get(trip.id, currency);
      res.json({ rate: formatRate(saved), recalculatedCount });
    })
  );

  router.delete(
    '/:tripId/rates/:currency',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const currency = String(req.params.currency || '')
        .trim()
        .toUpperCase()
        .slice(0, 8);
      db.prepare('DELETE FROM trip_exchange_rates WHERE trip_id = ? AND currency = ?').run(
        req.trip.id,
        currency
      );
      res.json({ ok: true });
    })
  );

  // Members routes
  router.get('/:tripId/members', requireTripAccess(db, 'read'), (req, res) => {
    const members = db
      .prepare(
        `SELECT tm.*, u.username, u.email AS user_email
         FROM trip_members tm
         LEFT JOIN users u ON u.id = tm.user_id
         WHERE tm.trip_id = ?
         ORDER BY tm.id ASC`
      )
      .all(req.trip.id)
      .map(formatMember);
    res.json({ members });
  });

  router.post(
    '/:tripId/members',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const accessLevel = req.body?.accessLevel === 'write' ? 'write' : 'read';
      const createAccount = Boolean(req.body?.createAccount);

      // Admin shortcut: create a new user account, attach to this trip, and optionally generate an invite link
      if (createAccount) {
        if (req.user.role !== 'admin') {
          throw httpError(403, 'Only admins can create and invite new user accounts');
        }
        const username = String(req.body?.username || '').trim();
        const displayName = String(req.body?.displayName || '').trim();
        const email = String(req.body?.email || '').trim().slice(0, 254);
        const rawPassword = String(req.body?.password || '');
        const generateInvite = req.body?.generateInvite !== false || !rawPassword;
        const rawReplaceGuestId = req.body?.replaceGuestMemberId;
        const replaceGuestMemberId =
          rawReplaceGuestId !== undefined && rawReplaceGuestId !== null && String(rawReplaceGuestId).trim() !== ''
            ? parsePositiveInt(rawReplaceGuestId, 'replaceGuestMemberId')
            : null;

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
        if (rawPassword && rawPassword.length < 8) {
          throw httpError(400, 'Password must be at least 8 characters');
        }
        const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
        if (existingUser) {
          throw httpError(409, 'A user with that username already exists');
        }

        const passwordHash = rawPassword
          ? hashPassword(rawPassword)
          : generateUnusablePasswordHash();

        const { userRow, memberRow } = withTransaction(db, () => {
          if (replaceGuestMemberId) {
            const guestRow = db
              .prepare('SELECT * FROM trip_members WHERE id = ? AND trip_id = ?')
              .get(replaceGuestMemberId, tripId);
            if (!guestRow) {
              throw httpError(404, 'Guest member not found in this trip');
            }
            if (guestRow.user_id !== null) {
              throw httpError(409, 'Selected trip member is already linked to a user account');
            }
          }

          const uInfo = db
            .prepare(
              `INSERT INTO users (username, display_name, email, password_hash, role, default_access, is_active)
               VALUES (?, ?, ?, ?, 'user', ?, 1)`
            )
            .run(username, displayName, email, passwordHash, accessLevel);
          const uid = Number(uInfo.lastInsertRowid);

          let memberId;
          if (replaceGuestMemberId) {
            db.prepare(
              `UPDATE trip_members
               SET user_id = ?, display_name = ?, email = ?, access_level = ?
               WHERE id = ? AND trip_id = ?`
            ).run(uid, displayName, email, accessLevel, replaceGuestMemberId, tripId);
            memberId = replaceGuestMemberId;
          } else {
            const mInfo = db
              .prepare(
                `INSERT INTO trip_members (trip_id, user_id, display_name, email, access_level)
                 VALUES (?, ?, ?, ?, ?)`
              )
              .run(tripId, uid, displayName, email, accessLevel);
            memberId = Number(mInfo.lastInsertRowid);
          }

          db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);
          return {
            userRow: db.prepare('SELECT * FROM users WHERE id = ?').get(uid),
            memberRow: db
              .prepare(
                `SELECT tm.*, u.username, u.email AS user_email
                 FROM trip_members tm
                 LEFT JOIN users u ON u.id = tm.user_id
                 WHERE tm.id = ?`
              )
              .get(memberId),
          };
        });

        const formattedUser = formatUser(userRow);
        let inviteUrl = null;
        if (generateInvite) {
          const { token } = createUserInvitation(db, {
            userId: userRow.id,
            tripId,
            email,
            invitedBy: req.user.id,
          });
          inviteUrl = buildInviteUrl(req, token);
        }

        return res.status(201).json({
          member: formatMember(memberRow),
          user: formattedUser,
          replacedGuest: Boolean(replaceGuestMemberId),
          inviteUrl,
        });
      }

      let userId = null;
      let displayName = String(req.body?.displayName || '').trim();
      let email = String(req.body?.email || '').trim().slice(0, 254);
      if (email && !isValidEmail(email)) {
        throw httpError(400, 'Please enter a valid email address');
      }

      if (req.body?.userId !== undefined && req.body?.userId !== null && req.body?.userId !== '') {
        userId = parsePositiveInt(req.body.userId, 'userId');
        const userRow = db
          .prepare('SELECT id, display_name, email FROM users WHERE id = ? AND is_active = 1')
          .get(userId);
        if (!userRow) {
          throw httpError(404, 'Selected user account not found');
        }
        const existing = db
          .prepare('SELECT id FROM trip_members WHERE trip_id = ? AND user_id = ?')
          .get(tripId, userId);
        if (existing) {
          throw httpError(409, 'This user is already a member of the trip');
        }
        if (!displayName) {
          displayName = userRow.display_name;
        }
        if (!email) {
          email = userRow.email || '';
        }
      }

      if (!displayName || displayName.length > 64) {
        throw httpError(400, 'Member display name is required (max 64 characters)');
      }

      const info = db
        .prepare(
          `INSERT INTO trip_members (trip_id, user_id, display_name, email, access_level)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(tripId, userId, displayName, email, userId ? accessLevel : 'read');

      db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);

      const row = db
        .prepare(
          `SELECT tm.*, u.username, u.email AS user_email
           FROM trip_members tm
           LEFT JOIN users u ON u.id = tm.user_id
           WHERE tm.id = ?`
        )
        .get(Number(info.lastInsertRowid));

      return res.status(201).json({ member: formatMember(row) });
    })
  );

  router.patch(
    '/:tripId/members/:memberId',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const memberId = parsePositiveInt(req.params.memberId, 'memberId');
      const existing = db
        .prepare('SELECT * FROM trip_members WHERE id = ? AND trip_id = ?')
        .get(memberId, tripId);
      if (!existing) {
        throw httpError(404, 'Member not found');
      }

      let nextUserId = existing.user_id;
      if (req.body?.userId !== undefined) {
        if (req.body.userId === null || req.body.userId === '') {
          nextUserId = null;
        } else {
          const parsedUid = parsePositiveInt(req.body.userId, 'userId');
          const userRow = db
            .prepare('SELECT id FROM users WHERE id = ? AND is_active = 1')
            .get(parsedUid);
          if (!userRow) throw httpError(404, 'Selected user account not found');
          const duplicate = db
            .prepare('SELECT id FROM trip_members WHERE trip_id = ? AND user_id = ? AND id != ?')
            .get(tripId, parsedUid, memberId);
          if (duplicate) throw httpError(409, 'This user is already linked to another trip member');
          nextUserId = parsedUid;
        }
      }

      const nextName =
        req.body?.displayName !== undefined
          ? String(req.body.displayName).trim()
          : existing.display_name;
      if (!nextName || nextName.length > 64) {
        throw httpError(400, 'Member display name is required (max 64 characters)');
      }

      const nextEmail =
        req.body?.email !== undefined
          ? String(req.body.email).trim().slice(0, 254)
          : existing.email || '';
      if (nextEmail && !isValidEmail(nextEmail)) {
        throw httpError(400, 'Please enter a valid email address');
      }

      let nextAccess = existing.access_level;
      if (req.body?.accessLevel !== undefined) {
        nextAccess = req.body.accessLevel === 'write' ? 'write' : 'read';
      }
      if (!nextUserId) {
        nextAccess = 'read';
      }

      db.prepare(
        `UPDATE trip_members
         SET display_name = ?, email = ?, user_id = ?, access_level = ?
         WHERE id = ? AND trip_id = ?`
      ).run(nextName, nextEmail, nextUserId, nextAccess, memberId, tripId);

      const row = db
        .prepare(
          `SELECT tm.*, u.username, u.email AS user_email
           FROM trip_members tm
           LEFT JOIN users u ON u.id = tm.user_id
           WHERE tm.id = ?`
        )
        .get(memberId);

      res.json({ member: formatMember(row) });
    })
  );

  router.delete(
    '/:tripId/members/:memberId',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const memberId = parsePositiveInt(req.params.memberId, 'memberId');
      const existing = db
        .prepare('SELECT * FROM trip_members WHERE id = ? AND trip_id = ?')
        .get(memberId, tripId);
      if (!existing) {
        throw httpError(404, 'Member not found');
      }

      const expPaid = db
        .prepare('SELECT COUNT(*) AS c FROM expenses WHERE paid_by_member_id = ?')
        .get(memberId).c;
      const expSplit = db
        .prepare('SELECT COUNT(*) AS c FROM expense_splits WHERE member_id = ?')
        .get(memberId).c;
      const poolRef = db
        .prepare('SELECT COUNT(*) AS c FROM pool_transactions WHERE member_id = ?')
        .get(memberId).c;
      const settleRef = db
        .prepare(
          'SELECT COUNT(*) AS c FROM settlements WHERE from_member_id = ? OR to_member_id = ?'
        )
        .get(memberId, memberId).c;

      if (expPaid + expSplit + poolRef + settleRef > 0) {
        throw httpError(
          409,
          'Cannot remove a member who is already referenced by expenses, pool transactions, or settlements'
        );
      }

      db.prepare(
        'UPDATE trips SET key_payer_member_id = NULL WHERE id = ? AND key_payer_member_id = ?'
      ).run(tripId, memberId);
      db.prepare('DELETE FROM trip_members WHERE id = ? AND trip_id = ?').run(memberId, tripId);
      res.json({ ok: true });
    })
  );

  // CSV Export (read access allowed)
  router.get('/:tripId/export.csv', requireTripAccess(db, 'read'), (req, res) => {
    const trip = req.trip;
    const members = db
      .prepare('SELECT * FROM trip_members WHERE trip_id = ? ORDER BY id ASC')
      .all(trip.id);
    const memberById = new Map(members.map((m) => [m.id, m.display_name]));

    const expenses = db
      .prepare('SELECT * FROM expenses WHERE trip_id = ? ORDER BY spent_at ASC, id ASC')
      .all(trip.id);
    const splits = db
      .prepare(
        `SELECT es.* FROM expense_splits es
         JOIN expenses e ON e.id = es.expense_id
         WHERE e.trip_id = ?`
      )
      .all(trip.id);
    const splitsByExpense = new Map();
    for (const s of splits) {
      if (!splitsByExpense.has(s.expense_id)) splitsByExpense.set(s.expense_id, []);
      splitsByExpense.get(s.expense_id).push(s);
    }

    const poolTxs = db
      .prepare('SELECT * FROM pool_transactions WHERE trip_id = ? ORDER BY transacted_at ASC, id ASC')
      .all(trip.id);
    const settlements = db
      .prepare('SELECT * FROM settlements WHERE trip_id = ? ORDER BY settled_at ASC, id ASC')
      .all(trip.id);

    const lines = [
      [
        'Type',
        'DateTime',
        'Title/Note',
        'Category',
        'Paid By / From',
        'To / Split Details',
        'Original Currency',
        'Original Amount',
        'Exchange Rate',
        'Trip Currency',
        'Amount',
        'Has Receipt',
      ]
        .map(sanitizeCsvCell)
        .join(','),
    ];

    for (const e of expenses) {
      const payer = e.paid_from_pool ? 'Shared Pool' : memberById.get(e.paid_by_member_id) || 'Unknown';
      const splitList = (splitsByExpense.get(e.id) || [])
        .map((s) => `${memberById.get(s.member_id) || 'Member'}: ${(s.amount_cents / 100).toFixed(2)}`)
        .join('; ');
      const origCur = e.original_currency || trip.currency;
      const origAmt = e.original_amount_cents ?? e.amount_cents;
      lines.push(
        [
          'Expense',
          e.spent_at,
          e.notes ? `${e.title} (${e.notes})` : e.title,
          e.category,
          payer,
          splitList,
          origCur,
          (origAmt / 100).toFixed(2),
          Number(e.exchange_rate ?? 1),
          trip.currency,
          (e.amount_cents / 100).toFixed(2),
          e.receipt_filename ? 'Yes' : 'No',
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }

    for (const p of poolTxs) {
      const memberName = memberById.get(p.member_id) || 'Unknown';
      lines.push(
        [
          p.type === 'deposit' ? 'Pool Deposit' : 'Pool Refund',
          p.transacted_at,
          p.note || '',
          'pool',
          p.type === 'deposit' ? memberName : 'Shared Pool',
          p.type === 'deposit' ? 'Shared Pool' : memberName,
          trip.currency,
          (p.amount_cents / 100).toFixed(2),
          1,
          trip.currency,
          (p.amount_cents / 100).toFixed(2),
          p.receipt_filename ? 'Yes' : 'No',
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }

    for (const st of settlements) {
      lines.push(
        [
          'Settlement',
          st.settled_at,
          st.note || '',
          'settlement',
          memberById.get(st.from_member_id) || 'Unknown',
          memberById.get(st.to_member_id) || 'Unknown',
          trip.currency,
          (st.amount_cents / 100).toFixed(2),
          1,
          trip.currency,
          (st.amount_cents / 100).toFixed(2),
          'No',
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }

    const safeSlug = trip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trip';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-expenses.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}\r\n`);
  });

  return router;
}
