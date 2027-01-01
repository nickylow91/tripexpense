import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { computeSplits, rescaleExactSplits } from './services/accounting.js';

function ensureColumn(db, table, column, sqlDef) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${sqlDef}`);
  }
}

function migrateSeparateCurrencies(db) {
  const pendingExpenses = db
    .prepare(
      `SELECT e.*, t.currency AS trip_currency
       FROM expenses e
       JOIN trips t ON t.id = e.trip_id
       WHERE e.currency IS NULL OR e.currency = ''`
    )
    .all();

  const pendingPoolCount = db
    .prepare("SELECT COUNT(*) AS c FROM pool_transactions WHERE currency IS NULL OR currency = ''")
    .get().c;
  const pendingSettleCount = db
    .prepare("SELECT COUNT(*) AS c FROM settlements WHERE currency IS NULL OR currency = ''")
    .get().c;

  if (pendingExpenses.length === 0 && pendingPoolCount === 0 && pendingSettleCount === 0) {
    return;
  }

  withTransaction(db, () => {
    const selectSplits = db.prepare(
      'SELECT * FROM expense_splits WHERE expense_id = ? ORDER BY member_id ASC'
    );
    const updateSplit = db.prepare(
      'UPDATE expense_splits SET amount_cents = ?, original_amount_cents = ? WHERE id = ?'
    );
    const backfillNullSplitOrig = db.prepare(
      'UPDATE expense_splits SET original_amount_cents = amount_cents WHERE expense_id = ? AND original_amount_cents IS NULL'
    );
    const updateExpense = db.prepare(
      `UPDATE expenses
       SET currency = ?, amount_cents = ?, original_currency = ?, original_amount_cents = ?, exchange_rate = 1.0
       WHERE id = ?`
    );

    for (const row of pendingExpenses) {
      const nativeCurrency =
        row.original_currency && String(row.original_currency).trim()
          ? String(row.original_currency).trim().toUpperCase().slice(0, 8)
          : row.trip_currency;
      const nativeAmountCents =
        row.original_amount_cents !== null &&
        row.original_amount_cents !== undefined &&
        Number(row.original_amount_cents) > 0
          ? Number(row.original_amount_cents)
          : Number(row.amount_cents);

      const existingSplits = selectSplits.all(row.id);

      if (nativeAmountCents !== Number(row.amount_cents) && existingSplits.length > 0) {
        const allHaveOrig = existingSplits.every(
          (s) => s.original_amount_cents !== null && s.original_amount_cents !== undefined
        );
        const origSum = allHaveOrig
          ? existingSplits.reduce((sum, s) => sum + Number(s.original_amount_cents), 0)
          : -1;

        let newByMember;
        if (allHaveOrig && origSum === nativeAmountCents) {
          newByMember = new Map(
            existingSplits.map((s) => [s.member_id, Number(s.original_amount_cents)])
          );
        } else if (row.split_type === 'equal') {
          const computed = computeSplits({
            amountCents: nativeAmountCents,
            splitType: 'equal',
            splits: existingSplits.map((s) => ({ memberId: s.member_id })),
          });
          newByMember = new Map(computed.map((s) => [s.memberId, s.amountCents]));
        } else if (row.split_type === 'shares') {
          const computed = computeSplits({
            amountCents: nativeAmountCents,
            splitType: 'shares',
            splits: existingSplits.map((s) => ({
              memberId: s.member_id,
              shareWeight: s.share_weight,
            })),
          });
          newByMember = new Map(computed.map((s) => [s.memberId, s.amountCents]));
        } else {
          const rescaled = rescaleExactSplits(existingSplits, nativeAmountCents);
          newByMember = new Map(rescaled.map((s) => [s.memberId, s.amountCents]));
        }

        for (const s of existingSplits) {
          const nextCents = newByMember.get(s.member_id) ?? 0;
          updateSplit.run(nextCents, nextCents, s.id);
        }
      } else {
        backfillNullSplitOrig.run(row.id);
      }

      updateExpense.run(
        nativeCurrency,
        nativeAmountCents,
        nativeCurrency,
        nativeAmountCents,
        row.id
      );
    }

    if (pendingPoolCount > 0) {
      db.exec(`
        UPDATE pool_transactions
        SET currency = (SELECT t.currency FROM trips t WHERE t.id = pool_transactions.trip_id)
        WHERE currency IS NULL OR currency = ''
      `);
    }

    if (pendingSettleCount > 0) {
      db.exec(`
        UPDATE settlements
        SET currency = (SELECT t.currency FROM trips t WHERE t.id = settlements.trip_id)
        WHERE currency IS NULL OR currency = ''
      `);
    }
  });
}

export function initDatabase({ dbPath, uploadDir }) {
  fs.mkdirSync(uploadDir, { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'user')) DEFAULT 'user',
      default_access TEXT NOT NULL CHECK(default_access IN ('read', 'write')) DEFAULT 'write',
      is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS trips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'MYR',
      key_payer_member_id INTEGER REFERENCES trip_members(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS trip_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      access_level TEXT NOT NULL CHECK(access_level IN ('read', 'write')) DEFAULT 'read',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_trip_members_trip_user
      ON trip_members(trip_id, user_id) WHERE user_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'other',
      currency TEXT,
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
      original_currency TEXT,
      original_amount_cents INTEGER,
      exchange_rate REAL NOT NULL DEFAULT 1.0,
      spent_at TEXT NOT NULL,
      paid_from_pool INTEGER NOT NULL DEFAULT 0 CHECK(paid_from_pool IN (0, 1)),
      paid_by_member_id INTEGER REFERENCES trip_members(id) ON DELETE RESTRICT,
      split_type TEXT NOT NULL CHECK(split_type IN ('equal', 'exact', 'shares')) DEFAULT 'equal',
      notes TEXT NOT NULL DEFAULT '',
      receipt_filename TEXT,
      receipt_mime TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK((paid_from_pool = 1 AND paid_by_member_id IS NULL) OR (paid_from_pool = 0 AND paid_by_member_id IS NOT NULL))
    );

    CREATE TABLE IF NOT EXISTS expense_splits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES trip_members(id) ON DELETE RESTRICT,
      amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0),
      original_amount_cents INTEGER,
      share_weight REAL NOT NULL DEFAULT 1,
      UNIQUE(expense_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS pool_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES trip_members(id) ON DELETE RESTRICT,
      type TEXT NOT NULL CHECK(type IN ('deposit', 'refund')),
      currency TEXT,
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
      transacted_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      receipt_filename TEXT,
      receipt_mime TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      from_member_id INTEGER NOT NULL REFERENCES trip_members(id) ON DELETE RESTRICT,
      to_member_id INTEGER NOT NULL REFERENCES trip_members(id) ON DELETE RESTRICT,
      currency TEXT,
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
      settled_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK(from_member_id != to_member_id)
    );

    CREATE TABLE IF NOT EXISTS user_invitations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
      email TEXT NOT NULL DEFAULT '',
      invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_trip_members_trip_id ON trip_members(trip_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_trip_id ON expenses(trip_id);
    CREATE INDEX IF NOT EXISTS idx_expense_splits_expense_id ON expense_splits(expense_id);
    CREATE INDEX IF NOT EXISTS idx_pool_transactions_trip_id ON pool_transactions(trip_id);
    CREATE INDEX IF NOT EXISTS idx_settlements_trip_id ON settlements(trip_id);
    CREATE INDEX IF NOT EXISTS idx_user_invitations_token_hash ON user_invitations(token_hash);
    CREATE INDEX IF NOT EXISTS idx_user_invitations_user_id ON user_invitations(user_id);
  `);

  // Safe idempotent migrations for pre-existing databases
  ensureColumn(db, 'users', 'email', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'trip_members', 'email', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'trips', 'key_payer_member_id', 'INTEGER REFERENCES trip_members(id) ON DELETE SET NULL');
  ensureColumn(db, 'expenses', 'original_currency', 'TEXT');
  ensureColumn(db, 'expenses', 'original_amount_cents', 'INTEGER');
  ensureColumn(db, 'expenses', 'exchange_rate', 'REAL NOT NULL DEFAULT 1.0');
  ensureColumn(db, 'expenses', 'currency', 'TEXT');
  ensureColumn(db, 'expense_splits', 'original_amount_cents', 'INTEGER');
  ensureColumn(db, 'pool_transactions', 'currency', 'TEXT');
  ensureColumn(db, 'settlements', 'currency', 'TEXT');

  migrateSeparateCurrencies(db);

  return db;
}

export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors if transaction already ended
    }
    throw err;
  }
}
