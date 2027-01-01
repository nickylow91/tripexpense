import express from 'express';
import { requireAuth, requireTripAccess } from '../middleware/auth.js';
import { calculateMultiCurrencyTripBalances } from '../services/accounting.js';
import { asyncHandler, httpError, parsePositiveInt, parseTimestamp } from '../utils/http.js';

const CURRENCY_RE = /^[A-Z0-9]{2,8}$/;

function formatSettlement(row, memberMap, tripCurrency) {
  return {
    id: row.id,
    tripId: row.trip_id,
    fromMemberId: row.from_member_id,
    fromName: memberMap.get(row.from_member_id) || 'Unknown',
    toMemberId: row.to_member_id,
    toName: memberMap.get(row.to_member_id) || 'Unknown',
    currency: row.currency || tripCurrency,
    amountCents: row.amount_cents,
    settledAt: row.settled_at,
    note: row.note || '',
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function createBalancesRouter({ db }) {
  const router = express.Router({ mergeParams: true });

  router.use(requireAuth);

  router.get('/balances', requireTripAccess(db, 'read'), (req, res) => {
    const tripId = req.trip.id;
    const members = db
      .prepare('SELECT * FROM trip_members WHERE trip_id = ? ORDER BY id ASC')
      .all(tripId);
    const memberMap = new Map(members.map((m) => [m.id, m.display_name]));

    const expenses = db.prepare('SELECT * FROM expenses WHERE trip_id = ?').all(tripId);
    const splits = db
      .prepare(
        `SELECT es.* FROM expense_splits es
         JOIN expenses e ON e.id = es.expense_id
         WHERE e.trip_id = ?`
      )
      .all(tripId);
    const poolTransactions = db
      .prepare('SELECT * FROM pool_transactions WHERE trip_id = ?')
      .all(tripId);
    const settlements = db
      .prepare('SELECT * FROM settlements WHERE trip_id = ? ORDER BY settled_at DESC, id DESC')
      .all(tripId);

    const calc = calculateMultiCurrencyTripBalances({
      members,
      expenses,
      splits,
      poolTransactions,
      settlements,
      keyPayerMemberId: req.trip.key_payer_member_id ?? null,
      defaultCurrency: req.trip.currency,
    });

    res.json({
      currencies: calc.currencies,
      defaultCurrency: req.trip.currency,
      keyPayerMemberId: calc.keyPayerMemberId,
      byCurrency: calc.byCurrency,
      pool: calc.byCurrency[calc.currencies[0]]?.pool,
      members: calc.members,
      suggestedTransfers: calc.suggestedTransfers,
      settlements: settlements.map((s) => formatSettlement(s, memberMap, req.trip.currency)),
    });
  });

  router.post(
    '/settlements',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const fromMemberId = parsePositiveInt(req.body?.fromMemberId, 'fromMemberId');
      const toMemberId = parsePositiveInt(req.body?.toMemberId, 'toMemberId');
      if (fromMemberId === toMemberId) {
        throw httpError(400, 'From and To members must be different');
      }

      const fromMember = db
        .prepare('SELECT id, display_name FROM trip_members WHERE id = ? AND trip_id = ?')
        .get(fromMemberId, tripId);
      const toMember = db
        .prepare('SELECT id, display_name FROM trip_members WHERE id = ? AND trip_id = ?')
        .get(toMemberId, tripId);
      if (!fromMember || !toMember) {
        throw httpError(400, 'Both members must belong to this trip');
      }

      const currency = String(req.body?.currency || req.trip.currency)
        .trim()
        .toUpperCase()
        .slice(0, 8);
      if (!CURRENCY_RE.test(currency)) {
        throw httpError(400, 'Currency code must be 2–8 alphanumeric characters');
      }

      const amountCents = parsePositiveInt(req.body?.amountCents, 'amountCents');
      const settledAt = parseTimestamp(req.body?.settledAt);
      const note = String(req.body?.note || '').trim().slice(0, 500);

      const info = db
        .prepare(
          `INSERT INTO settlements (trip_id, from_member_id, to_member_id, currency, amount_cents, settled_at, note, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(tripId, fromMemberId, toMemberId, currency, amountCents, settledAt, note, req.user.id);

      db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);

      const row = db
        .prepare('SELECT * FROM settlements WHERE id = ?')
        .get(Number(info.lastInsertRowid));
      const memberMap = new Map([
        [fromMember.id, fromMember.display_name],
        [toMember.id, toMember.display_name],
      ]);

      res.status(201).json({ settlement: formatSettlement(row, memberMap, req.trip.currency) });
    })
  );

  router.delete(
    '/settlements/:settlementId',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const settlementId = parsePositiveInt(req.params.settlementId, 'settlementId');
      const existing = db
        .prepare('SELECT id FROM settlements WHERE id = ? AND trip_id = ?')
        .get(settlementId, tripId);
      if (!existing) {
        throw httpError(404, 'Settlement not found');
      }
      db.prepare('DELETE FROM settlements WHERE id = ? AND trip_id = ?').run(settlementId, tripId);
      db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);
      res.json({ ok: true });
    })
  );

  return router;
}
