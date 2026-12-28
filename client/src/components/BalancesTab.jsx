import { useMemo, useState } from 'react';
import { apiFetch } from '../api.js';
import { formatDateTime, formatMoney, getInitials } from '../utils/format.js';
import {
  ArrowDownLeftIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  CameraIcon,
  CheckIcon,
  ChevronRightIcon,
  ScaleIcon,
  StarIcon,
  TrashIcon,
} from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';

export function BalancesTab({
  trip,
  members = [],
  expenses = [],
  poolTransactions = [],
  balancesData,
  canWrite,
  onReload,
  onViewReceipt,
  notify,
}) {
  const [busyKey, setBusyKey] = useState(null);
  const [savingKeyPayer, setSavingKeyPayer] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState(null);

  const memberBalances = balancesData?.members || [];
  const suggestedTransfers = balancesData?.suggestedTransfers || [];
  const settlements = balancesData?.settlements || [];
  const pool = balancesData?.pool || { balanceCents: 0 };
  const keyPayerMemberId = balancesData?.keyPayerMemberId ?? trip.keyPayerMemberId ?? null;

  const selectedMember = useMemo(
    () => memberBalances.find((m) => m.memberId === selectedMemberId) || null,
    [memberBalances, selectedMemberId]
  );

  const maxAbs = Math.max(
    1,
    ...memberBalances.map((m) => Math.abs(m.netBalanceCents))
  );

  async function handleKeyPayerChange(value) {
    setSavingKeyPayer(true);
    try {
      await apiFetch(`/api/trips/${trip.id}`, {
        method: 'PATCH',
        json: { keyPayerMemberId: value ? Number(value) : null },
      });
      notify(value ? 'Key payer updated — settlements routed to them' : 'Key payer cleared (minimal transfers mode)');
      onReload();
    } catch (err) {
      notify(err.message, true);
    } finally {
      setSavingKeyPayer(false);
    }
  }

  async function handleSettleTransfer(t, idx) {
    const key = `t-${idx}`;
    setBusyKey(key);
    try {
      if (t.kind === 'pool_refund') {
        await apiFetch(`/api/trips/${trip.id}/pool`, {
          method: 'POST',
          json: {
            memberId: t.toMemberId,
            type: 'refund',
            amountCents: t.amountCents,
            transactedAt: new Date().toISOString(),
            note: 'Pool refund settlement',
          },
        });
        notify(`Recorded pool refund to ${t.toName}`);
      } else if (t.kind === 'pool_topup') {
        await apiFetch(`/api/trips/${trip.id}/pool`, {
          method: 'POST',
          json: {
            memberId: t.fromMemberId,
            type: 'deposit',
            amountCents: t.amountCents,
            transactedAt: new Date().toISOString(),
            note: 'Pool top-up settlement',
          },
        });
        notify(`Recorded pool top-up from ${t.fromName}`);
      } else {
        await apiFetch(`/api/trips/${trip.id}/settlements`, {
          method: 'POST',
          json: {
            fromMemberId: t.fromMemberId,
            toMemberId: t.toMemberId,
            amountCents: t.amountCents,
            settledAt: new Date().toISOString(),
            note: 'Settled balance',
          },
        });
        notify(`Marked settled: ${t.fromName} → ${t.toName}`);
      }
      onReload();
    } catch (err) {
      notify(err.message, true);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteSettlement(st) {
    if (!window.confirm('Remove this recorded settlement?')) return;
    try {
      await apiFetch(`/api/trips/${trip.id}/settlements/${st.id}`, { method: 'DELETE' });
      notify('Settlement removed');
      onReload();
    } catch (err) {
      notify(err.message, true);
    }
  }

  return (
    <div>
      <div className="sub-heading" style={{ marginTop: 0 }}>
        Member Net Balances (Tap a member for deposit details)
      </div>
      <div className="list-card">
        {memberBalances.map((m) => {
          const pct = Math.min(100, Math.round((Math.abs(m.netBalanceCents) / maxAbs) * 100));
          const isPos = m.netBalanceCents > 0;
          const isNeg = m.netBalanceCents < 0;
          const isKeyPayer = keyPayerMemberId !== null && Number(keyPayerMemberId) === m.memberId;
          return (
            <button
              key={m.memberId}
              id={`balance-member-${m.memberId}`}
              type="button"
              className="balance-card balance-card-btn"
              onClick={() => setSelectedMemberId(m.memberId)}
            >
              <div className="balance-card-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <div className="avatar avatar-sm">{getInitials(m.displayName)}</div>
                  <div style={{ minWidth: 0, textAlign: 'left' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.displayName}
                      </span>
                      {isKeyPayer && (
                        <span className="badge badge-keypayer">
                          <StarIcon size={11} /> Key Payer
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <span
                    className={`amount ${isPos ? 'amount-pos' : isNeg ? 'amount-neg' : 'amount-zero'}`}
                  >
                    {formatMoney(m.netBalanceCents, trip.currency, { showSign: true })}
                  </span>
                  <span className="balance-chevron">
                    <ChevronRightIcon size={16} />
                  </span>
                </div>
              </div>
              {pct > 0 && (
                <div className="balance-bar-track">
                  <div
                    className={`balance-bar-fill ${isPos ? 'pos' : 'neg'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
              <div className="balance-meta">
                <span>Paid direct: {formatMoney(m.directPaidCents, trip.currency)}</span>
                <span>Pool net: {formatMoney(m.poolNetDepositedCents, trip.currency)}</span>
                <span>Fair share: {formatMoney(m.totalShareCents, trip.currency)}</span>
              </div>
            </button>
          );
        })}
      </div>

      {pool.balanceCents !== 0 && (
        <div className="alert alert-info" style={{ marginTop: 14 }}>
          <ScaleIcon size={18} />
          <span>
            {pool.balanceCents > 0
              ? `Shared Pool currently holds ${formatMoney(pool.balanceCents, trip.currency)} remaining cash to be refunded.`
              : `Shared Pool is overdrawn by ${formatMoney(Math.abs(pool.balanceCents), trip.currency)} and needs top-up deposits.`}
          </span>
        </div>
      )}

      {(canWrite || keyPayerMemberId) && (
        <div className="card key-payer-card" style={{ marginTop: 16 }}>
          <div className="key-payer-info">
            <div style={{ fontWeight: 700, fontSize: '0.94rem', display: 'flex', alignItems: 'center', gap: 6 }}>
              <StarIcon size={14} /> Key Payer (Main Collector)
            </div>
            <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              {keyPayerMemberId
                ? 'Everyone who owes pays back this person instead of cross-member transfers. New expenses default to them.'
                : 'Optional: pick one main payer so everyone who owes pays them back directly.'}
            </p>
          </div>
          {canWrite ? (
            <select
              id="balances-key-payer-select"
              className="select key-payer-select"
              aria-label="Select key payer"
              value={keyPayerMemberId ? String(keyPayerMemberId) : ''}
              disabled={savingKeyPayer}
              onChange={(e) => handleKeyPayerChange(e.target.value)}
            >
              <option value="">None (Minimal transfers)</option>
              {members.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.displayName}
                </option>
              ))}
            </select>
          ) : (
            <span className="badge badge-keypayer">
              {members.find((m) => m.id === Number(keyPayerMemberId))?.displayName || 'Assigned'}
            </span>
          )}
        </div>
      )}

      <div className="sub-heading">How to Settle Up</div>
      {suggestedTransfers.length === 0 ? (
        <div className="empty-state" style={{ padding: '26px 20px' }}>
          <div className="empty-state-icon" style={{ background: 'var(--pool-soft)', color: 'var(--pool)' }}>
            <CheckIcon size={24} />
          </div>
          <h3>Everyone is settled up</h3>
          <p style={{ marginBottom: 0 }}>All member balances and the shared pool are at zero.</p>
        </div>
      ) : (
        <div className="list-card">
          {suggestedTransfers.map((t, idx) => (
            <div key={`${t.kind}-${t.fromName}-${t.toName}-${idx}`} className="transfer-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                <span className={`badge ${t.fromType === 'pool' ? 'badge-pool' : 'badge-neutral'}`}>
                  {t.fromName}
                </span>
                <ArrowRightIcon size={15} />
                <span className={`badge ${t.toType === 'pool' ? 'badge-pool' : 'badge-primary'}`}>
                  {t.toName}
                </span>
                <span className="amount" style={{ marginLeft: 4 }}>
                  {formatMoney(t.amountCents, trip.currency)}
                </span>
              </div>
              {canWrite && (
                <button
                  id={`settle-transfer-btn-${idx}`}
                  type="button"
                  className="btn btn-pool btn-sm"
                  disabled={busyKey === `t-${idx}`}
                  onClick={() => handleSettleTransfer(t, idx)}
                >
                  <CheckIcon size={15} />{' '}
                  {t.kind === 'pool_refund'
                    ? 'Record Refund'
                    : t.kind === 'pool_topup'
                    ? 'Record Top-up'
                    : 'Mark Settled'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {settlements.length > 0 && (
        <>
          <div className="sub-heading">Recorded Settlements</div>
          <div className="list-card">
            {settlements.map((st) => (
              <div key={st.id} className="list-row">
                <div className="cat-icon deposit">
                  <CheckIcon size={18} />
                </div>
                <div className="row-main">
                  <div className="row-title">
                    {st.fromName} paid {st.toName}
                  </div>
                  <div className="row-sub">
                    <span>{formatDateTime(st.settledAt)}</span>
                    {st.note && <span>{st.note}</span>}
                  </div>
                </div>
                <div className="row-right" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="amount">{formatMoney(st.amountCents, trip.currency)}</span>
                  {canWrite && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      style={{ color: 'var(--danger)', minWidth: 34, minHeight: 34 }}
                      aria-label="Delete settlement"
                      onClick={() => handleDeleteSettlement(st)}
                    >
                      <TrashIcon size={15} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {selectedMember && (
        <MemberContributionModal
          member={selectedMember}
          currency={trip.currency}
          poolTransactions={poolTransactions}
          expenses={expenses}
          onClose={() => setSelectedMemberId(null)}
          onViewReceipt={onViewReceipt}
        />
      )}
    </div>
  );
}

function MemberContributionModal({
  member,
  currency,
  poolTransactions,
  expenses,
  onClose,
  onViewReceipt,
}) {
  const memberPoolTxs = useMemo(
    () =>
      poolTransactions
        .filter((tx) => tx.memberId === member.memberId)
        .sort((a, b) => new Date(b.transactedAt).getTime() - new Date(a.transactedAt).getTime()),
    [poolTransactions, member.memberId]
  );

  const memberDirectExpenses = useMemo(
    () =>
      expenses
        .filter((e) => !e.paidFromPool && e.paidByMemberId === member.memberId)
        .sort((a, b) => new Date(b.spentAt).getTime() - new Date(a.spentAt).getTime()),
    [expenses, member.memberId]
  );

  const isPos = member.netBalanceCents > 0;
  const isNeg = member.netBalanceCents < 0;

  return (
    <ModalSheet
      title={member.displayName}
      onClose={onClose}
      id="member-contribution-modal"
    >
      <div className="member-contrib-grid">
        <div className="detail-box">
          <div className="mini-stat-label">Net Balance</div>
          <div className={`mini-stat-value amount ${isPos ? 'amount-pos' : isNeg ? 'amount-neg' : 'amount-zero'}`}>
            {formatMoney(member.netBalanceCents, currency, { showSign: true })}
          </div>
        </div>
        <div className="detail-box">
          <div className="mini-stat-label">Pool Net Deposited</div>
          <div className="mini-stat-value amount amount-pos">
            {formatMoney(member.poolNetDepositedCents, currency)}
          </div>
        </div>
        <div className="detail-box">
          <div className="mini-stat-label">Paid Direct</div>
          <div className="mini-stat-value amount">
            {formatMoney(member.directPaidCents, currency)}
          </div>
        </div>
        <div className="detail-box">
          <div className="mini-stat-label">Fair Share</div>
          <div className="mini-stat-value amount">
            {formatMoney(member.totalShareCents, currency)}
          </div>
        </div>
      </div>

      <div className="sub-heading" style={{ marginTop: 4 }}>
        Pool Deposits &amp; Refunds ({memberPoolTxs.length})
      </div>
      {memberPoolTxs.length === 0 ? (
        <div className="card" style={{ padding: '12px 14px', fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
          No pool deposits or refunds recorded for {member.displayName} yet.
        </div>
      ) : (
        <div className="list-card">
          {memberPoolTxs.map((tx) => {
            const isDeposit = tx.type === 'deposit';
            return (
              <div key={tx.id} className="list-row contrib-list-item">
                <div className={`cat-icon ${isDeposit ? 'deposit' : 'refund'}`} style={{ width: 34, height: 34 }}>
                  {isDeposit ? <ArrowDownLeftIcon size={16} /> : <ArrowUpRightIcon size={16} />}
                </div>
                <div className="row-main">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`badge ${isDeposit ? 'badge-pool' : 'badge-amber'}`}>
                      {isDeposit ? 'Deposit' : 'Refund'}
                    </span>
                    {tx.note && (
                      <span style={{ fontSize: '0.84rem', color: 'var(--ink)' }}>{tx.note}</span>
                    )}
                  </div>
                  <div className="row-sub">
                    <span>{formatDateTime(tx.transactedAt)}</span>
                    {tx.receiptUrl && (
                      <button
                        type="button"
                        className="badge badge-neutral"
                        style={{ border: 'none', cursor: 'pointer' }}
                        onClick={() =>
                          onViewReceipt?.({
                            src: tx.receiptUrl,
                            title: isDeposit ? `Deposit by ${member.displayName}` : `Refund to ${member.displayName}`,
                          })
                        }
                      >
                        <CameraIcon size={11} /> Proof
                      </button>
                    )}
                  </div>
                </div>
                <div className={`amount ${isDeposit ? 'amount-pos' : 'amount-neg'}`} style={{ flexShrink: 0 }}>
                  {isDeposit ? '+' : '-'}
                  {formatMoney(tx.amountCents, currency)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {memberDirectExpenses.length > 0 && (
        <>
          <div className="sub-heading">
            Direct Expenses Paid ({memberDirectExpenses.length})
          </div>
          <div className="list-card">
            {memberDirectExpenses.map((e) => (
              <div key={e.id} className="list-row contrib-list-item">
                <div className="row-main">
                  <div className="row-title" style={{ fontSize: '0.9rem' }}>
                    {e.title}
                  </div>
                  <div className="row-sub">
                    <span>{formatDateTime(e.spentAt)}</span>
                  </div>
                </div>
                <div className="amount" style={{ flexShrink: 0 }}>
                  {formatMoney(e.amountCents, currency)}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="sheet-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </ModalSheet>
  );
}
