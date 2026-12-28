import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { BalancesTab } from './BalancesTab.jsx';
import { ExpensesTab } from './ExpensesTab.jsx';
import { LockIcon, ReceiptIcon, ScaleIcon, UsersIcon, WalletIcon } from './Icons.jsx';
import { MembersTab } from './MembersTab.jsx';
import { PoolTab } from './PoolTab.jsx';
import { ReceiptLightbox } from './ReceiptLightbox.jsx';

const TABS = [
  { id: 'expenses', label: 'Expenses', Icon: ReceiptIcon },
  { id: 'pool', label: 'Pool', Icon: WalletIcon },
  { id: 'balances', label: 'Balances', Icon: ScaleIcon },
  { id: 'members', label: 'Members', Icon: UsersIcon },
];

export function TripDetailView({
  tripId,
  activeTab = 'expenses',
  onTabChange,
  user,
  onBack,
  onTripMeta,
  notify,
}) {
  const [trip, setTrip] = useState(null);
  const [members, setMembers] = useState([]);
  const [exchangeRates, setExchangeRates] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [poolData, setPoolData] = useState(null);
  const [balancesData, setBalancesData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lightbox, setLightbox] = useState(null);

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [tripRes, expRes, poolRes, balRes] = await Promise.all([
        apiFetch(`/api/trips/${tripId}`),
        apiFetch(`/api/trips/${tripId}/expenses`),
        apiFetch(`/api/trips/${tripId}/pool`),
        apiFetch(`/api/trips/${tripId}/balances`),
      ]);
      setTrip(tripRes.trip);
      setMembers(tripRes.members || []);
      setExchangeRates(tripRes.exchangeRates || []);
      setExpenses(expRes.expenses || []);
      setPoolData(poolRes);
      setBalancesData(balRes);
      onTripMeta?.(tripRes.trip);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [tripId, onTripMeta]);

  useEffect(() => {
    setLoading(true);
    loadAll();
  }, [loadAll]);

  if (loading) {
    return (
      <div className="center-loader">
        <div className="spinner" />
        <span>Loading trip…</span>
      </div>
    );
  }

  if (error || !trip) {
    return (
      <div className="alert alert-error">
        <span>{error || 'Trip not found'}</span>
      </div>
    );
  }

  const canWrite = trip.myAccessLevel === 'write';
  const poolTransactions = poolData?.transactions || [];

  return (
    <div>
      {!canWrite && (
        <div className="alert alert-readonly" style={{ marginBottom: 14 }} id="readonly-banner">
          <LockIcon size={17} />
          <span>Read-only access — you can view expenses, receipts, pool history, and export CSV.</span>
        </div>
      )}

      <div className="desktop-tabs" role="tablist" aria-label="Trip sections">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            id={`tab-desktop-${id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={activeTab === id ? 'active' : ''}
            onClick={() => onTabChange?.(id)}
          >
            <Icon size={17} /> {label}
          </button>
        ))}
      </div>

      {activeTab === 'expenses' && (
        <ExpensesTab
          trip={trip}
          members={members}
          exchangeRates={exchangeRates}
          expenses={expenses}
          poolTransactions={poolTransactions}
          canWrite={canWrite}
          onReload={loadAll}
          onViewReceipt={setLightbox}
          notify={notify}
        />
      )}
      {activeTab === 'pool' && (
        <PoolTab
          trip={trip}
          members={members}
          poolData={poolData}
          canWrite={canWrite}
          onReload={loadAll}
          onViewReceipt={setLightbox}
          notify={notify}
        />
      )}
      {activeTab === 'balances' && (
        <BalancesTab
          trip={trip}
          members={members}
          expenses={expenses}
          poolTransactions={poolTransactions}
          balancesData={balancesData}
          canWrite={canWrite}
          onReload={loadAll}
          onViewReceipt={setLightbox}
          notify={notify}
        />
      )}
      {activeTab === 'members' && (
        <MembersTab
          trip={trip}
          members={members}
          exchangeRates={exchangeRates}
          user={user}
          canWrite={canWrite}
          onReload={loadAll}
          onTripDeleted={onBack}
          notify={notify}
        />
      )}

      <nav className="mobile-bottom-nav" aria-label="Trip navigation">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            id={`tab-mobile-${id}`}
            type="button"
            className={activeTab === id ? 'active' : ''}
            onClick={() => onTabChange?.(id)}
          >
            <Icon size={20} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {lightbox && (
        <ReceiptLightbox
          src={lightbox.src}
          title={lightbox.title}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
