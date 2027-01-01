import { useMemo, useState } from 'react';
import { apiFetch } from '../api.js';
import {
  CURRENCY_OPTIONS,
  formatDateTime,
  formatMoney,
  getInitials,
  parseAmountToCents,
  toLocalDateTimeInput,
} from '../utils/format.js';
import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  CameraIcon,
  TrashIcon,
  WalletIcon,
} from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';
import { ReceiptPicker } from './ReceiptPicker.jsx';

export function PoolTab({
  trip,
  members,
  poolData,
  canWrite,
  onReload,
  onViewReceipt,
  notify,
}) {
  const [modalMode, setModalMode] = useState(null); // 'deposit' | 'refund' | null

  const poolCurrencies =
    poolData?.currencies?.length > 0 ? poolData.currencies : [trip.currency];
  const byCurrency = poolData?.byCurrency || {};
  const transactions = poolData?.transactions || [];
  const activeTripCurrencies =
    trip.summary?.currencies?.length > 0 ? trip.summary.currencies : [trip.currency];
  const showCurBadge =
    poolCurrencies.length > 1 ||
    transactions.some((tx) => (tx.currency || trip.currency) !== trip.currency);

  const memberSummariesByMember = useMemo(() => {
    const out = new Map();
    for (const m of members) {
      const entries = [];
      for (const cur of poolCurrencies) {
        const ms = byCurrency[cur]?.memberSummaries?.find((x) => x.memberId === m.id);
        if (
          ms &&
          (ms.depositedCents !== 0 || ms.refundedCents !== 0 || ms.netDepositedCents !== 0)
        ) {
          entries.push({ currency: cur, ...ms });
        }
      }
      out.set(m.id, entries);
    }
    return out;
  }, [members, poolCurrencies, byCurrency]);

  async function handleDelete(tx) {
    const cur = tx.currency || trip.currency;
    if (!window.confirm(`Delete this ${tx.type} of ${formatMoney(tx.amountCents, cur)}?`)) {
      return;
    }
    try {
      await apiFetch(`/api/trips/${trip.id}/pool/${tx.id}`, { method: 'DELETE' });
      notify('Pool record deleted');
      onReload();
    } catch (err) {
      notify(err.message, true);
    }
  }

  return (
    <div>
      <div className="summary-hero pool-hero">
        {poolCurrencies.map((cur) => {
          const p = byCurrency[cur]?.pool || {
            totalDepositedCents: 0,
            totalRefundedCents: 0,
            totalSpentCents: 0,
            balanceCents: 0,
          };
          return (
            <div key={cur} className="pool-hero-section">
              <div>
                <div className="summary-hero-label">
                  {poolCurrencies.length > 1
                    ? `Available Shared Pool (${cur})`
                    : 'Available Shared Pool'}
                </div>
                <div className="summary-hero-val" id={`pool-hero-balance-${cur}`}>
                  {formatMoney(p.balanceCents, cur)}
                </div>
              </div>
              <div className="pool-breakdown-grid">
                <div>
                  <div className="summary-hero-label">Deposited</div>
                  <div className="pool-breakdown-val">
                    {formatMoney(p.totalDepositedCents, cur)}
                  </div>
                </div>
                <div>
                  <div className="summary-hero-label">Spent</div>
                  <div className="pool-breakdown-val">
                    {formatMoney(p.totalSpentCents, cur)}
                  </div>
                </div>
                <div>
                  <div className="summary-hero-label">Refunded</div>
                  <div className="pool-breakdown-val">
                    {formatMoney(p.totalRefundedCents, cur)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {canWrite && (
        <div className="action-row">
          <button
            id="pool-deposit-btn"
            type="button"
            className="btn btn-pool"
            onClick={() => setModalMode('deposit')}
          >
            <ArrowDownLeftIcon size={18} /> Deposit to Pool
          </button>
          <button
            id="pool-refund-btn"
            type="button"
            className="btn btn-secondary"
            onClick={() => setModalMode('refund')}
          >
            <ArrowUpRightIcon size={18} /> Record Refund
          </button>
        </div>
      )}

      <div className="sub-heading">Member Pool Contributions</div>
      <div className="list-card" style={{ marginBottom: 20 }}>
        {members.map((m) => {
          const entries = memberSummariesByMember.get(m.id) || [];
          return (
            <div key={m.id} className="list-row">
              <div className="avatar avatar-sm">{getInitials(m.displayName)}</div>
              <div className="row-main">
                <div className="row-title" style={{ fontSize: '0.93rem' }}>
                  {m.displayName}
                </div>
                {entries.length === 0 ? (
                  <div className="row-sub">
                    <span>In: {formatMoney(0, poolCurrencies[0])}</span>
                  </div>
                ) : (
                  <div className="row-sub" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                    {entries.map((e) => (
                      <span key={e.currency}>
                        In: {formatMoney(e.depositedCents, e.currency)}
                        {e.refundedCents > 0 ? ` · Out: ${formatMoney(e.refundedCents, e.currency)}` : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="row-right">
                {entries.length === 0 ? (
                  <div className="amount amount-zero">
                    {formatMoney(0, poolCurrencies[0])}
                  </div>
                ) : (
                  entries.map((e) => (
                    <div
                      key={e.currency}
                      className={`amount ${
                        e.netDepositedCents > 0
                          ? 'amount-pos'
                          : e.netDepositedCents < 0
                          ? 'amount-neg'
                          : 'amount-zero'
                      }`}
                    >
                      {formatMoney(e.netDepositedCents, e.currency)}
                    </div>
                  ))
                )}
                <div className="row-time">Net in pool</div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="sub-heading">Pool History</div>
      {transactions.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <WalletIcon size={24} />
          </div>
          <h3>No pool deposits yet</h3>
          <p>
            Record cash pooled together before or during the trip, then pick “Shared Pool” when
            adding expenses.
          </p>
        </div>
      ) : (
        <div className="list-card">
          {transactions.map((tx) => {
            const isDeposit = tx.type === 'deposit';
            const cur = tx.currency || trip.currency;
            return (
              <div key={tx.id} className="list-row">
                <div className={`cat-icon ${isDeposit ? 'deposit' : 'refund'}`}>
                  {isDeposit ? <ArrowDownLeftIcon /> : <ArrowUpRightIcon />}
                </div>
                <div className="row-main">
                  <div className="row-title row-title-wrap">
                    {isDeposit ? `${tx.memberName} deposited` : `Refunded to ${tx.memberName}`}
                  </div>
                  <div className="row-sub">
                    {showCurBadge && <span className="badge badge-currency">{cur}</span>}
                    <span>{formatDateTime(tx.transactedAt)}</span>
                    {tx.note && <span>{tx.note}</span>}
                    {tx.receiptUrl && (
                      <button
                        type="button"
                        className="badge badge-neutral"
                        style={{ border: 'none', cursor: 'pointer' }}
                        onClick={() =>
                          onViewReceipt({
                            src: tx.receiptUrl,
                            title: isDeposit ? `Deposit by ${tx.memberName}` : `Refund to ${tx.memberName}`,
                          })
                        }
                      >
                        <CameraIcon size={11} /> Proof
                      </button>
                    )}
                  </div>
                </div>
                <div className="row-right" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div className={`amount ${isDeposit ? 'amount-pos' : 'amount-neg'}`}>
                    {isDeposit ? '+' : '-'}
                    {formatMoney(tx.amountCents, cur)}
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      style={{ color: 'var(--danger)', minWidth: 34, minHeight: 34 }}
                      aria-label="Delete pool transaction"
                      onClick={() => handleDelete(tx)}
                    >
                      <TrashIcon size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalMode && (
        <PoolTxModal
          trip={trip}
          members={members}
          activeCurrencies={activeTripCurrencies}
          mode={modalMode}
          onClose={() => setModalMode(null)}
          onSaved={() => {
            const label = modalMode === 'deposit' ? 'Pool deposit recorded' : 'Pool refund recorded';
            setModalMode(null);
            notify(label);
            onReload();
          }}
        />
      )}
    </div>
  );
}

function PoolTxModal({ trip, members, activeCurrencies = [], mode, onClose, onSaved }) {
  const isDeposit = mode === 'deposit';
  const [memberId, setMemberId] = useState(String(trip.myMemberId || members[0]?.id || ''));
  const [currency, setCurrency] = useState(trip.currency);
  const [amountStr, setAmountStr] = useState('');
  const [transactedAt, setTransactedAt] = useState(toLocalDateTimeInput());
  const [note, setNote] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const usedOtherCurrencies = activeCurrencies.filter((c) => c !== trip.currency);
  const otherCurrencies = CURRENCY_OPTIONS.filter(
    (c) => c !== trip.currency && !usedOtherCurrencies.includes(c)
  );

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const amountCents = parseAmountToCents(amountStr);
    if (!amountCents) {
      setError('Please enter a valid positive amount.');
      return;
    }
    const formData = new FormData();
    formData.set('memberId', memberId);
    formData.set('type', mode);
    formData.set('currency', currency);
    formData.set('amountCents', String(amountCents));
    formData.set('transactedAt', transactedAt ? new Date(transactedAt).toISOString() : new Date().toISOString());
    formData.set('note', note.trim());
    if (receiptFile) formData.set('receipt', receiptFile);

    setSaving(true);
    try {
      await apiFetch(`/api/trips/${trip.id}/pool`, { method: 'POST', formData });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalSheet
      title={isDeposit ? 'Deposit to Shared Pool' : 'Refund from Shared Pool'}
      onClose={onClose}
      id="pool-tx-modal"
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {error && <div className="alert alert-error">{error}</div>}

        <div className="field">
          <label htmlFor="pool-member">Member</label>
          <select
            id="pool-member"
            className="select"
            value={memberId}
            onChange={(e) => setMemberId(e.target.value)}
            required
          >
            {members.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {m.displayName}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="pool-amount">Currency &amp; amount</label>
          <div className="amount-currency-row">
            <select
              id="pool-currency"
              className="select"
              aria-label="Pool currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              <option value={trip.currency}>{trip.currency}</option>
              {usedOtherCurrencies.length > 0 && (
                <optgroup label="Used in this trip">
                  {usedOtherCurrencies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Other currencies">
                {otherCurrencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </optgroup>
            </select>
            <input
              id="pool-amount"
              className="input amount"
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              required
              autoFocus
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="pool-datetime">Date &amp; time</label>
          <input
            id="pool-datetime"
            className="input"
            type="datetime-local"
            required
            value={transactedAt}
            onChange={(e) => setTransactedAt(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="pool-note">Note (optional)</label>
          <input
            id="pool-note"
            className="input"
            type="text"
            placeholder={isDeposit ? 'e.g., Cash contribution before flight' : 'e.g., Leftover cash returned'}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <ReceiptPicker
          idPrefix="pool-receipt"
          label="Transfer screenshot / photo (optional)"
          file={receiptFile}
          existingUrl={null}
          removed={false}
          onSelectFile={setReceiptFile}
          onRemove={() => setReceiptFile(null)}
        />

        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            id="pool-submit-btn"
            type="submit"
            className={`btn ${isDeposit ? 'btn-pool' : 'btn-primary'}`}
            disabled={saving}
          >
            {saving ? 'Saving…' : isDeposit ? 'Record Deposit' : 'Record Refund'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
