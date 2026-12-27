import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

function ensureColumn(db, table, column, sqlDef) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${sqlDef}`);
  }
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

    CREATE TABLE IF NOT EXISTS trip_exchange_rates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      currency TEXT NOT NULL,
      rate_to_base REAL NOT NULL CHECK(rate_to_base > 0),
      note TEXT NOT NULL DEFAULT '',
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(trip_id, currency)
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'other',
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
      share_weight REAL NOT NULL DEFAULT 1,
      UNIQUE(expense_id, member_id)
    );

    CREATE TABLE IF NOT EXISTS pool_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES trip_members(id) ON DELETE RESTRICT,
      type TEXT NOT NULL CHECK(type IN ('deposit', 'refund')),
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
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
      settled_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK(from_member_id != to_member_id)
    );

    CREATE TABLE IF NOT EXISTS smtp_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0, 1)),
      host TEXT NOT NULL DEFAULT '',
      port INTEGER NOT NULL DEFAULT 587,
      secure INTEGER NOT NULL DEFAULT 0 CHECK(secure IN (0, 1)),
      username TEXT NOT NULL DEFAULT '',
      password_enc TEXT NOT NULL DEFAULT '',
      from_name TEXT NOT NULL DEFAULT 'TripExpense',
      from_email TEXT NOT NULL DEFAULT '',
      app_base_url TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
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
    CREATE INDEX IF NOT EXISTS idx_trip_exchange_rates_trip_id ON trip_exchange_rates(trip_id);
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
  ensureColumn(db, 'expenses', 'original_currency', 'TEXT');
  ensureColumn(db, 'expenses', 'original_amount_cents', 'INTEGER');
  ensureColumn(db, 'expenses', 'exchange_rate', 'REAL NOT NULL DEFAULT 1.0');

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
