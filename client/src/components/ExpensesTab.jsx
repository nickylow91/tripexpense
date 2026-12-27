import { useMemo, useState } from 'react';
import { apiFetch } from '../api.js';
import {
  CATEGORY_OPTIONS,
  centsToInput,
  formatDateHeading,
  formatDateTime,
  formatMoney,
  formatTime,
  getLocalDateKey,
  parseAmountToCents,
  parseNonNegativeToCents,
  toLocalDateTimeInput,
} from '../utils/format.js';
import { compressReceiptImage } from '../utils/imageCompress.js';
import {
  CameraIcon,
  CategoryIcon,
  EditIcon,
  PlusIcon,
  ReceiptIcon,
  SearchIcon,
  TrashIcon,
} from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';

export function ExpensesTab({
  trip,
  members,
  expenses,
  canWrite,
  onReload,
  onViewReceipt,
  notify,
}) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [payerFilter, setPayerFilter] = useState('all');
  const [selectedExpense, setSelectedExpense] = useState(null);
  const [editingExpense, setEditingExpense] = useState(null);
  const [showAdd, setShowAdd] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (payerFilter === 'pool' && !e.paidFromPool) return false;
      if (
        payerFilter !== 'all' &&
        payerFilter !== 'pool' &&
        (e.paidFromPool || String(e.paidByMemberId) !== payerFilter)
      ) {
        return false;
      }
      if (q) {
        const hay = `${e.title} ${e.notes || ''} ${e.category} ${e.paidByName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [expenses, search, categoryFilter, payerFilter]);

  const grouped = useMemo(() => {
    const groups = new Map();
    for (const exp of filtered) {
      const key = getLocalDateKey(exp.spentAt);
      if (!groups.has(key)) {
        groups.set(key, { key, label: formatDateHeading(exp.spentAt), items: [] });
      }
      groups.get(key).items.push(exp);
    }
    return Array.from(groups.values());
  }, [filtered]);

  const summary = trip.summary || {};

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

  return (
    <div>
      <div className="summary-hero">
        <div>
          <div className="summary-hero-label">Total Spending</div>
          <div className="summary-hero-val">
            {formatMoney(summary.totalExpenseCents || 0, trip.currency)}
          </div>
        </div>
        <div>
          <div className="summary-hero-label">Shared Pool Balance</div>
          <div className="summary-hero-val">
            {formatMoney(summary.poolBalanceCents || 0, trip.currency)}
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <div className="search-input-wrap">
          <SearchIcon size={17} />
          <input
            id="expense-search-input"
            type="search"
            className="input"
            placeholder="Search expenses, notes…"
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
            aria-label="Filter by payer"
            value={payerFilter}
            onChange={(e) => setPayerFilter(e.target.value)}
          >
            <option value="all">Anyone paid</option>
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
          <h3>{expenses.length === 0 ? 'No expenses recorded yet' : 'No matching expenses'}</h3>
          <p>
            {expenses.length === 0
              ? canWrite
                ? 'Tap + to add your first trip expense and attach a receipt photo.'
                : 'Expenses added by editors will appear here.'
              : 'Try adjusting your search or filter selections.'}
          </p>
          {canWrite && expenses.length === 0 && (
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
              {g.items.map((exp) => (
                <button
                  key={exp.id}
                  id={`expense-row-${exp.id}`}
                  type="button"
                  className="list-row"
                  onClick={() => setSelectedExpense(exp)}
                >
                  <div className={`cat-icon ${exp.paidFromPool ? 'deposit' : ''}`}>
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
                    <div className="row-time">{formatTime(exp.spentAt)}</div>
                  </div>
                </button>
              ))}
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

      {selectedExpense && (
        <ModalSheet
          title={selectedExpense.title}
          onClose={() => setSelectedExpense(null)}
          id="expense-detail-modal"
        >
          <div className="detail-grid">
            <div className="detail-box">
              <div className="mini-stat-label">Amount</div>
              <div className="mini-stat-value amount">
                {formatMoney(selectedExpense.amountCents, trip.currency)}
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
            <span className="field-label">Split breakdown</span>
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
                  <div className="amount" style={{ fontSize: '0.92rem' }}>
                    {formatMoney(s.amountCents, trip.currency)}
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
      )}

      {(showAdd || editingExpense) && (
        <ExpenseFormModal
          trip={trip}
          members={members}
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

function ExpenseFormModal({ trip, members, expense, onClose, onSaved }) {
  const isEdit = Boolean(expense);
  const [title, setTitle] = useState(expense?.title || '');
  const [category, setCategory] = useState(expense?.category || 'food');
  const [amountStr, setAmountStr] = useState(expense ? centsToInput(expense.amountCents) : '');
  const [spentAtLocal, setSpentAtLocal] = useState(toLocalDateTimeInput(expense?.spentAt));
  const [paidBy, setPaidBy] = useState(() => {
    if (expense) return expense.paidFromPool ? 'pool' : String(expense.paidByMemberId);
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
      for (const s of expense.splits) map[s.memberId] = centsToInput(s.amountCents);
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

  const previewByMember = useMemo(() => {
    const out = {};
    if (amountCents <= 0 || selectedIds.length === 0) return out;
    if (splitType === 'equal') {
      const sorted = [...selectedIds].sort((a, b) => a - b);
      const base = Math.floor(amountCents / sorted.length);
      let rem = amountCents % sorted.length;
      for (const id of sorted) {
        out[id] = base + (rem > 0 ? 1 : 0);
        if (rem > 0) rem -= 1;
      }
    } else if (splitType === 'exact') {
      for (const id of selectedIds) {
        out[id] = parseNonNegativeToCents(exactInputs[id]) ?? 0;
      }
    } else {
      let totalW = 0;
      const items = selectedIds.map((id) => {
        const w = Math.max(0, Number(shareInputs[id]) || 0);
        totalW += w;
        return { id, w };
      });
      if (totalW > 0) {
        const pre = items.map(({ id, w }) => {
          const ex = (amountCents * w) / totalW;
          return { id, c: Math.floor(ex), f: ex - Math.floor(ex) };
        });
        let rem = amountCents - pre.reduce((s, p) => s + p.c, 0);
        const order = [...pre].sort((a, b) => b.f - a.f || a.id - b.id);
        for (let i = 0; i < order.length && rem > 0; i += 1) {
          order[i].c += 1;
          rem -= 1;
        }
        for (const p of pre) out[p.id] = p.c;
      }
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

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const processed = await compressReceiptImage(file);
    setReceiptFile(processed);
    setRemoveReceipt(false);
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
          `Exact splits total ${formatMoney(sum, trip.currency)}, must equal ${formatMoney(
            amountCents,
            trip.currency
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
    formData.set('amountCents', String(amountCents));
    formData.set('spentAt', spentAtLocal ? new Date(spentAtLocal).toISOString() : new Date().toISOString());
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

        <div className="input-row two-col">
          <div className="field">
            <label htmlFor="exp-amount">Amount ({trip.currency})</label>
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
          <div className="field">
            <label htmlFor="exp-category">Category</label>
            <select
              id="exp-category"
              className="select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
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
                Shared Pool ({formatMoney(trip.summary?.poolBalanceCents || 0, trip.currency)})
              </option>
              {members.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <span className="field-label">Split between members</span>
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
                      {formatMoney(previewByMember[m.id] || 0, trip.currency)}
                    </span>
                  )}
                  {checked && splitType === 'exact' && (
                    <input
                      type="text"
                      inputMode="decimal"
                      className="input split-amount-input"
                      placeholder="0.00"
                      value={exactInputs[m.id] ?? ''}
                      onChange={(e) =>
                        setExactInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                      }
                    />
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
                        {formatMoney(previewByMember[m.id] || 0, trip.currency)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {splitType === 'exact' && amountCents > 0 && (
            <span
              className="field-hint"
              style={{ color: exactSumCents === amountCents ? 'var(--pool)' : 'var(--danger)' }}
            >
              Assigned: {formatMoney(exactSumCents, trip.currency)} /{' '}
              {formatMoney(amountCents, trip.currency)}
            </span>
          )}
        </div>

        <div className="field">
          <label htmlFor="exp-receipt">Receipt photo (optional)</label>
          <div className="receipt-picker">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
              <CameraIcon size={18} />
              <span>
                {receiptFile
                  ? receiptFile.name
                  : expense?.receiptUrl && !removeReceipt
                  ? 'Current receipt attached'
                  : 'Attach photo from camera or gallery'}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                Choose Photo
                <input
                  id="exp-receipt"
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
              </label>
              {(receiptFile || (expense?.receiptUrl && !removeReceipt)) && (
                <button
                  type="button"
                  className="btn btn-danger-soft btn-sm"
                  onClick={() => {
                    setReceiptFile(null);
                    setRemoveReceipt(true);
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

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
