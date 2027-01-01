import express from 'express';
import { withTransaction } from '../db.js';
import { requireAuth, requireTripAccess } from '../middleware/auth.js';
import { AccountingError, computeSplits } from '../services/accounting.js';
import { deleteReceiptFile, validateAndSaveReceipt } from '../services/uploads.js';
import {
  asyncHandler,
  httpError,
  parseBoolean,
  parseJsonField,
  parsePositiveInt,
  parseTimestamp,
} from '../utils/http.js';

const VALID_CATEGORIES = new Set([
  'food',
  'drinks',
  'transport',
  'flight',
  'accommodation',
  'activities',
  'tickets',
  'groceries',
  'shopping',
  'fuel',
  'health',
  'other',
]);

const CURRENCY_RE = /^[A-Z0-9]{2,8}$/;

function formatExpense(row, splits, memberMap, tripCurrency) {
  const currency = row.currency || row.original_currency || tripCurrency;
  return {
    id: row.id,
    tripId: row.trip_id,
    title: row.title,
    category: row.category,
    currency,
    amountCents: row.amount_cents,
    spentAt: row.spent_at,
    paidFromPool: Boolean(row.paid_from_pool),
    paidByMemberId: row.paid_by_member_id,
    paidByName: row.paid_from_pool ? 'Shared Pool' : memberMap.get(row.paid_by_member_id) || 'Unknown',
    splitType: row.split_type,
    notes: row.notes || '',
    receiptUrl: row.receipt_filename ? `/api/receipts/${row.receipt_filename}` : null,
    receiptMime: row.receipt_mime || null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    splits: splits.map((s) => ({
      memberId: s.member_id,
      displayName: memberMap.get(s.member_id) || 'Unknown',
      amountCents: s.amount_cents,
      shareWeight: s.share_weight,
    })),
  };
}

function normalizeExpensePayload(db, trip, body) {
  const tripId = trip.id;

  const title = String(body?.title || '').trim();
  if (!title || title.length > 120) {
    throw httpError(400, 'Expense title is required (max 120 characters)');
  }

  const rawCategory = String(body?.category || 'other').trim().toLowerCase();
  const category = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'other';

  const currency = String(body?.currency || body?.originalCurrency || trip.currency)
    .trim()
    .toUpperCase()
    .slice(0, 8);
  if (!CURRENCY_RE.test(currency)) {
    throw httpError(400, 'Currency code must be 2–8 alphanumeric characters');
  }

  const amountCents = parsePositiveInt(
    body?.amountCents !== undefined && body?.amountCents !== ''
      ? body.amountCents
      : body?.originalAmountCents,
    'amount'
  );

  const spentAt = parseTimestamp(body?.spentAt);
  const paidFromPool = parseBoolean(body?.paidFromPool);
  let paidByMemberId = null;

  const tripMembers = db
    .prepare('SELECT id, display_name FROM trip_members WHERE trip_id = ?')
    .all(tripId);
  const validMemberIds = new Set(tripMembers.map((m) => m.id));

  if (!paidFromPool) {
    paidByMemberId = parsePositiveInt(body?.paidByMemberId, 'paidByMemberId');
    if (!validMemberIds.has(paidByMemberId)) {
      throw httpError(400, 'Payer must be a member of this trip');
    }
  }

  const splitType = String(body?.splitType || 'equal').trim().toLowerCase();
  const rawSplits = parseJsonField(body?.splits, []);
  if (!Array.isArray(rawSplits) || rawSplits.length === 0) {
    throw httpError(400, 'At least one member must be included in the split');
  }

  const normalizedSplits = rawSplits.map((s) => {
    const mid = Number(s?.memberId);
    if (!validMemberIds.has(mid)) {
      throw httpError(400, 'Every split participant must be a member of this trip');
    }
    return {
      memberId: mid,
      amountCents: s?.amountCents ?? s?.originalAmountCents,
      shareWeight: s?.shareWeight,
    };
  });

  let computedSplits;
  try {
    computedSplits = computeSplits({
      amountCents,
      splitType,
      splits: normalizedSplits,
    });
  } catch (err) {
    if (err instanceof AccountingError) {
      throw httpError(err.status, err.message);
    }
    throw err;
  }

  const notes = String(body?.notes || '').trim().slice(0, 1000);
  return {
    title,
    category,
    currency,
    amountCents,
    spentAt,
    paidFromPool: paidFromPool ? 1 : 0,
    paidByMemberId,
    splitType,
    notes,
    computedSplits,
  };
}

export function createExpensesRouter({ db, config, uploader }) {
  const router = express.Router({ mergeParams: true });

  router.use(requireAuth);

  router.get('/', requireTripAccess(db, 'read'), (req, res) => {
    const tripId = req.trip.id;
    const search = String(req.query.search || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const paidBy = String(req.query.paidBy || '').trim();
    const currencyFilter = String(req.query.currency || '').trim().toUpperCase();

    const members = db
      .prepare('SELECT id, display_name FROM trip_members WHERE trip_id = ?')
      .all(tripId);
    const memberMap = new Map(members.map((m) => [m.id, m.display_name]));

    let expenses = db
      .prepare('SELECT * FROM expenses WHERE trip_id = ? ORDER BY spent_at DESC, id DESC')
      .all(tripId);

    if (category && category !== 'all') {
      expenses = expenses.filter((e) => e.category === category);
    }
    if (currencyFilter && currencyFilter !== 'ALL') {
      expenses = expenses.filter(
        (e) => (e.currency || e.original_currency || req.trip.currency) === currencyFilter
      );
    }
    if (paidBy === 'pool') {
      expenses = expenses.filter((e) => e.paid_from_pool === 1);
    } else if (paidBy && paidBy !== 'all') {
      const pid = Number(paidBy);
      if (Number.isInteger(pid)) {
        expenses = expenses.filter((e) => e.paid_from_pool === 0 && e.paid_by_member_id === pid);
      }
    }
    if (search) {
      expenses = expenses.filter((e) => {
        const cur = e.currency || e.original_currency || req.trip.currency;
        return (
          e.title.toLowerCase().includes(search) ||
          (e.notes || '').toLowerCase().includes(search) ||
          e.category.toLowerCase().includes(search) ||
          cur.toLowerCase().includes(search)
        );
      });
    }

    const allSplits = db
      .prepare(
        `SELECT es.* FROM expense_splits es
         JOIN expenses e ON e.id = es.expense_id
         WHERE e.trip_id = ?
         ORDER BY es.member_id ASC`
      )
      .all(tripId);
    const splitsByExpense = new Map();
    for (const s of allSplits) {
      if (!splitsByExpense.has(s.expense_id)) splitsByExpense.set(s.expense_id, []);
      splitsByExpense.get(s.expense_id).push(s);
    }

    res.json({
      expenses: expenses.map((e) =>
        formatExpense(e, splitsByExpense.get(e.id) || [], memberMap, req.trip.currency)
      ),
    });
  });

  router.post(
    '/',
    requireTripAccess(db, 'write'),
    uploader.single('receipt'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const payload = normalizeExpensePayload(db, req.trip, req.body);
      const savedReceipt = req.file ? validateAndSaveReceipt(req.file, config.uploadDir) : null;

      let expenseId;
      try {
        expenseId = withTransaction(db, () => {
          const info = db
            .prepare(
              `INSERT INTO expenses (
                 trip_id, title, category, currency, amount_cents,
                 original_currency, original_amount_cents, exchange_rate,
                 spent_at, paid_from_pool, paid_by_member_id, split_type, notes,
                 receipt_filename, receipt_mime, created_by
               ) VALUES (?, ?, ?, ?, ?, ?, ?, 1.0, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              tripId,
              payload.title,
              payload.category,
              payload.currency,
              payload.amountCents,
              payload.currency,
              payload.amountCents,
              payload.spentAt,
              payload.paidFromPool,
              payload.paidByMemberId,
              payload.splitType,
              payload.notes,
              savedReceipt?.filename ?? null,
              savedReceipt?.mime ?? null,
              req.user.id
            );
          const id = Number(info.lastInsertRowid);
          const insertSplit = db.prepare(
            `INSERT INTO expense_splits (expense_id, member_id, amount_cents, original_amount_cents, share_weight)
             VALUES (?, ?, ?, ?, ?)`
          );
          for (const s of payload.computedSplits) {
            insertSplit.run(id, s.memberId, s.amountCents, s.amountCents, s.shareWeight);
          }
          db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);
          return id;
        });
      } catch (err) {
        if (savedReceipt) deleteReceiptFile(savedReceipt.filename, config.uploadDir);
        throw err;
      }

      const members = db
        .prepare('SELECT id, display_name FROM trip_members WHERE trip_id = ?')
        .all(tripId);
      const memberMap = new Map(members.map((m) => [m.id, m.display_name]));
      const row = db.prepare('SELECT * FROM expenses WHERE id = ?').get(expenseId);
      const splits = db
        .prepare('SELECT * FROM expense_splits WHERE expense_id = ? ORDER BY member_id ASC')
        .all(expenseId);

      res.status(201).json({ expense: formatExpense(row, splits, memberMap, req.trip.currency) });
    })
  );

  router.put(
    '/:expenseId',
    requireTripAccess(db, 'write'),
    uploader.single('receipt'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const expenseId = parsePositiveInt(req.params.expenseId, 'expenseId');
      const existing = db
        .prepare('SELECT * FROM expenses WHERE id = ? AND trip_id = ?')
        .get(expenseId, tripId);
      if (!existing) {
        throw httpError(404, 'Expense not found');
      }

      const payload = normalizeExpensePayload(db, req.trip, req.body);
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
        withTransaction(db, () => {
          db.prepare(
            `UPDATE expenses
             SET title = ?, category = ?, currency = ?, amount_cents = ?,
                 original_currency = ?, original_amount_cents = ?, exchange_rate = 1.0,
                 spent_at = ?, paid_from_pool = ?, paid_by_member_id = ?, split_type = ?, notes = ?,
                 receipt_filename = ?, receipt_mime = ?, updated_at = datetime('now')
             WHERE id = ? AND trip_id = ?`
          ).run(
            payload.title,
            payload.category,
            payload.currency,
            payload.amountCents,
            payload.currency,
            payload.amountCents,
            payload.spentAt,
            payload.paidFromPool,
            payload.paidByMemberId,
            payload.splitType,
            payload.notes,
            nextFilename,
            nextMime,
            expenseId,
            tripId
          );
          db.prepare('DELETE FROM expense_splits WHERE expense_id = ?').run(expenseId);
          const insertSplit = db.prepare(
            `INSERT INTO expense_splits (expense_id, member_id, amount_cents, original_amount_cents, share_weight)
             VALUES (?, ?, ?, ?, ?)`
          );
          for (const s of payload.computedSplits) {
            insertSplit.run(expenseId, s.memberId, s.amountCents, s.amountCents, s.shareWeight);
          }
          db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);
        });
      } catch (err) {
        if (newReceipt) deleteReceiptFile(newReceipt.filename, config.uploadDir);
        throw err;
      }

      if (fileToDelete) {
        deleteReceiptFile(fileToDelete, config.uploadDir);
      }

      const members = db
        .prepare('SELECT id, display_name FROM trip_members WHERE trip_id = ?')
        .all(tripId);
      const memberMap = new Map(members.map((m) => [m.id, m.display_name]));
      const row = db.prepare('SELECT * FROM expenses WHERE id = ?').get(expenseId);
      const splits = db
        .prepare('SELECT * FROM expense_splits WHERE expense_id = ? ORDER BY member_id ASC')
        .all(expenseId);

      res.json({ expense: formatExpense(row, splits, memberMap, req.trip.currency) });
    })
  );

  router.delete(
    '/:expenseId',
    requireTripAccess(db, 'write'),
    asyncHandler(async (req, res) => {
      const tripId = req.trip.id;
      const expenseId = parsePositiveInt(req.params.expenseId, 'expenseId');
      const existing = db
        .prepare('SELECT * FROM expenses WHERE id = ? AND trip_id = ?')
        .get(expenseId, tripId);
      if (!existing) {
        throw httpError(404, 'Expense not found');
      }

      withTransaction(db, () => {
        db.prepare('DELETE FROM expense_splits WHERE expense_id = ?').run(expenseId);
        db.prepare('DELETE FROM expenses WHERE id = ? AND trip_id = ?').run(expenseId, tripId);
        db.prepare("UPDATE trips SET updated_at = datetime('now') WHERE id = ?").run(tripId);
      });

      if (existing.receipt_filename) {
        deleteReceiptFile(existing.receipt_filename, config.uploadDir);
      }

      res.json({ ok: true });
    })
  );

  return router;
}
