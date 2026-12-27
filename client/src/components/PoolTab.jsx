import { useState } from 'react';
import { apiFetch } from '../api.js';
import {
  formatDateTime,
  formatMoney,
  getInitials,
  parseAmountToCents,
  toLocalDateTimeInput,
} from '../utils/format.js';
import { compressReceiptImage } from '../utils/imageCompress.js';
import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  CameraIcon,
  TrashIcon,
  WalletIcon,
} from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';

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

  const pool = poolData?.pool || {
    totalDepositedCents: 0,
    totalRefundedCents: 0,
    totalSpentCents: 0,
    balanceCents: 0,
  };
  const memberSummaries = poolData?.memberSummaries || [];
  const transactions = poolData?.transactions || [];

  async function handleDelete(tx) {
    if (!window.confirm(`Delete this ${tx.type} of ${formatMoney(tx.amountCents, trip.currency)}?`)) {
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
        <div>
          <div className="summary-hero-label">Available Shared Pool</div>
          <div className="summary-hero-val">
            {formatMoney(pool.balanceCents, trip.currency)}
          </div>
        </div>
        <div className="pool-breakdown-grid">
          <div>
            <div className="summary-hero-label">Deposited</div>
            <div className="pool-breakdown-val">
              {formatMoney(pool.totalDepositedCents, trip.currency)}
            </div>
          </div>
          <div>
            <div className="summary-hero-label">Spent</div>
            <div className="pool-breakdown-val">
              {formatMoney(pool.totalSpentCents, trip.currency)}
            </div>
          </div>
          <div>
            <div className="summary-hero-label">Refunded</div>
            <div className="pool-breakdown-val">
              {formatMoney(pool.totalRefundedCents, trip.currency)}
            </div>
          </div>
        </div>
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
        {memberSummaries.map((ms) => (
          <div key={ms.memberId} className="list-row">
            <div className="avatar avatar-sm">{getInitials(ms.displayName)}</div>
            <div className="row-main">
              <div className="row-title" style={{ fontSize: '0.93rem' }}>
                {ms.displayName}
              </div>
              <div className="row-sub">
                <span>In: {formatMoney(ms.depositedCents, trip.currency)}</span>
                {ms.refundedCents > 0 && (
                  <span>· Out: {formatMoney(ms.refundedCents, trip.currency)}</span>
                )}
              </div>
            </div>
            <div className="row-right">
              <div className={`amount ${ms.netDepositedCents > 0 ? 'amount-pos' : 'amount-zero'}`}>
                {formatMoney(ms.netDepositedCents, trip.currency)}
              </div>
              <div className="row-time">Net in pool</div>
            </div>
          </div>
        ))}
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
                    {formatMoney(tx.amountCents, trip.currency)}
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

function PoolTxModal({ trip, members, mode, onClose, onSaved }) {
  const isDeposit = mode === 'deposit';
  const [memberId, setMemberId] = useState(String(trip.myMemberId || members[0]?.id || ''));
  const [amountStr, setAmountStr] = useState('');
  const [transactedAt, setTransactedAt] = useState(toLocalDateTimeInput());
  const [note, setNote] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setReceiptFile(await compressReceiptImage(file));
  }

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

        <div className="input-row two-col">
          <div className="field">
            <label htmlFor="pool-amount">Amount ({trip.currency})</label>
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

        <div className="field">
          <label htmlFor="pool-receipt">Transfer screenshot / photo (optional)</label>
          <div className="receipt-picker">
            <span style={{ fontSize: '0.85rem', color: 'var(--ink-muted)' }}>
              {receiptFile ? receiptFile.name : 'Attach proof image'}
            </span>
            <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
              Choose Photo
              <input
                id="pool-receipt"
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
            </label>
          </div>
        </div>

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
