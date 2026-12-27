import express from 'express';
import { withTransaction } from '../db.js';
import { requireAuth, requireTripAccess } from '../middleware/auth.js';
import { deleteReceiptFile } from '../services/uploads.js';
import { asyncHandler, httpError, parsePositiveInt, sanitizeCsvCell } from '../utils/http.js';

function formatMember(row) {
  return {
    id: row.id,
    tripId: row.trip_id,
    userId: row.user_id,
    username: row.username || null,
    displayName: row.display_name,
    accessLevel: row.access_level,
    createdAt: row.created_at,
  };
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
      if (!/^[A-Z0-9]{2,8}$/.test(currency)) {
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
          `INSERT INTO trip_members (trip_id, user_id, display_name, access_level)
           VALUES (?, ?, ?, 'write')`
        ).run(tripId, req.user.id, req.user.displayName);

        for (const item of initialMembers) {
          const accessLevel = item?.accessLevel === 'write' ? 'write' : 'read';
          if (item?.userId) {
            const uid = Number(item.userId);
            if (!Number.isInteger(uid) || uid <= 0 || uid === req.user.id) continue;
            const userRow = db
              .prepare('SELECT id, display_name FROM users WHERE id = ? AND is_active = 1')
              .get(uid);
            if (!userRow) continue;
            const exists = db
              .prepare('SELECT id FROM trip_members WHERE trip_id = ? AND user_id = ?')
              .get(tripId, uid);
            if (exists) continue;
            db.prepare(
              `INSERT INTO trip_members (trip_id, user_id, display_name, access_level)
               VALUES (?, ?, ?, ?)`
            ).run(tripId, userRow.id, item.displayName?.trim() || userRow.display_name, accessLevel);
          } else if (item?.displayName && String(item.displayName).trim()) {
            db.prepare(
              `INSERT INTO trip_members (trip_id, user_id, display_name, access_level)
               VALUES (?, NULL, ?, 'read')`
            ).run(tripId, String(item.displayName).trim().slice(0, 64));
          }
        }

        return tripId;
      });

      const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(createdTripId);
      const members = db
        .prepare(
          `SELECT tm.*, u.username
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
          createdBy: trip.created_by,
          createdAt: trip.created_at,
          updatedAt: trip.updated_at,
          myAccessLevel: 'write',
          summary: getTripSummary(db, trip.id),
        },
        members,
      });
    })
  );

  router.get('/:tripId', requireTripAccess(db, 'read'), (req, res) => {
    const trip = req.trip;
    const members = db
      .prepare(
        `SELECT tm.*, u.username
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
        createdBy: trip.created_by,
        createdAt: trip.created_at,
        updatedAt: trip.updated_at,
        myAccessLevel: req.tripAccessLevel,
        myMemberId: req.tripMember?.id ?? null,
        summary: getTripSummary(db, trip.id),
      },
      members,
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

      if (!name || name.length > 80) {
        throw httpError(400, 'Trip name is required (max 80 characters)');
      }
      if (!/^[A-Z0-9]{2,8}$/.test(currency)) {
        throw httpError(400, 'Currency code must be 2–8 alphanumeric characters');
      }

      db.prepare(
        `UPDATE trips
         SET name = ?, description = ?, currency = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(name, description, currency, trip.id);

      const updated = db.prepare('SELECT * FROM trips WHERE id = ?').get(trip.id);
      res.json({
        trip: {
          id: updated.id,
          name: updated.name,
          description: updated.description,
          currency: updated.currency,
          createdBy: updated.created_by,
          createdAt: updated.created_at,
          updatedAt: updated.updated_at,
          myAccessLevel: req.tripAccessLevel,
          myMemberId: req.tripMember?.id ?? null,
          summary: getTripSummary(db, updated.id),
        },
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

      // Collect receipt files before deletion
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

      // Delete child rows in explicit FK-safe order to satisfy ON DELETE RESTRICT constraints
      withTransaction(db, () => {
        db.prepare(
          'DELETE FROM expense_splits WHERE expense_id IN (SELECT id FROM expenses WHERE trip_id = ?)'
        ).run(trip.id);
        db.prepare('DELETE FROM expenses WHERE trip_id = ?').run(trip.id);
        db.prepare('DELETE FROM pool_transactions WHERE trip_id = ?').run(trip.id);
        db.prepare('DELETE FROM settlements WHERE trip_id = ?').run(trip.id);
        db.prepare('DELETE FROM trip_members WHERE trip_id = ?').run(trip.id);
        db.prepare('DELETE FROM trips WHERE id = ?').run(trip.id);
      });

      for (const file of [...expenseFiles, ...poolFiles]) {
        deleteReceiptFile(file, config.uploadDir);
      }

      res.json({ ok: true });
    })
  );

  // Members routes
  router.get('/:tripId/members', requireTripAccess(db, 'read'), (req, res) => {
    const members = db
      .prepare(
        `SELECT tm.*, u.username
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
      let userId = null;
      let displayName = String(req.body?.displayName || '').trim();

      if (req.body?.userId !== undefined && req.body?.userId !== null && req.body?.userId !== '') {
        userId = parsePositiveInt(req.body.userId, 'userId');
        const userRow = db
          .prepare('SELECT id, display_name FROM users WHERE id = ? AND is_active = 1')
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
      }

      if (!displayName || displayName.length > 64) {
        throw httpError(400, 'Member display name is required (max 64 characters)');
      }

      const info = db
        .prepare(
          `INSERT INTO trip_members (trip_id, user_id, display_name, access_level)
           VALUES (?, ?, ?, ?)`
        )
        .run(tripId, userId, displayName, userId ? accessLevel : 'read');

      db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);

      const row = db
        .prepare(
          `SELECT tm.*, u.username
           FROM trip_members tm
           LEFT JOIN users u ON u.id = tm.user_id
           WHERE tm.id = ?`
        )
        .get(Number(info.lastInsertRowid));

      res.status(201).json({ member: formatMember(row) });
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

      let nextAccess = existing.access_level;
      if (req.body?.accessLevel !== undefined) {
        nextAccess = req.body.accessLevel === 'write' ? 'write' : 'read';
      }
      if (!nextUserId) {
        nextAccess = 'read';
      }

      db.prepare(
        `UPDATE trip_members
         SET display_name = ?, user_id = ?, access_level = ?
         WHERE id = ? AND trip_id = ?`
      ).run(nextName, nextUserId, nextAccess, memberId, tripId);

      const row = db
        .prepare(
          `SELECT tm.*, u.username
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
      ['Type', 'DateTime', 'Title/Note', 'Category', 'Paid By / From', 'To / Split Details', 'Currency', 'Amount', 'Has Receipt']
        .map(sanitizeCsvCell)
        .join(','),
    ];

    for (const e of expenses) {
      const payer = e.paid_from_pool ? 'Shared Pool' : memberById.get(e.paid_by_member_id) || 'Unknown';
      const splitList = (splitsByExpense.get(e.id) || [])
        .map((s) => `${memberById.get(s.member_id) || 'Member'}: ${(s.amount_cents / 100).toFixed(2)}`)
        .join('; ');
      lines.push(
        [
          'Expense',
          e.spent_at,
          e.notes ? `${e.title} (${e.notes})` : e.title,
          e.category,
          payer,
          splitList,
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
