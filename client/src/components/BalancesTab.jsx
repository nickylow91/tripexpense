import { useState } from 'react';
import { apiFetch } from '../api.js';
import { formatDateTime, formatMoney, getInitials } from '../utils/format.js';
import { ArrowRightIcon, CheckIcon, ScaleIcon, TrashIcon } from './Icons.jsx';

export function BalancesTab({ trip, balancesData, canWrite, onReload, notify }) {
  const [busyKey, setBusyKey] = useState(null);

  const memberBalances = balancesData?.members || [];
  const suggestedTransfers = balancesData?.suggestedTransfers || [];
  const settlements = balancesData?.settlements || [];
  const pool = balancesData?.pool || { balanceCents: 0 };

  const maxAbs = Math.max(
    1,
    ...memberBalances.map((m) => Math.abs(m.netBalanceCents))
  );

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
        Member Net Balances
      </div>
      <div className="list-card">
        {memberBalances.map((m) => {
          const pct = Math.min(100, Math.round((Math.abs(m.netBalanceCents) / maxAbs) * 100));
          const isPos = m.netBalanceCents > 0;
          const isNeg = m.netBalanceCents < 0;
          return (
            <div key={m.memberId} className="balance-card">
              <div className="balance-card-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <div className="avatar avatar-sm">{getInitials(m.displayName)}</div>
                  <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {m.displayName}
                  </div>
                </div>
                <div
                  className={`amount ${isPos ? 'amount-pos' : isNeg ? 'amount-neg' : 'amount-zero'}`}
                >
                  {formatMoney(m.netBalanceCents, trip.currency, { showSign: true })}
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
            </div>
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
    </div>
  );
}
