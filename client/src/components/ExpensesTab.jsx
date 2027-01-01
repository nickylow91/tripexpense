import { useMemo, useState } from 'react';
import { apiFetch } from '../api.js';
import {
  CATEGORY_OPTIONS,
  CURRENCY_OPTIONS,
  centsToInput,
  formatDateHeading,
  formatDateTime,
  formatMoney,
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
  expenses,
  poolTransactions = [],
  canWrite,
  onReload,
  onViewReceipt,
  notify,
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'expenses' | 'pool'
  const [currencyFilter, setCurrencyFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [payerFilter, setPayerFilter] = useState('all');
  const [selectedExpense, setSelectedExpense] = useState(null);
  const [selectedPoolTx, setSelectedPoolTx] = useState(null);
  const [editingExpense, setEditingExpense] = useState(null);
  const [showAdd, setShowAdd] = useState(false);

  const summary = trip.summary || {};
  const activeCurrencies =
    summary.currencies?.length > 0 ? summary.currencies : [trip.currency];
  const spendingByCurrency = summary.spendingByCurrency || [];
  const poolByCurrency = summary.poolByCurrency || [];
  const showCurBadge = activeCurrencies.length > 1;
  const activeCurFilter =
    currencyFilter !== 'all' && activeCurrencies.includes(currencyFilter)
      ? currencyFilter
      : 'all';

  const unified = useMemo(() => {
    const q = search.trim().toLowerCase();
    const entries = [];

    if (typeFilter !== 'pool') {
      for (const e of expenses) {
        const expCur = e.currency || trip.currency;
        if (activeCurFilter !== 'all' && expCur !== activeCurFilter) continue;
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
          const hay = `${e.title} ${e.notes || ''} ${e.category} ${e.paidByName} ${expCur}`.toLowerCase();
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
        const txCur = tx.currency || trip.currency;
        if (activeCurFilter !== 'all' && txCur !== activeCurFilter) continue;
        if (payerFilter === 'pool' && tx.type !== 'refund') continue;
        if (payerFilter !== 'all' && payerFilter !== 'pool' && String(tx.memberId) !== payerFilter) {
          continue;
        }
        if (q) {
          const typeLabel = tx.type === 'deposit' ? 'pool deposit' : 'pool refund';
          const hay = `${typeLabel} ${tx.memberName} ${tx.note || ''} ${txCur}`.toLowerCase();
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
  }, [expenses, poolTransactions, trip.currency, search, typeFilter, activeCurFilter, categoryFilter, payerFilter]);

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
    const cur = tx.currency || trip.currency;
    if (!window.confirm(`Delete this ${tx.type} of ${formatMoney(tx.amountCents, cur)}?`)) {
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
        <div className="summary-hero-col">
          <div className="summary-hero-label">Total Spending</div>
          {spendingByCurrency.length === 0 ? (
            <div className="summary-hero-val" id="hero-total-spending">
              {formatMoney(0, trip.currency)}
            </div>
          ) : (
            <div id="hero-total-spending">
              <div className="summary-hero-val">
                {formatMoney(
                  spendingByCurrency[0].totalExpenseCents,
                  spendingByCurrency[0].currency
                )}
              </div>
              {spendingByCurrency.length > 1 && (
                <div className="hero-extra-currencies">
                  {spendingByCurrency.slice(1).map((item) => (
                    <div key={item.currency} className="hero-extra-cur">
                      + {formatMoney(item.totalExpenseCents, item.currency)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="summary-hero-col summary-hero-divider">
          <div className="summary-hero-label">Shared Pool Balance</div>
          {poolByCurrency.length === 0 ? (
            <div className="summary-hero-val" id="hero-pool-balance">
              {formatMoney(0, trip.currency)}
            </div>
          ) : (
            <div id="hero-pool-balance">
              <div className="summary-hero-val">
                {formatMoney(poolByCurrency[0].balanceCents, poolByCurrency[0].currency)}
              </div>
              {poolByCurrency.length > 1 && (
                <div className="hero-extra-currencies">
                  {poolByCurrency.slice(1).map((item) => (
                    <div key={item.currency} className="hero-extra-cur">
                      {item.balanceCents >= 0 ? '+ ' : ''}
                      {formatMoney(item.balanceCents, item.currency)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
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

      {activeCurrencies.length > 1 && (
        <div className="filter-pills" role="tablist" aria-label="Currency filter">
          <button
            id="currency-filter-all"
            type="button"
            role="tab"
            aria-selected={activeCurFilter === 'all'}
            className={`filter-pill ${activeCurFilter === 'all' ? 'active' : ''}`}
            onClick={() => setCurrencyFilter('all')}
          >
            All currencies
          </button>
          {activeCurrencies.map((cur) => (
            <button
              key={cur}
              id={`currency-filter-${cur}`}
              type="button"
              role="tab"
              aria-selected={activeCurFilter === cur}
              className={`filter-pill ${activeCurFilter === cur ? 'active' : ''}`}
              onClick={() => setCurrencyFilter(cur)}
            >
              {cur}
            </button>
          ))}
        </div>
      )}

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
                  const txCur = tx.currency || trip.currency;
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
                          {showCurBadge && <span className="badge badge-currency">{txCur}</span>}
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
                          {formatMoney(tx.amountCents, txCur)}
                        </div>
                        <div className="row-time">{formatTime(tx.transactedAt)}</div>
                      </div>
                    </button>
                  );
                }

                const exp = item.data;
                const expCur = exp.currency || trip.currency;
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
                        {showCurBadge && <span className="badge badge-currency">{expCur}</span>}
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
                      <div className="amount">{formatMoney(exp.amountCents, expCur)}</div>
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

      {selectedPoolTx && (() => {
        const txCur = selectedPoolTx.currency || trip.currency;
        return (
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
                <div className="mini-stat-label">Amount ({txCur})</div>
                <div
                  className={`mini-stat-value amount ${
                    selectedPoolTx.type === 'deposit' ? 'amount-pos' : 'amount-neg'
                  }`}
                >
                  {selectedPoolTx.type === 'deposit' ? '+' : '-'}
                  {formatMoney(selectedPoolTx.amountCents, txCur)}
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
        );
      })()}

      {selectedExpense && (() => {
        const expCur = selectedExpense.currency || trip.currency;
        return (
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
                <div className="mini-stat-label">Amount ({expCur})</div>
                <div className="mini-stat-value amount">
                  {formatMoney(selectedExpense.amountCents, expCur)}
                </div>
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
              <span className="field-label">Split breakdown ({expCur})</span>
              <div className="list-card" style={{ boxShadow: 'none' }}>
                {selectedExpense.splits.map((s) => (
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
                        {formatMoney(s.amountCents, expCur)}
                      </div>
                    </div>
                  </div>
                ))}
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
        );
      })()}

      {(showAdd || editingExpense) && (
        <ExpenseFormModal
          trip={trip}
          members={members}
          expense={editingExpense}
          activeCurrencies={activeCurrencies}
          poolByCurrency={poolByCurrency}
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

function ExpenseFormModal({
  trip,
  members,
  expense,
  activeCurrencies = [],
  poolByCurrency = [],
  onClose,
  onSaved,
}) {
  const isEdit = Boolean(expense);

  const currencyChoices = useMemo(() => {
    const used = activeCurrencies.filter((c) => c !== trip.currency);
    const others = CURRENCY_OPTIONS.filter(
      (c) => c !== trip.currency && !used.includes(c)
    );
    return { base: trip.currency, used, others };
  }, [trip.currency, activeCurrencies]);

  const [title, setTitle] = useState(expense?.title || '');
  const [category, setCategory] = useState(expense?.category || 'food');
  const [currency, setCurrency] = useState(expense?.currency || trip.currency);
  const [amountStr, setAmountStr] = useState(expense ? centsToInput(expense.amountCents) : '');
  const [spentAtLocal, setSpentAtLocal] = useState(toLocalDateTimeInput(expense?.spentAt));
  const [paidBy, setPaidBy] = useState(() => {
    if (expense) return expense.paidFromPool ? 'pool' : String(expense.paidByMemberId);
    if (
      trip.keyPayerMemberId &&
      members.some((m) => m.id === Number(trip.keyPayerMemberId))
    ) {
      return String(trip.keyPayerMemberId);
    }
    const defaultPool = poolByCurrency.find((p) => p.currency === trip.currency)?.balanceCents || 0;
    if (defaultPool > 0) return 'pool';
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
        map[s.memberId] = centsToInput(s.amountCents);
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

  const amountCents = parseAmountToCents(amountStr) || 0;
  const selectedPoolBalance =
    poolByCurrency.find((p) => p.currency === currency)?.balanceCents || 0;

  const previewByMember = useMemo(() => {
    if (selectedIds.length === 0) return {};
    if (splitType === 'equal') {
      return distributeEqual(amountCents, selectedIds);
    }
    if (splitType === 'shares') {
      const shareItems = selectedIds.map((id) => ({
        id,
        weight: Math.max(0, Number(shareInputs[id]) || 0),
      }));
      const totalW = shareItems.reduce((s, item) => s + item.weight, 0);
      if (totalW <= 0) return {};
      return distributeProportional(amountCents, shareItems);
    }
    const out = {};
    for (const id of selectedIds) {
      out[id] = parseNonNegativeToCents(exactInputs[id]) ?? 0;
    }
    return out;
  }, [amountCents, selectedIds, splitType, exactInputs, shareInputs]);

  const exactSumCents =
    splitType === 'exact'
      ? selectedIds.reduce((s, id) => s + (parseNonNegativeToCents(exactInputs[id]) ?? 0), 0)
      : amountCents;

  function toggleMember(memberId) {
    setSelectedIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId]
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!amountCents || amountCents <= 0) {
      setError('Please enter a valid positive amount.');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Select at least one member to split this expense.');
      return;
    }

    let splitsPayload;
    if (splitType === 'equal') {
      splitsPayload = selectedIds.map((memberId) => ({ memberId }));
    } else if (splitType === 'exact') {
      splitsPayload = [];
      let sum = 0;
      for (const memberId of selectedIds) {
        const c = parseNonNegativeToCents(exactInputs[memberId]);
        if (c === null) {
          setError('Exact split amounts must be valid non-negative numbers.');
          return;
        }
        sum += c;
        splitsPayload.push({ memberId, amountCents: c });
      }
      if (sum !== amountCents) {
        setError(
          `Exact splits total ${formatMoney(sum, currency)}, must equal ${formatMoney(
            amountCents,
            currency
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
    formData.set('currency', currency);
    formData.set('amountCents', String(amountCents));
    formData.set(
      'spentAt',
      spentAtLocal ? new Date(spentAtLocal).toISOString() : new Date().toISOString()
    );
    formData.set('paidFromPool', paidFromPool ? 'true' : 'false');
    if (!paidFromPool) formData.set('paidByMemberId', paidBy);
    formData.set('splitType', splitType);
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
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              <option value={currencyChoices.base}>{currencyChoices.base}</option>
              {currencyChoices.used.length > 0 && (
                <optgroup label="Used in this trip">
                  {currencyChoices.used.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Other currencies">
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
                Shared Pool ({formatMoney(selectedPoolBalance, currency)})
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
            <span className="field-label">Split between members ({currency})</span>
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
                    <span className="split-preview">
                      {formatMoney(previewByMember[m.id] || 0, currency)}
                    </span>
                  )}
                  {checked && splitType === 'exact' && (
                    <div className="split-exact-wrap">
                      <div className="split-exact-input-row">
                        <span className="split-exact-currency">{currency}</span>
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
                      <span className="split-preview">
                        {formatMoney(previewByMember[m.id] || 0, currency)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {splitType === 'exact' && amountCents > 0 && (
            <span
              id="exp-exact-assigned"
              className="field-hint"
              style={{
                color: exactSumCents === amountCents ? 'var(--pool)' : 'var(--danger)',
              }}
            >
              Assigned: {formatMoney(exactSumCents, currency)} / {formatMoney(amountCents, currency)}
              {exactSumCents !== amountCents && (
                <>
                  {' '}
                  (
                  {exactSumCents < amountCents
                    ? `${formatMoney(amountCents - exactSumCents, currency)} left`
                    : `${formatMoney(exactSumCents - amountCents, currency)} over`}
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
