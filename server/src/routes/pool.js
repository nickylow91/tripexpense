import express from 'express';
import { requireAuth, requireTripAccess } from '../middleware/auth.js';
import { calculateMultiCurrencyTripBalances } from '../services/accounting.js';
import { deleteReceiptFile, validateAndSaveReceipt } from '../services/uploads.js';
import {
  asyncHandler,
  httpError,
  parseBoolean,
  parsePositiveInt,
  parseTimestamp,
} from '../utils/http.js';

const CURRENCY_RE = /^[A-Z0-9]{2,8}$/;

function formatPoolTx(row, memberMap, tripCurrency) {
  return {
    id: row.id,
    tripId: row.trip_id,
    memberId: row.member_id,
    memberName: memberMap.get(row.member_id) || 'Unknown',
    type: row.type,
    currency: row.currency || tripCurrency,
    amountCents: row.amount_cents,
    transactedAt: row.transacted_at,
    note: row.note || '',
    receiptUrl: row.receipt_filename ? `/api/receipts/${row.receipt_filename}` : null,
    receiptMime: row.receipt_mime || null,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function createPoolRouter({ db, config, uploader }) {
  const router = express.Router({ mergeParams: true });

  router.use(requireAuth);

  router.get('/', requireTripAccess(db, 'read'), (req, res) => {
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
      .prepare(
        'SELECT * FROM pool_transactions WHERE trip_id = ? ORDER BY transacted_at DESC, id DESC'
      )
      .all(tripId);
    const settlements = db.prepare('SELECT * FROM settlements WHERE trip_id = ?').all(tripId);

    const calc = calculateMultiCurrencyTripBalances({
      members,
      expenses,
      splits,
      poolTransactions,
      settlements,
      defaultCurrency: req.trip.currency,
    });

    const activePoolCurrencies = calc.currencies.filter((c) => calc.byCurrency[c]?.hasPoolActivity);
    const poolCurrencies = activePoolCurrencies.length > 0 ? activePoolCurrencies : [req.trip.currency];

    const byCurrency = {};
    for (const cur of poolCurrencies) {
      const curCalc = calc.byCurrency[cur] || {
        pool: {
          totalDepositedCents: 0,
          totalRefundedCents: 0,
          netDepositedCents: 0,
          totalSpentCents: 0,
          balanceCents: 0,
          totalExpenseCents: 0,
          directExpenseCents: 0,
        },
        members: members.map((m) => ({
          memberId: m.id,
          displayName: m.display_name,
          poolDepositedCents: 0,
          poolRefundedCents: 0,
          poolNetDepositedCents: 0,
        })),
      };
      byCurrency[cur] = {
        currency: cur,
        pool: curCalc.pool,
        memberSummaries: curCalc.members.map((m) => ({
          memberId: m.memberId,
          displayName: m.displayName,
          depositedCents: m.poolDepositedCents,
          refundedCents: m.poolRefundedCents,
          netDepositedCents: m.poolNetDepositedCents,
        })),
      };
    }

    const first = poolCurrencies[0];
    res.json({
      currencies: poolCurrencies,
      byCurrency,
      pool: byCurrency[first].pool,
      memberSummaries: byCurrency[first].memberSummaries,
      transactions: poolTransactions.map((tx) => formatPoolTx(tx, memberMap, req.trip.currency)),
    });
  });

  router.post(
    '/',
    requireTripAccess(db, 'write'),
    uploader.single('receipt'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const memberId = parsePositiveInt(req.body?.memberId, 'memberId');
      const member = db
        .prepare('SELECT id, display_name FROM trip_members WHERE id = ? AND trip_id = ?')
        .get(memberId, tripId);
      if (!member) {
        throw httpError(400, 'Member does not belong to this trip');
      }

      const type = String(req.body?.type || 'deposit').trim().toLowerCase();
      if (type !== 'deposit' && type !== 'refund') {
        throw httpError(400, 'Pool transaction type must be deposit or refund');
      }

      const currency = String(req.body?.currency || req.trip.currency)
        .trim()
        .toUpperCase()
        .slice(0, 8);
      if (!CURRENCY_RE.test(currency)) {
        throw httpError(400, 'Currency code must be 2–8 alphanumeric characters');
      }

      const amountCents = parsePositiveInt(req.body?.amountCents, 'amountCents');
      const transactedAt = parseTimestamp(req.body?.transactedAt);
      const note = String(req.body?.note || '').trim().slice(0, 500);
      const savedReceipt = req.file ? validateAndSaveReceipt(req.file, config.uploadDir) : null;

      let txId;
      try {
        const info = db
          .prepare(
            `INSERT INTO pool_transactions (
               trip_id, member_id, type, currency, amount_cents, transacted_at, note,
               receipt_filename, receipt_mime, created_by
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            tripId,
            memberId,
            type,
            currency,
            amountCents,
            transactedAt,
            note,
            savedReceipt?.filename ?? null,
            savedReceipt?.mime ?? null,
            req.user.id
          );
        txId = Number(info.lastInsertRowid);
        db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);
      } catch (err) {
        if (savedReceipt) deleteReceiptFile(savedReceipt.filename, config.uploadDir);
        throw err;
      }

      const row = db.prepare('SELECT * FROM pool_transactions WHERE id = ?').get(txId);
      res.status(201).json({
        transaction: formatPoolTx(row, new Map([[member.id, member.display_name]]), req.trip.currency),
      });
    })
  );

  router.put(
    '/:txId',
    requireTripAccess(db, 'write'),
    uploader.single('receipt'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const txId = parsePositiveInt(req.params.txId, 'txId');
      const existing = db
        .prepare('SELECT * FROM pool_transactions WHERE id = ? AND trip_id = ?')
        .get(txId, tripId);
      if (!existing) {
        throw httpError(404, 'Pool transaction not found');
      }

      const memberId = parsePositiveInt(req.body?.memberId ?? existing.member_id, 'memberId');
      const member = db
        .prepare('SELECT id, display_name FROM trip_members WHERE id = ? AND trip_id = ?')
        .get(memberId, tripId);
      if (!member) {
        throw httpError(400, 'Member does not belong to this trip');
      }

      const type = String(req.body?.type || existing.type).trim().toLowerCase();
      if (type !== 'deposit' && type !== 'refund') {
        throw httpError(400, 'Pool transaction type must be deposit or refund');
      }

      const currency = String(req.body?.currency || existing.currency || req.trip.currency)
        .trim()
        .toUpperCase()
        .slice(0, 8);
      if (!CURRENCY_RE.test(currency)) {
        throw httpError(400, 'Currency code must be 2–8 alphanumeric characters');
      }

      const amountCents = parsePositiveInt(req.body?.amountCents ?? existing.amount_cents, 'amountCents');
      const transactedAt = parseTimestamp(req.body?.transactedAt ?? existing.transacted_at);
      const note =
        req.body?.note !== undefined
          ? String(req.body.note).trim().slice(0, 500)
          : existing.note;

      const removeReceipt = parseBoolean(req.body?.removeReceipt);
      const newReceipt = req.file ? validateAndSaveReceipt(req.file, config.uploadDir) : null;

      let nextFilename = existing.receipt_filename;
      let nextMime = existing.receipt_mime;
      let fileToDelete = null;
      if (newReceipt) {
        fileToDelete = existing.receipt_filename;
        nextFilename = newReceipt.filename;
        nextMime = newReceipt.mime;
      } else if (removeReceipt) {
        fileToDelete = existing.receipt_filename;
        nextFilename = null;
        nextMime = null;
      }

      try {
        db.prepare(
          `UPDATE pool_transactions
           SET member_id = ?, type = ?, currency = ?, amount_cents = ?, transacted_at = ?, note = ?,
               receipt_filename = ?, receipt_mime = ?
           WHERE id = ? AND trip_id = ?`
        ).run(memberId, type, currency, amountCents, transactedAt, note, nextFilename, nextMime, txId, tripId);
        db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);
      } catch (err) {
        if (newReceipt) deleteReceiptFile(newReceipt.filename, config.uploadDir);
        throw err;
      }

      if (fileToDelete) {
        deleteReceiptFile(fileToDelete, config.uploadDir);
      }

      const row = db.prepare('SELECT * FROM pool_transactions WHERE id = ?').get(txId);
      res.json({
        transaction: formatPoolTx(row, new Map([[member.id, member.display_name]]), req.trip.currency),
      });
    })
  );

  router.delete(
    '/:txId',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const txId = parsePositiveInt(req.params.txId, 'txId');
      const existing = db
        .prepare('SELECT * FROM pool_transactions WHERE id = ? AND trip_id = ?')
        .get(txId, tripId);
      if (!existing) {
        throw httpError(404, 'Pool transaction not found');
      }

      db.prepare('DELETE FROM pool_transactions WHERE id = ? AND trip_id = ?').run(txId, tripId);
      db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);
      if (existing.receipt_filename) {
        deleteReceiptFile(existing.receipt_filename, config.uploadDir);
      }

      res.json({ ok: true });
    })
  );

  return router;
}
