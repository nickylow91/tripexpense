import { useMemo, useState } from 'react';
import { apiFetch } from '../api.js';
import {
  CATEGORY_OPTIONS,
  CURRENCY_OPTIONS,
  centsToInput,
  formatDateHeading,
  formatDateTime,
  formatMoney,
  formatRate,
  formatTime,
  getCategoryLabel,
  getLocalDateKey,
  parseAmountToCents,
  parseNonNegativeToCents,
  toLocalDateTimeInput,
} from '../utils/format.js';
import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  CameraIcon,
  CategoryIcon,
  EditIcon,
  PlusIcon,
  ReceiptIcon,
  SearchIcon,
  TrashIcon,
} from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';
import { ReceiptPicker } from './ReceiptPicker.jsx';

export function ExpensesTab({
  trip,
  members,
  exchangeRates = [],
  expenses,
  poolTransactions = [],
  canWrite,
  onReload,
  onViewReceipt,
  notify,
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'expenses' | 'pool'
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [payerFilter, setPayerFilter] = useState('all');
  const [selectedExpense, setSelectedExpense] = useState(null);
  const [selectedPoolTx, setSelectedPoolTx] = useState(null);
  const [editingExpense, setEditingExpense] = useState(null);
  const [showAdd, setShowAdd] = useState(false);

  const unified = useMemo(() => {
    const q = search.trim().toLowerCase();
    const entries = [];

    if (typeFilter !== 'pool') {
      for (const e of expenses) {
        if (categoryFilter !== 'all' && e.category !== categoryFilter) continue;
        if (payerFilter === 'pool' && !e.paidFromPool) continue;
        if (
          payerFilter !== 'all' &&
          payerFilter !== 'pool' &&
          (e.paidFromPool || String(e.paidByMemberId) !== payerFilter)
        ) {
          continue;
        }
        if (q) {
          const hay = `${e.title} ${e.notes || ''} ${e.category} ${e.paidByName} ${e.originalCurrency || ''}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        entries.push({
          entryType: 'expense',
          key: `exp-${e.id}`,
          timestamp: e.spentAt,
          sortTs: new Date(e.spentAt).getTime() || 0,
          id: e.id,
          data: e,
        });
      }
    }

    if (typeFilter !== 'expenses' && categoryFilter === 'all') {
      for (const tx of poolTransactions) {
        if (payerFilter === 'pool' && tx.type !== 'refund') continue;
        if (payerFilter !== 'all' && payerFilter !== 'pool' && String(tx.memberId) !== payerFilter) {
          continue;
        }
        if (q) {
          const typeLabel = tx.type === 'deposit' ? 'pool deposit' : 'pool refund';
          const hay = `${typeLabel} ${tx.memberName} ${tx.note || ''}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        entries.push({
          entryType: 'pool',
          key: `pool-${tx.id}`,
          timestamp: tx.transactedAt,
          sortTs: new Date(tx.transactedAt).getTime() || 0,
          id: tx.id,
          data: tx,
        });
      }
    }

    entries.sort((a, b) => b.sortTs - a.sortTs || b.id - a.id);
    return entries;
  }, [expenses, poolTransactions, search, typeFilter, categoryFilter, payerFilter]);

  const grouped = useMemo(() => {
    const groups = new Map();
    for (const item of unified) {
      const key = getLocalDateKey(item.timestamp);
      if (!groups.has(key)) {
        groups.set(key, { key, label: formatDateHeading(item.timestamp), items: [] });
      }
      groups.get(key).items.push(item);
    }
    return Array.from(groups.values());
  }, [unified]);

  const summary = trip.summary || {};
  const hasAnyRecord = expenses.length > 0 || poolTransactions.length > 0;

  async function handleDelete(exp) {
    if (!window.confirm(`Delete expense "${exp.title}"?`)) return;
    try {
      await apiFetch(`/api/trips/${trip.id}/expenses/${exp.id}`, { method: 'DELETE' });
      setSelectedExpense(null);
      notify('Expense deleted');
      onReload();
    } catch (err) {
      notify(err.message, true);
    }
  }

  async function handleDeletePoolTx(tx) {
    if (!window.confirm(`Delete this ${tx.type} of ${formatMoney(tx.amountCents, trip.currency)}?`)) {
      return;
    }
    try {
      await apiFetch(`/api/trips/${trip.id}/pool/${tx.id}`, { method: 'DELETE' });
      setSelectedPoolTx(null);
      notify('Pool record deleted');
      onReload();
    } catch (err) {
      notify(err.message, true);
    }
  }

  return (
    <div>
      <div className="summary-hero">
        <div>
          <div className="summary-hero-label">Total Spending</div>
          <div className="summary-hero-val" id="hero-total-spending">
            {formatMoney(summary.totalExpenseCents || 0, trip.currency)}
          </div>
        </div>
        <div>
          <div className="summary-hero-label">Shared Pool Balance</div>
          <div className="summary-hero-val" id="hero-pool-balance">
            {formatMoney(summary.poolBalanceCents || 0, trip.currency)}
          </div>
        </div>
      </div>

      <div className="filter-pills" role="tablist" aria-label="Activity type filter">
        {[
          { id: 'all', label: `All (${expenses.length + poolTransactions.length})` },
          { id: 'expenses', label: `Expenses (${expenses.length})` },
          { id: 'pool', label: `Deposits (${poolTransactions.length})` },
        ].map((pill) => (
          <button
            key={pill.id}
            id={`filter-type-${pill.id}`}
            type="button"
            role="tab"
            aria-selected={typeFilter === pill.id}
            className={`filter-pill ${typeFilter === pill.id ? 'active' : ''}`}
            onClick={() => setTypeFilter(pill.id)}
          >
            {pill.label}
          </button>
        ))}
      </div>

      <div className="filter-bar">
        <div className="search-input-wrap">
          <SearchIcon size={17} />
          <input
            id="expense-search-input"
            type="search"
            className="input"
            placeholder="Search expenses, deposits, notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="filter-selects">
          <select
            id="expense-category-filter"
            className="select"
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            disabled={typeFilter === 'pool'}
          >
            <option value="all">All categories</option>
            {CATEGORY_OPTIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            id="expense-payer-filter"
            className="select"
            aria-label="Filter by member or payer"
            value={payerFilter}
            onChange={(e) => setPayerFilter(e.target.value)}
          >
            <option value="all">Anyone</option>
            <option value="pool">Shared Pool</option>
            {members.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.displayName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {grouped.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <ReceiptIcon size={24} />
          </div>
          <h3>{!hasAnyRecord ? 'No expenses or deposits yet' : 'No matching activity'}</h3>
          <p>
            {!hasAnyRecord
              ? canWrite
                ? 'Tap + to add your first trip expense and snap a receipt photo.'
                : 'Expenses and pool deposits added by editors will appear here.'
              : 'Try adjusting your search or filter selections.'}
          </p>
          {canWrite && !hasAnyRecord && (
            <button type="button" className="btn btn-primary" onClick={() => setShowAdd(true)}>
              <PlusIcon size={18} /> Add Expense
            </button>
          )}
        </div>
      ) : (
        grouped.map((g) => (
          <div key={g.key} className="date-group">
            <h3 className="date-group-label">{g.label}</h3>
            <div className="list-card">
              {g.items.map((item) => {
                if (item.entryType === 'pool') {
                  const tx = item.data;
                  const isDeposit = tx.type === 'deposit';
                  return (
                    <button
                      key={item.key}
                      id={`timeline-pool-row-${tx.id}`}
                      type="button"
                      className="list-row timeline-pool-row"
                      onClick={() => setSelectedPoolTx(tx)}
                    >
                      <div className={`cat-icon ${isDeposit ? 'deposit' : 'refund'}`}>
                        {isDeposit ? <ArrowDownLeftIcon /> : <ArrowUpRightIcon />}
                      </div>
                      <div className="row-main">
                        <div className="row-title row-title-wrap">
                          {isDeposit ? `${tx.memberName} deposited` : `Refunded to ${tx.memberName}`}
                        </div>
                        <div className="row-sub">
                          <span className={`badge ${isDeposit ? 'badge-pool' : 'badge-amber'}`}>
                            {isDeposit ? 'Pool Deposit' : 'Pool Refund'}
                          </span>
                          {tx.note && <span>{tx.note}</span>}
                          {tx.receiptUrl && (
                            <span className="badge badge-neutral" title="Proof attached">
                              <CameraIcon size={11} /> Proof
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="row-right">
                        <div className={`amount ${isDeposit ? 'amount-pos' : 'amount-neg'}`}>
                          {isDeposit ? '+' : '-'}
                          {formatMoney(tx.amountCents, trip.currency)}
                        </div>
                        <div className="row-time">{formatTime(tx.transactedAt)}</div>
                      </div>
                    </button>
                  );
                }

                const exp = item.data;
                const isForeign =
                  exp.originalCurrency && exp.originalCurrency !== trip.currency;
                return (
                  <button
                    key={item.key}
                    id={`expense-row-${exp.id}`}
                    type="button"
                    className="list-row"
                    onClick={() => setSelectedExpense(exp)}
                  >
                    <div className={`cat-icon cat-${exp.category || 'other'}`}>
                      <CategoryIcon category={exp.category} />
                    </div>
                    <div className="row-main">
                      <div className="row-title">{exp.title}</div>
                      <div className="row-sub">
                        <span>
                          Paid by{' '}
                          <strong style={{ color: exp.paidFromPool ? 'var(--pool)' : 'var(--ink)' }}>
                            {exp.paidByName}
                          </strong>
                        </span>
                        <span>
                          Split {exp.splits.length}{' '}
                          {exp.splits.length === 1 ? 'person' : 'people'}
                        </span>
                        {exp.receiptUrl && (
                          <span className="badge badge-neutral" title="Receipt attached">
                            <CameraIcon size={11} /> Receipt
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="row-right">
                      <div className="amount">{formatMoney(exp.amountCents, trip.currency)}</div>
                      {isForeign && (
                        <div className="orig-amount-sub">
                          {formatMoney(exp.originalAmountCents, exp.originalCurrency)}
                        </div>
                      )}
                      <div className="row-time">{formatTime(exp.spentAt)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))
      )}

      {canWrite && (
        <button
          id="fab-add-expense"
          type="button"
          className="fab"
          aria-label="Add expense"
          onClick={() => setShowAdd(true)}
        >
          <PlusIcon size={26} />
        </button>
      )}

      {selectedPoolTx && (
        <ModalSheet
          title={selectedPoolTx.type === 'deposit' ? 'Pool Deposit' : 'Pool Refund'}
          onClose={() => setSelectedPoolTx(null)}
          id="pool-detail-modal"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <div
              className={`cat-icon ${selectedPoolTx.type === 'deposit' ? 'deposit' : 'refund'}`}
              style={{ width: 36, height: 36 }}
            >
              {selectedPoolTx.type === 'deposit' ? <ArrowDownLeftIcon size={18} /> : <ArrowUpRightIcon size={18} />}
            </div>
            <span className={`badge ${selectedPoolTx.type === 'deposit' ? 'badge-pool' : 'badge-amber'}`}>
              {selectedPoolTx.type === 'deposit' ? 'Pool Deposit' : 'Pool Refund'}
            </span>
          </div>

          <div className="detail-grid">
            <div className="detail-box">
              <div className="mini-stat-label">Amount ({trip.currency})</div>
              <div
                className={`mini-stat-value amount ${
                  selectedPoolTx.type === 'deposit' ? 'amount-pos' : 'amount-neg'
                }`}
              >
                {selectedPoolTx.type === 'deposit' ? '+' : '-'}
                {formatMoney(selectedPoolTx.amountCents, trip.currency)}
              </div>
            </div>
            <div className="detail-box">
              <div className="mini-stat-label">Member</div>
              <div className="mini-stat-value">{selectedPoolTx.memberName}</div>
            </div>
            <div className="detail-box" style={{ gridColumn: '1 / -1' }}>
              <div className="mini-stat-label">Date &amp; Time</div>
              <div style={{ fontSize: '0.9rem', fontWeight: 600, marginTop: 3 }}>
                {formatDateTime(selectedPoolTx.transactedAt)}
              </div>
            </div>
          </div>

          {selectedPoolTx.note && (
            <div className="field" style={{ marginBottom: 14 }}>
              <span className="field-label">Note</span>
              <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--ink-muted)' }}>
                {selectedPoolTx.note}
              </p>
            </div>
          )}

          {selectedPoolTx.receiptUrl && (
            <div className="field">
              <span className="field-label">Transfer proof</span>
              <img
                src={selectedPoolTx.receiptUrl}
                alt={`Proof for ${selectedPoolTx.memberName}`}
                className="receipt-thumb"
                onClick={() =>
                  onViewReceipt({
                    src: selectedPoolTx.receiptUrl,
                    title:
                      selectedPoolTx.type === 'deposit'
                        ? `Deposit by ${selectedPoolTx.memberName}`
                        : `Refund to ${selectedPoolTx.memberName}`,
                  })
                }
              />
            </div>
          )}

          <div className="sheet-actions">
            {canWrite && (
              <button
                type="button"
                className="btn btn-danger-soft"
                onClick={() => handleDeletePoolTx(selectedPoolTx)}
              >
                <TrashIcon size={16} /> Delete
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSelectedPoolTx(null)}
            >
              Close
            </button>
          </div>
        </ModalSheet>
      )}

      {selectedExpense && (
        <ModalSheet
          title={selectedExpense.title}
          onClose={() => setSelectedExpense(null)}
          id="expense-detail-modal"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <div className={`cat-icon cat-${selectedExpense.category || 'other'}`} style={{ width: 36, height: 36 }}>
              <CategoryIcon category={selectedExpense.category} size={18} />
            </div>
            <span className="badge badge-neutral">{getCategoryLabel(selectedExpense.category)}</span>
            {selectedExpense.paidFromPool && (
              <span className="badge badge-pool">Paid from Shared Pool</span>
            )}
          </div>

          <div className="detail-grid">
            <div className="detail-box">
              <div className="mini-stat-label">Amount ({trip.currency})</div>
              <div className="mini-stat-value amount">
                {formatMoney(selectedExpense.amountCents, trip.currency)}
              </div>
              {selectedExpense.originalCurrency &&
                selectedExpense.originalCurrency !== trip.currency && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--primary)', marginTop: 3 }}>
                    {formatMoney(
                      selectedExpense.originalAmountCents,
                      selectedExpense.originalCurrency
                    )}{' '}
                    @ {formatRate(selectedExpense.exchangeRate)}
                  </div>
                )}
            </div>
            <div className="detail-box">
              <div className="mini-stat-label">Paid By</div>
              <div
                className="mini-stat-value"
                style={{ color: selectedExpense.paidFromPool ? 'var(--pool)' : 'var(--ink)' }}
              >
                {selectedExpense.paidByName}
              </div>
            </div>
            <div className="detail-box">
              <div className="mini-stat-label">Date &amp; Time</div>
              <div style={{ fontSize: '0.88rem', fontWeight: 600, marginTop: 3 }}>
                {formatDateTime(selectedExpense.spentAt)}
              </div>
            </div>
            <div className="detail-box">
              <div className="mini-stat-label">Split Mode</div>
              <div style={{ fontSize: '0.88rem', fontWeight: 600, marginTop: 3, textTransform: 'capitalize' }}>
                {selectedExpense.splitType}
              </div>
            </div>
          </div>

          {selectedExpense.notes && (
            <div className="field" style={{ marginBottom: 14 }}>
              <span className="field-label">Notes</span>
              <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--ink-muted)' }}>
                {selectedExpense.notes}
              </p>
            </div>
          )}

          <div className="field" style={{ marginBottom: 14 }}>
            <span className="field-label">
              {selectedExpense.originalCurrency &&
              selectedExpense.originalCurrency !== trip.currency
                ? 'Split breakdown'
                : `Split breakdown (${trip.currency})`}
            </span>
            <div className="list-card" style={{ boxShadow: 'none' }}>
              {selectedExpense.splits.map((s) => {
                const isForeignExp =
                  selectedExpense.originalCurrency &&
                  selectedExpense.originalCurrency !== trip.currency;
                return (
                  <div key={s.memberId} className="list-row" style={{ padding: '10px 13px' }}>
                    <div className="row-main">
                      <div className="row-title" style={{ fontSize: '0.92rem' }}>
                        {s.displayName}
                        {selectedExpense.splitType === 'shares' && (
                          <span style={{ color: 'var(--ink-faint)', fontWeight: 400 }}>
                            {' '}
                            ({s.shareWeight} {Number(s.shareWeight) === 1 ? 'share' : 'shares'})
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="row-right">
                      <div className="amount" style={{ fontSize: '0.92rem' }}>
                        {formatMoney(s.amountCents, trip.currency)}
                      </div>
                      {isForeignExp && (
                        <div className="orig-amount-sub">
                          {formatMoney(
                            s.originalAmountCents ?? s.amountCents,
                            selectedExpense.originalCurrency
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {selectedExpense.receiptUrl && (
            <div className="field">
              <span className="field-label">Receipt photo</span>
              <img
                src={selectedExpense.receiptUrl}
                alt={`Receipt for ${selectedExpense.title}`}
                className="receipt-thumb"
                onClick={() =>
                  onViewReceipt({
                    src: selectedExpense.receiptUrl,
                    title: selectedExpense.title,
                  })
                }
              />
            </div>
          )}

          {canWrite && (
            <div className="sheet-actions">
              <button
                type="button"
                className="btn btn-danger-soft"
                onClick={() => handleDelete(selectedExpense)}
              >
                <TrashIcon size={16} /> Delete
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const exp = selectedExpense;
                  setSelectedExpense(null);
                  setEditingExpense(exp);
                }}
              >
                <EditIcon size={16} /> Edit
              </button>
            </div>
          )}
        </ModalSheet>
      )}

      {(showAdd || editingExpense) && (
        <ExpenseFormModal
          trip={trip}
          members={members}
          exchangeRates={exchangeRates}
          expense={editingExpense}
          onClose={() => {
            setShowAdd(false);
            setEditingExpense(null);
          }}
          onSaved={() => {
            const wasEdit = Boolean(editingExpense);
            setShowAdd(false);
            setEditingExpense(null);
            notify(wasEdit ? 'Expense updated' : 'Expense added');
            onReload();
          }}
        />
      )}
    </div>
  );
}

function distributeEqual(totalCents, ids) {
  const out = {};
  if (totalCents <= 0 || ids.length === 0) return out;
  const sorted = [...ids].sort((a, b) => a - b);
  const base = Math.floor(totalCents / sorted.length);
  let rem = totalCents % sorted.length;
  for (const id of sorted) {
    out[id] = base + (rem > 0 ? 1 : 0);
    if (rem > 0) rem -= 1;
  }
  return out;
}

function distributeProportional(targetTotalCents, items) {
  const out = {};
  if (targetTotalCents <= 0 || items.length === 0) return out;
  const positives = items.filter((item) => item.weight > 0);
  if (positives.length === 0) {
    return distributeEqual(
      targetTotalCents,
      items.map((item) => item.id)
    );
  }
  const totalW = positives.reduce((s, item) => s + item.weight, 0);
  const pre = positives.map(({ id, weight }) => {
    const ex = (targetTotalCents * weight) / totalW;
    return { id, c: Math.floor(ex), f: ex - Math.floor(ex) };
  });
  let rem = targetTotalCents - pre.reduce((s, p) => s + p.c, 0);
  const order = [...pre].sort((a, b) => {
    if (Math.abs(b.f - a.f) > 1e-12) return b.f - a.f;
    return a.id - b.id;
  });
  for (let i = 0; i < order.length && rem > 0; i += 1) {
    order[i].c += 1;
    rem -= 1;
  }
  for (const item of items) out[item.id] = 0;
  for (const p of pre) out[p.id] = p.c;
  return out;
}

function ExpenseFormModal({ trip, members, exchangeRates = [], expense, onClose, onSaved }) {
  const isEdit = Boolean(expense);
  const rateMap = useMemo(() => {
    const m = new Map();
    for (const r of exchangeRates) m.set(r.currency, r.rateToBase);
    return m;
  }, [exchangeRates]);

  const currencyChoices = useMemo(() => {
    const fixed = exchangeRates.map((r) => r.currency);
    const others = CURRENCY_OPTIONS.filter((c) => c !== trip.currency && !rateMap.has(c));
    return { base: trip.currency, fixed, others };
  }, [trip.currency, exchangeRates, rateMap]);

  const [title, setTitle] = useState(expense?.title || '');
  const [category, setCategory] = useState(expense?.category || 'food');
  const [originalCurrency, setOriginalCurrency] = useState(
    expense?.originalCurrency || trip.currency
  );
  const [splitCurrency, setSplitCurrency] = useState('original');
  const [amountStr, setAmountStr] = useState(
    expense ? centsToInput(expense.originalAmountCents ?? expense.amountCents) : ''
  );
  const [exchangeRateStr, setExchangeRateStr] = useState(() => {
    if (expense && expense.originalCurrency && expense.originalCurrency !== trip.currency) {
      return formatRate(expense.exchangeRate);
    }
    return '';
  });
  const [saveAsTripRate, setSaveAsTripRate] = useState(false);
  const [spentAtLocal, setSpentAtLocal] = useState(toLocalDateTimeInput(expense?.spentAt));
  const [paidBy, setPaidBy] = useState(() => {
    if (expense) return expense.paidFromPool ? 'pool' : String(expense.paidByMemberId);
    if (
      trip.keyPayerMemberId &&
      members.some((m) => m.id === Number(trip.keyPayerMemberId))
    ) {
      return String(trip.keyPayerMemberId);
    }
    if ((trip.summary?.poolBalanceCents || 0) > 0) return 'pool';
    return String(trip.myMemberId || members[0]?.id || 'pool');
  });
  const [splitType, setSplitType] = useState(expense?.splitType || 'equal');
  const [notes, setNotes] = useState(expense?.notes || '');

  const [selectedIds, setSelectedIds] = useState(() => {
    if (expense) return expense.splits.map((s) => s.memberId);
    return members.map((m) => m.id);
  });
  const [exactInputs, setExactInputs] = useState(() => {
    const map = {};
    if (expense && expense.splitType === 'exact') {
      for (const s of expense.splits) {
        map[s.memberId] = centsToInput(s.originalAmountCents ?? s.amountCents);
      }
    }
    return map;
  });
  const [shareInputs, setShareInputs] = useState(() => {
    const map = {};
    for (const m of members) map[m.id] = '1';
    if (expense && expense.splitType === 'shares') {
      for (const s of expense.splits) map[s.memberId] = String(s.shareWeight);
    }
    return map;
  });

  const [receiptFile, setReceiptFile] = useState(null);
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const isForeign = originalCurrency !== trip.currency;
  const savedFixedRate = rateMap.get(originalCurrency);
  const parsedRate = isForeign ? Number(exchangeRateStr) : 1;
  const effectiveRate =
    isForeign && Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 0;

  const originalAmountCents = parseAmountToCents(amountStr) || 0;
  const amountCents = isForeign
    ? effectiveRate > 0 && originalAmountCents > 0
      ? Math.round(originalAmountCents * effectiveRate)
      : 0
    : originalAmountCents;

  const useOriginalExact = isForeign && splitCurrency === 'original';
  const activeSplitCurrency = useOriginalExact ? originalCurrency : trip.currency;
  const activeSplitTotalCents = useOriginalExact ? originalAmountCents : amountCents;

  function handleCurrencyChange(nextCur) {
    setOriginalCurrency(nextCur);
    if (nextCur === trip.currency) {
      setExchangeRateStr('');
      setSaveAsTripRate(false);
      setSplitCurrency('original');
    } else {
      setSplitCurrency('original');
      const fixed = rateMap.get(nextCur);
      if (fixed) {
        setExchangeRateStr(formatRate(fixed));
        setSaveAsTripRate(false);
      } else {
        setExchangeRateStr('');
        setSaveAsTripRate(true);
      }
    }
  }

  function handleSplitCurrencyChange(nextMode) {
    if (nextMode === splitCurrency) return;
    if (splitType === 'exact' && effectiveRate > 0) {
      const hasFilled = selectedIds.some(
        (id) => String(exactInputs[id] ?? '').trim() !== ''
      );
      if (hasFilled) {
        const fromTotal = splitCurrency === 'original' ? originalAmountCents : amountCents;
        const toTotal = nextMode === 'original' ? originalAmountCents : amountCents;
        const parsedEntries = selectedIds.map((id) => ({
          id,
          cents: parseNonNegativeToCents(exactInputs[id]) ?? 0,
        }));
        const currentSum = parsedEntries.reduce((s, item) => s + item.cents, 0);
        const nextInputs = { ...exactInputs };
        if (fromTotal > 0 && currentSum === fromTotal && toTotal > 0) {
          const converted = distributeProportional(
            toTotal,
            parsedEntries.map((item) => ({ id: item.id, weight: item.cents }))
          );
          for (const item of parsedEntries) {
            nextInputs[item.id] = centsToInput(converted[item.id] ?? 0);
          }
        } else {
          for (const item of parsedEntries) {
            if (String(exactInputs[item.id] ?? '').trim() === '') continue;
            const convertedCents =
              nextMode === 'base'
                ? Math.round(item.cents * effectiveRate)
                : Math.round(item.cents / effectiveRate);
            nextInputs[item.id] = centsToInput(convertedCents);
          }
        }
        setExactInputs(nextInputs);
      }
    }
    setSplitCurrency(nextMode);
  }

  const { originalPreviewByMember, basePreviewByMember } = useMemo(() => {
    if (selectedIds.length === 0) {
      return { originalPreviewByMember: {}, basePreviewByMember: {} };
    }
    if (splitType === 'equal') {
      return {
        originalPreviewByMember: distributeEqual(originalAmountCents, selectedIds),
        basePreviewByMember: distributeEqual(amountCents, selectedIds),
      };
    }
    if (splitType === 'shares') {
      const shareItems = selectedIds.map((id) => ({
        id,
        weight: Math.max(0, Number(shareInputs[id]) || 0),
      }));
      const totalW = shareItems.reduce((s, item) => s + item.weight, 0);
      if (totalW <= 0) {
        return { originalPreviewByMember: {}, basePreviewByMember: {} };
      }
      return {
        originalPreviewByMember: distributeProportional(originalAmountCents, shareItems),
        basePreviewByMember: distributeProportional(amountCents, shareItems),
      };
    }

    // Exact mode
    const parsedEntries = selectedIds.map((id) => ({
      id,
      cents: parseNonNegativeToCents(exactInputs[id]) ?? 0,
    }));
    const enteredMap = {};
    let enteredSum = 0;
    for (const item of parsedEntries) {
      enteredMap[item.id] = item.cents;
      enteredSum += item.cents;
    }

    if (!isForeign) {
      return { originalPreviewByMember: enteredMap, basePreviewByMember: enteredMap };
    }

    if (splitCurrency === 'original') {
      let baseMap = {};
      if (originalAmountCents > 0 && enteredSum === originalAmountCents && amountCents > 0) {
        baseMap = distributeProportional(
          amountCents,
          parsedEntries.map((item) => ({ id: item.id, weight: item.cents }))
        );
      } else if (effectiveRate > 0) {
        for (const item of parsedEntries) {
          baseMap[item.id] = Math.round(item.cents * effectiveRate);
        }
      }
      return { originalPreviewByMember: enteredMap, basePreviewByMember: baseMap };
    }

    let origMap = {};
    if (amountCents > 0 && enteredSum === amountCents && originalAmountCents > 0) {
      origMap = distributeProportional(
        originalAmountCents,
        parsedEntries.map((item) => ({ id: item.id, weight: item.cents }))
      );
    } else if (effectiveRate > 0) {
      for (const item of parsedEntries) {
        origMap[item.id] = Math.round(item.cents / effectiveRate);
      }
    }
    return { originalPreviewByMember: origMap, basePreviewByMember: enteredMap };
  }, [
    originalAmountCents,
    amountCents,
    selectedIds,
    splitType,
    splitCurrency,
    isForeign,
    effectiveRate,
    exactInputs,
    shareInputs,
  ]);

  const exactSumCents =
    splitType === 'exact'
      ? selectedIds.reduce((s, id) => s + (parseNonNegativeToCents(exactInputs[id]) ?? 0), 0)
      : activeSplitTotalCents;

  function toggleMember(memberId) {
    setSelectedIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId]
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!originalAmountCents || originalAmountCents <= 0) {
      setError('Please enter a valid positive amount.');
      return;
    }
    if (isForeign && (!effectiveRate || effectiveRate <= 0)) {
      setError(`Please enter a positive exchange rate for ${originalCurrency} to ${trip.currency}.`);
      return;
    }
    if (amountCents <= 0) {
      setError('Converted trip amount must be at least 0.01.');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Select at least one member to split this expense.');
      return;
    }

    let splitsPayload;
    let payloadSplitCurrency = 'base';
    if (splitType === 'equal') {
      splitsPayload = selectedIds.map((memberId) => ({ memberId }));
    } else if (splitType === 'exact') {
      splitsPayload = [];
      let sum = 0;
      const submitInOriginal = isForeign && splitCurrency === 'original';
      payloadSplitCurrency = submitInOriginal ? 'original' : 'base';
      for (const memberId of selectedIds) {
        const c = parseNonNegativeToCents(exactInputs[memberId]);
        if (c === null) {
          setError('Exact split amounts must be valid non-negative numbers.');
          return;
        }
        sum += c;
        splitsPayload.push(
          submitInOriginal ? { memberId, originalAmountCents: c } : { memberId, amountCents: c }
        );
      }
      const expectedTotal = submitInOriginal ? originalAmountCents : amountCents;
      const expectedCurrency = submitInOriginal ? originalCurrency : trip.currency;
      if (sum !== expectedTotal) {
        setError(
          `Exact splits total ${formatMoney(sum, expectedCurrency)}, must equal ${formatMoney(
            expectedTotal,
            expectedCurrency
          )}.`
        );
        return;
      }
    } else {
      splitsPayload = [];
      for (const memberId of selectedIds) {
        const w = Number(shareInputs[memberId]);
        if (!Number.isFinite(w) || w <= 0) {
          setError('Share weights must be positive numbers.');
          return;
        }
        splitsPayload.push({ memberId, shareWeight: w });
      }
    }

    const paidFromPool = paidBy === 'pool';
    const formData = new FormData();
    formData.set('title', title.trim());
    formData.set('category', category);
    formData.set('originalCurrency', originalCurrency);
    formData.set('originalAmountCents', String(originalAmountCents));
    if (isForeign) {
      formData.set('exchangeRate', String(effectiveRate));
      if (saveAsTripRate) formData.set('saveAsTripRate', 'true');
    }
    formData.set(
      'spentAt',
      spentAtLocal ? new Date(spentAtLocal).toISOString() : new Date().toISOString()
    );
    formData.set('paidFromPool', paidFromPool ? 'true' : 'false');
    if (!paidFromPool) formData.set('paidByMemberId', paidBy);
    formData.set('splitType', splitType);
    formData.set('splitCurrency', payloadSplitCurrency);
    formData.set('splits', JSON.stringify(splitsPayload));
    formData.set('notes', notes.trim());
    if (receiptFile) {
      formData.set('receipt', receiptFile);
    } else if (removeReceipt) {
      formData.set('removeReceipt', 'true');
    }

    setSaving(true);
    try {
      const url = isEdit
        ? `/api/trips/${trip.id}/expenses/${expense.id}`
        : `/api/trips/${trip.id}/expenses`;
      await apiFetch(url, { method: isEdit ? 'PUT' : 'POST', formData });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalSheet
      title={isEdit ? 'Edit Expense' : 'Add Expense'}
      onClose={onClose}
      id="expense-form-modal"
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {error && <div className="alert alert-error">{error}</div>}

        <div className="field">
          <label htmlFor="exp-title">What was the spending for?</label>
          <input
            id="exp-title"
            className="input"
            type="text"
            placeholder="e.g., Dinner at Ramen Alley"
            required
            autoFocus={!isEdit}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="field">
          <span className="field-label">Category</span>
          <div className="category-grid" role="radiogroup" aria-label="Receipt category">
            {CATEGORY_OPTIONS.map((c) => {
              const active = category === c.value;
              return (
                <button
                  key={c.value}
                  id={`exp-cat-${c.value}`}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`category-chip ${active ? 'active' : ''}`}
                  onClick={() => setCategory(c.value)}
                >
                  <span className={`category-chip-icon cat-icon cat-${c.value}`}>
                    <CategoryIcon category={c.value} size={16} />
                  </span>
                  <span>{c.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="field">
          <label htmlFor="exp-amount">Currency &amp; amount</label>
          <div className="amount-currency-row">
            <select
              id="exp-currency"
              className="select"
              aria-label="Expense currency"
              value={originalCurrency}
              onChange={(e) => handleCurrencyChange(e.target.value)}
            >
              <option value={currencyChoices.base}>{currencyChoices.base}</option>
              {currencyChoices.fixed.length > 0 && (
                <optgroup label="Trip Fixed Rates">
                  {currencyChoices.fixed.map((c) => (
                    <option key={c} value={c}>
                      {c} ★
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Other Currencies">
                {currencyChoices.others.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </optgroup>
            </select>
            <input
              id="exp-amount"
              className="input amount"
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              required
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
            />
          </div>
        </div>

        {isForeign && (
          <div className="conversion-box" id="exp-conversion-box">
            <div className="field">
              <label htmlFor="exp-exchange-rate">
                Exchange rate (1 {originalCurrency} = ? {trip.currency})
              </label>
              <input
                id="exp-exchange-rate"
                className="input mono"
                type="number"
                step="any"
                min="0.000001"
                placeholder={savedFixedRate ? formatRate(savedFixedRate) : 'e.g., 0.0300'}
                required
                value={exchangeRateStr}
                onChange={(e) => setExchangeRateStr(e.target.value)}
              />
              {effectiveRate > 0 && effectiveRate < 0.2 && (
                <span className="field-hint">
                  100 {originalCurrency} = {formatRate(effectiveRate * 100)} {trip.currency}
                </span>
              )}
            </div>

            <div className="conversion-summary">
              <span>
                {savedFixedRate && Number(savedFixedRate) === effectiveRate
                  ? 'Using trip fixed rate'
                  : 'Converted to trip currency'}
              </span>
              <span className="conversion-converted" id="exp-converted-total">
                = {formatMoney(amountCents, trip.currency)}
              </span>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.84rem',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <input
                id="exp-save-rate"
                type="checkbox"
                checked={saveAsTripRate}
                onChange={(e) => setSaveAsTripRate(e.target.checked)}
                style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
              />
              Save as fixed rate for {originalCurrency} on this trip
            </label>
          </div>
        )}

        <div className="input-row two-col">
          <div className="field">
            <label htmlFor="exp-datetime">Date &amp; time</label>
            <input
              id="exp-datetime"
              className="input"
              type="datetime-local"
              required
              value={spentAtLocal}
              onChange={(e) => setSpentAtLocal(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="exp-paid-by">Paid by</label>
            <select
              id="exp-paid-by"
              className="select"
              value={paidBy}
              onChange={(e) => setPaidBy(e.target.value)}
            >
              <option value="pool">
                Shared Pool ({formatMoney(trip.summary?.poolBalanceCents || 0, trip.currency)})
              </option>
              {members.map((m) => {
                const isKeyPayer =
                  trip.keyPayerMemberId !== null &&
                  trip.keyPayerMemberId !== undefined &&
                  Number(trip.keyPayerMemberId) === m.id;
                return (
                  <option key={m.id} value={String(m.id)}>
                    {m.displayName}{isKeyPayer ? ' (Key Payer)' : ''}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        <div className="field">
          <div className="split-header-row">
            <span className="field-label">
              {isForeign
                ? `Split between members (in ${
                    splitType === 'exact' ? activeSplitCurrency : originalCurrency
                  })`
                : 'Split between members'}
            </span>
            {isForeign && splitType === 'exact' && (
              <div
                className="split-currency-toggle"
                role="group"
                aria-label="Exact split input currency"
              >
                <button
                  id="split-currency-original"
                  type="button"
                  className={splitCurrency === 'original' ? 'active' : ''}
                  aria-pressed={splitCurrency === 'original'}
                  onClick={() => handleSplitCurrencyChange('original')}
                >
                  {originalCurrency}
                </button>
                <button
                  id="split-currency-base"
                  type="button"
                  className={splitCurrency === 'base' ? 'active' : ''}
                  aria-pressed={splitCurrency === 'base'}
                  onClick={() => handleSplitCurrencyChange('base')}
                >
                  {trip.currency}
                </button>
              </div>
            )}
          </div>
          <div className="segmented" role="tablist" aria-label="Split mode">
            {['equal', 'exact', 'shares'].map((mode) => (
              <button
                key={mode}
                type="button"
                className={splitType === mode ? 'active' : ''}
                onClick={() => setSplitType(mode)}
              >
                {mode === 'equal' ? 'Equal' : mode === 'exact' ? 'Exact' : 'Shares'}
              </button>
            ))}
          </div>

          <div className="split-list" style={{ marginTop: 8 }}>
            {members.map((m) => {
              const checked = selectedIds.includes(m.id);
              const convertedForExact =
                splitCurrency === 'original'
                  ? basePreviewByMember[m.id] || 0
                  : originalPreviewByMember[m.id] || 0;
              const convertedCurrencyForExact =
                splitCurrency === 'original' ? trip.currency : originalCurrency;
              const hasExactValue = String(exactInputs[m.id] ?? '').trim() !== '';
              return (
                <div key={m.id} className="split-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMember(m.id)}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {m.displayName}
                    </span>
                  </label>
                  {checked && splitType === 'equal' && (
                    <div className="split-preview-stack">
                      <span className="split-preview">
                        {formatMoney(originalPreviewByMember[m.id] || 0, originalCurrency)}
                      </span>
                      {isForeign && amountCents > 0 && (
                        <span className="split-preview-sub">
                          ≈ {formatMoney(basePreviewByMember[m.id] || 0, trip.currency)}
                        </span>
                      )}
                    </div>
                  )}
                  {checked && splitType === 'exact' && (
                    <div className="split-exact-wrap">
                      <div className="split-exact-input-row">
                        <span className="split-exact-currency">{activeSplitCurrency}</span>
                        <input
                          id={`exp-exact-${m.id}`}
                          type="text"
                          inputMode="decimal"
                          className="input split-amount-input"
                          placeholder="0.00"
                          value={exactInputs[m.id] ?? ''}
                          onChange={(e) =>
                            setExactInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                        />
                      </div>
                      {isForeign && effectiveRate > 0 && hasExactValue && (
                        <span className="split-preview-sub">
                          ≈ {formatMoney(convertedForExact, convertedCurrencyForExact)}
                        </span>
                      )}
                    </div>
                  )}
                  {checked && splitType === 'shares' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="number"
                        min="0.1"
                        step="0.5"
                        className="input split-amount-input"
                        style={{ width: 68 }}
                        value={shareInputs[m.id] ?? '1'}
                        onChange={(e) =>
                          setShareInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                      />
                      <div className="split-preview-stack">
                        <span className="split-preview">
                          {formatMoney(originalPreviewByMember[m.id] || 0, originalCurrency)}
                        </span>
                        {isForeign && amountCents > 0 && (
                          <span className="split-preview-sub">
                            ≈ {formatMoney(basePreviewByMember[m.id] || 0, trip.currency)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {splitType === 'exact' && activeSplitTotalCents > 0 && (
            <span
              id="exp-exact-assigned"
              className="field-hint"
              style={{
                color: exactSumCents === activeSplitTotalCents ? 'var(--pool)' : 'var(--danger)',
              }}
            >
              Assigned: {formatMoney(exactSumCents, activeSplitCurrency)} /{' '}
              {formatMoney(activeSplitTotalCents, activeSplitCurrency)}
              {exactSumCents !== activeSplitTotalCents && (
                <>
                  {' '}
                  (
                  {exactSumCents < activeSplitTotalCents
                    ? `${formatMoney(activeSplitTotalCents - exactSumCents, activeSplitCurrency)} left`
                    : `${formatMoney(exactSumCents - activeSplitTotalCents, activeSplitCurrency)} over`}
                  )
                </>
              )}
            </span>
          )}
        </div>

        <ReceiptPicker
          idPrefix="exp-receipt"
          label="Receipt photo (optional)"
          file={receiptFile}
          existingUrl={expense?.receiptUrl || null}
          removed={removeReceipt}
          onSelectFile={(f) => {
            setReceiptFile(f);
            setRemoveReceipt(false);
          }}
          onRemove={() => {
            setReceiptFile(null);
            setRemoveReceipt(true);
          }}
        />

        <div className="field">
          <label htmlFor="exp-notes">Notes (optional)</label>
          <textarea
            id="exp-notes"
            className="textarea"
            placeholder="Location, reference number, or reminder…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button id="exp-submit-btn" type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Expense'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
