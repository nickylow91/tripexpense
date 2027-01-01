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
  const [currencyFilter, setCurrencyFilter] = useState('all');

  const currencies =
    balancesData?.currencies?.length > 0 ? balancesData.currencies : [trip.currency];
  const byCurrency = balancesData?.byCurrency || {};
  const memberBalances = balancesData?.members || [];
  const allSuggestedTransfers = balancesData?.suggestedTransfers || [];
  const allSettlements = balancesData?.settlements || [];
  const keyPayerMemberId = balancesData?.keyPayerMemberId ?? trip.keyPayerMemberId ?? null;

  const activeFilter =
    currencyFilter !== 'all' && currencies.includes(currencyFilter) ? currencyFilter : 'all';
  const visibleCurrencies = activeFilter === 'all' ? currencies : [activeFilter];

  const suggestedTransfers = useMemo(
    () => allSuggestedTransfers.filter((t) => visibleCurrencies.includes(t.currency || trip.currency)),
    [allSuggestedTransfers, visibleCurrencies, trip.currency]
  );

  const groupedTransfers = useMemo(() => {
    const groups = new Map();
    for (const t of suggestedTransfers) {
      const cur = t.currency || trip.currency;
      if (!groups.has(cur)) groups.set(cur, []);
      groups.get(cur).push(t);
    }
    return visibleCurrencies
      .filter((cur) => groups.has(cur))
      .map((cur) => ({ currency: cur, transfers: groups.get(cur) }));
  }, [suggestedTransfers, visibleCurrencies, trip.currency]);

  const settlements = useMemo(
    () => allSettlements.filter((st) => visibleCurrencies.includes(st.currency || trip.currency)),
    [allSettlements, visibleCurrencies, trip.currency]
  );

  const selectedMember = useMemo(
    () => memberBalances.find((m) => m.memberId === selectedMemberId) || null,
    [memberBalances, selectedMemberId]
  );

  const singleCur = visibleCurrencies.length === 1 ? visibleCurrencies[0] : null;
  const maxAbsSingle = useMemo(() => {
    if (!singleCur) return 1;
    return Math.max(
      1,
      ...memberBalances.map((m) => Math.abs(m.currencies?.[singleCur]?.netBalanceCents || 0))
    );
  }, [singleCur, memberBalances]);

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

  async function handleSettleTransfer(t, key) {
    const cur = t.currency || trip.currency;
    setBusyKey(key);
    try {
      if (t.kind === 'pool_refund') {
        await apiFetch(`/api/trips/${trip.id}/pool`, {
          method: 'POST',
          json: {
            memberId: t.toMemberId,
            type: 'refund',
            currency: cur,
            amountCents: t.amountCents,
            transactedAt: new Date().toISOString(),
            note: 'Pool refund settlement',
          },
        });
        notify(`Recorded ${cur} pool refund to ${t.toName}`);
      } else if (t.kind === 'pool_topup') {
        await apiFetch(`/api/trips/${trip.id}/pool`, {
          method: 'POST',
          json: {
            memberId: t.fromMemberId,
            type: 'deposit',
            currency: cur,
            amountCents: t.amountCents,
            transactedAt: new Date().toISOString(),
            note: 'Pool top-up settlement',
          },
        });
        notify(`Recorded ${cur} pool top-up from ${t.fromName}`);
      } else {
        await apiFetch(`/api/trips/${trip.id}/settlements`, {
          method: 'POST',
          json: {
            fromMemberId: t.fromMemberId,
            toMemberId: t.toMemberId,
            currency: cur,
            amountCents: t.amountCents,
            settledAt: new Date().toISOString(),
            note: 'Settled balance',
          },
        });
        notify(`Marked settled: ${t.fromName} → ${t.toName} (${cur})`);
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

  const nonZeroPools = visibleCurrencies
    .map((cur) => ({ currency: cur, balanceCents: byCurrency[cur]?.pool?.balanceCents || 0 }))
    .filter((p) => p.balanceCents !== 0);

  let transferCounter = 0;

  return (
    <div>
      {currencies.length > 1 && (
        <div className="filter-pills" role="tablist" aria-label="Filter balances by currency" style={{ marginBottom: 12 }}>
          <button
            id="bal-currency-all"
            type="button"
            role="tab"
            aria-selected={activeFilter === 'all'}
            className={`filter-pill ${activeFilter === 'all' ? 'active' : ''}`}
            onClick={() => setCurrencyFilter('all')}
          >
            All ({currencies.join(' + ')})
          </button>
          {currencies.map((cur) => (
            <button
              key={cur}
              id={`bal-currency-${cur}`}
              type="button"
              role="tab"
              aria-selected={activeFilter === cur}
              className={`filter-pill ${activeFilter === cur ? 'active' : ''}`}
              onClick={() => setCurrencyFilter(cur)}
            >
              {cur}
            </button>
          ))}
        </div>
      )}

      <div className="sub-heading" style={{ marginTop: 0 }}>
        Member Net Balances (Tap a member for deposit details)
      </div>
      <div className="list-card">
        {memberBalances.map((m) => {
          const isKeyPayer = keyPayerMemberId !== null && Number(keyPayerMemberId) === m.memberId;

          if (singleCur) {
            const mb = m.currencies?.[singleCur] || {
              directPaidCents: 0,
              poolNetDepositedCents: 0,
              totalShareCents: 0,
              netBalanceCents: 0,
            };
            const pct = Math.min(100, Math.round((Math.abs(mb.netBalanceCents) / maxAbsSingle) * 100));
            const isPos = mb.netBalanceCents > 0;
            const isNeg = mb.netBalanceCents < 0;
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
                      {formatMoney(mb.netBalanceCents, singleCur, { showSign: true })}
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
                  <span>Paid direct: {formatMoney(mb.directPaidCents, singleCur)}</span>
                  <span>Pool net: {formatMoney(mb.poolNetDepositedCents, singleCur)}</span>
                  <span>Fair share: {formatMoney(mb.totalShareCents, singleCur)}</span>
                </div>
              </button>
            );
          }

          const activeEntries = visibleCurrencies
            .map((cur) => ({
              cur,
              mb: m.currencies?.[cur] || {
                directPaidCents: 0,
                poolNetDepositedCents: 0,
                totalShareCents: 0,
                netBalanceCents: 0,
              },
            }))
            .filter(
              ({ mb }) =>
                mb.directPaidCents !== 0 ||
                mb.poolNetDepositedCents !== 0 ||
                mb.totalShareCents !== 0 ||
                mb.netBalanceCents !== 0
            );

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
                  <div className="balance-multi-amounts">
                    {visibleCurrencies.map((cur) => {
                      const net = m.currencies?.[cur]?.netBalanceCents || 0;
                      const isPos = net > 0;
                      const isNeg = net < 0;
                      return (
                        <span
                          key={cur}
                          className={`amount ${isPos ? 'amount-pos' : isNeg ? 'amount-neg' : 'amount-zero'}`}
                        >
                          {formatMoney(net, cur, { showSign: true })}
                        </span>
                      );
                    })}
                  </div>
                  <span className="balance-chevron">
                    <ChevronRightIcon size={16} />
                  </span>
                </div>
              </div>
              {activeEntries.length > 0 && (
                <div className="balance-meta-multi">
                  {activeEntries.map(({ cur, mb }) => (
                    <div key={cur} className="balance-meta-cur-line">
                      <span className="badge badge-currency">{cur}</span>
                      <span>Paid: {formatMoney(mb.directPaidCents, cur)}</span>
                      <span>Pool: {formatMoney(mb.poolNetDepositedCents, cur)}</span>
                      <span>Share: {formatMoney(mb.totalShareCents, cur)}</span>
                    </div>
                  ))}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {nonZeroPools.map((p) => (
        <div key={p.currency} className="alert alert-info" style={{ marginTop: 12 }}>
          <ScaleIcon size={18} />
          <span>
            {p.balanceCents > 0
              ? `Shared Pool (${p.currency}) currently holds ${formatMoney(p.balanceCents, p.currency)} remaining cash to be refunded.`
              : `Shared Pool (${p.currency}) is overdrawn by ${formatMoney(Math.abs(p.balanceCents), p.currency)} and needs top-up deposits.`}
          </span>
        </div>
      ))}

      {(canWrite || keyPayerMemberId) && (
        <div className="card key-payer-card" style={{ marginTop: 16 }}>
          <div className="key-payer-info">
            <div style={{ fontWeight: 700, fontSize: '0.94rem', display: 'flex', alignItems: 'center', gap: 6 }}>
              <StarIcon size={14} /> Key Payer (Main Collector)
            </div>
            <p style={{ margin: '2px 0 0', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              {keyPayerMemberId
                ? 'Everyone who owes pays back this person in each currency instead of cross-member transfers. New expenses default to them.'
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
          <p style={{ marginBottom: 0 }}>
            {activeFilter === 'all'
              ? 'All member balances and shared pools are at zero.'
              : `All ${activeFilter} balances and pool are at zero.`}
          </p>
        </div>
      ) : (
        <div className="list-card">
          {groupedTransfers.map((group) => (
            <div key={group.currency}>
              {groupedTransfers.length > 1 && (
                <div className="transfer-group-header">{group.currency} Settlements</div>
              )}
              {group.transfers.map((t) => {
                const idx = transferCounter;
                transferCounter += 1;
                const key = `t-${idx}`;
                const cur = t.currency || trip.currency;
                return (
                  <div key={`${t.kind}-${cur}-${t.fromName}-${t.toName}-${idx}`} className="transfer-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                      <span className={`badge ${t.fromType === 'pool' ? 'badge-pool' : 'badge-neutral'}`}>
                        {t.fromName}
                      </span>
                      <ArrowRightIcon size={15} />
                      <span className={`badge ${t.toType === 'pool' ? 'badge-pool' : 'badge-primary'}`}>
                        {t.toName}
                      </span>
                      <span className="amount" style={{ marginLeft: 4 }}>
                        {formatMoney(t.amountCents, cur)}
                      </span>
                    </div>
                    {canWrite && (
                      <button
                        id={`settle-transfer-btn-${idx}`}
                        type="button"
                        className="btn btn-pool btn-sm"
                        disabled={busyKey === key}
                        onClick={() => handleSettleTransfer(t, key)}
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
                );
              })}
            </div>
          ))}
        </div>
      )}

      {settlements.length > 0 && (
        <>
          <div className="sub-heading">Recorded Settlements</div>
          <div className="list-card">
            {settlements.map((st) => {
              const cur = st.currency || trip.currency;
              return (
                <div key={st.id} className="list-row">
                  <div className="cat-icon deposit">
                    <CheckIcon size={18} />
                  </div>
                  <div className="row-main">
                    <div className="row-title">
                      {st.fromName} paid {st.toName}
                    </div>
                    <div className="row-sub">
                      {currencies.length > 1 && <span className="badge badge-currency">{cur}</span>}
                      <span>{formatDateTime(st.settledAt)}</span>
                      {st.note && <span>{st.note}</span>}
                    </div>
                  </div>
                  <div className="row-right" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="amount">{formatMoney(st.amountCents, cur)}</span>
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
              );
            })}
          </div>
        </>
      )}

      {selectedMember && (
        <MemberContributionModal
          member={selectedMember}
          currencies={visibleCurrencies}
          defaultCurrency={trip.currency}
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
  currencies,
  defaultCurrency,
  poolTransactions,
  expenses,
  onClose,
  onViewReceipt,
}) {
  const memberPoolTxs = useMemo(
    () =>
      poolTransactions
        .filter((tx) => tx.memberId === member.memberId && currencies.includes(tx.currency || defaultCurrency))
        .sort((a, b) => new Date(b.transactedAt).getTime() - new Date(a.transactedAt).getTime()),
    [poolTransactions, member.memberId, currencies, defaultCurrency]
  );

  const memberDirectExpenses = useMemo(
    () =>
      expenses
        .filter((e) => !e.paidFromPool && e.paidByMemberId === member.memberId && currencies.includes(e.currency || defaultCurrency))
        .sort((a, b) => new Date(b.spentAt).getTime() - new Date(a.spentAt).getTime()),
    [expenses, member.memberId, currencies, defaultCurrency]
  );

  return (
    <ModalSheet
      title={member.displayName}
      onClose={onClose}
      id="member-contribution-modal"
    >
      {currencies.map((cur) => {
        const mb = member.currencies?.[cur] || {
          netBalanceCents: 0,
          poolNetDepositedCents: 0,
          directPaidCents: 0,
          totalShareCents: 0,
        };
        const isPos = mb.netBalanceCents > 0;
        const isNeg = mb.netBalanceCents < 0;
        return (
          <div key={cur}>
            {currencies.length > 1 && (
              <div className="member-contrib-cur-heading">{cur}</div>
            )}
            <div className="member-contrib-grid">
              <div className="detail-box">
                <div className="mini-stat-label">Net Balance</div>
                <div className={`mini-stat-value amount ${isPos ? 'amount-pos' : isNeg ? 'amount-neg' : 'amount-zero'}`}>
                  {formatMoney(mb.netBalanceCents, cur, { showSign: true })}
                </div>
              </div>
              <div className="detail-box">
                <div className="mini-stat-label">Pool Net Deposited</div>
                <div className="mini-stat-value amount amount-pos">
                  {formatMoney(mb.poolNetDepositedCents, cur)}
                </div>
              </div>
              <div className="detail-box">
                <div className="mini-stat-label">Paid Direct</div>
                <div className="mini-stat-value amount">
                  {formatMoney(mb.directPaidCents, cur)}
                </div>
              </div>
              <div className="detail-box">
                <div className="mini-stat-label">Fair Share</div>
                <div className="mini-stat-value amount">
                  {formatMoney(mb.totalShareCents, cur)}
                </div>
              </div>
            </div>
          </div>
        );
      })}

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
            const cur = tx.currency || defaultCurrency;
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
                    {currencies.length > 1 && <span className="badge badge-currency">{cur}</span>}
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
                  {formatMoney(tx.amountCents, cur)}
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
            {memberDirectExpenses.map((e) => {
              const cur = e.currency || defaultCurrency;
              return (
                <div key={e.id} className="list-row contrib-list-item">
                  <div className="row-main">
                    <div className="row-title" style={{ fontSize: '0.9rem' }}>
                      {e.title}
                    </div>
                    <div className="row-sub">
                      {currencies.length > 1 && <span className="badge badge-currency">{cur}</span>}
                      <span>{formatDateTime(e.spentAt)}</span>
                    </div>
                  </div>
                  <div className="amount" style={{ flexShrink: 0 }}>
                    {formatMoney(e.amountCents, cur)}
                  </div>
                </div>
              );
            })}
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
