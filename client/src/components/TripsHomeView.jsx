import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { CURRENCY_OPTIONS, formatMoney } from '../utils/format.js';
import { CompassIcon, LockIcon, PlusIcon, UsersIcon } from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';

export function TripsHomeView({ user, onOpenTrip, notify }) {
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const canCreateTrip = user.role === 'admin' || user.defaultAccess === 'write';

  const loadTrips = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/api/trips');
      setTrips(data.trips || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTrips();
  }, [loadTrips]);

  return (
    <div>
      <div className="section-head">
        <div>
          <h1>Your Trips</h1>
          <p>Signed in as {user.displayName}</p>
        </div>
        {canCreateTrip && (
          <button
            id="new-trip-btn"
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreate(true)}
          >
            <PlusIcon size={18} /> New Trip
          </button>
        )}
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}

      {loading ? (
        <div className="center-loader">
          <div className="spinner" />
          <span>Loading trips…</span>
        </div>
      ) : trips.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <CompassIcon size={24} />
          </div>
          <h3>No trips yet</h3>
          <p>
            {canCreateTrip
              ? 'Create your first trip to track group spending, shared pool deposits, and receipts.'
              : 'Ask a trip admin to add you as a member of a trip.'}
          </p>
          {canCreateTrip && (
            <button type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>
              <PlusIcon size={18} /> Create First Trip
            </button>
          )}
        </div>
      ) : (
        <div className="trips-grid">
          {trips.map((trip) => {
            const s = trip.summary;
            return (
              <button
                key={trip.id}
                id={`trip-card-${trip.id}`}
                type="button"
                className="trip-card"
                onClick={() => onOpenTrip(trip.id)}
              >
                <div className="trip-card-top">
                  <div style={{ minWidth: 0 }}>
                    <h3 className="trip-card-title">{trip.name}</h3>
                    {trip.description && <p className="trip-card-desc">{trip.description}</p>}
                  </div>
                  {trip.myAccessLevel === 'read' ? (
                    <span className="badge badge-amber">
                      <LockIcon size={12} /> Read Only
                    </span>
                  ) : (
                    <span className="badge badge-primary">
                      {s.currencies?.length > 1 ? s.currencies.join(' · ') : trip.currency}
                    </span>
                  )}
                </div>

                <div className="trip-card-stats">
                  <div>
                    <div className="mini-stat-label">Total Spent</div>
                    {!s.spendingByCurrency || s.spendingByCurrency.length === 0 ? (
                      <div className="mini-stat-value amount">
                        {formatMoney(0, trip.currency)}
                      </div>
                    ) : (
                      <div>
                        <div className="mini-stat-value amount">
                          {formatMoney(
                            s.spendingByCurrency[0].totalExpenseCents,
                            s.spendingByCurrency[0].currency
                          )}
                        </div>
                        {s.spendingByCurrency.slice(1).map((item) => (
                          <div key={item.currency} className="multi-cur-extra amount">
                            + {formatMoney(item.totalExpenseCents, item.currency)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="mini-stat-label">Shared Pool</div>
                    {!s.poolByCurrency || s.poolByCurrency.length === 0 ? (
                      <div className="mini-stat-value amount amount-zero">
                        {formatMoney(0, trip.currency)}
                      </div>
                    ) : (
                      <div>
                        {s.poolByCurrency.map((item, idx) => (
                          <div
                            key={item.currency}
                            className={`${
                              idx === 0 ? 'mini-stat-value' : 'multi-cur-extra'
                            } amount ${
                              item.balanceCents > 0
                                ? 'amount-pos'
                                : item.balanceCents < 0
                                ? 'amount-neg'
                                : 'amount-zero'
                            }`}
                          >
                            {idx > 0 && item.balanceCents >= 0 ? '+ ' : ''}
                            {formatMoney(item.balanceCents, item.currency)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="trip-card-meta">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <UsersIcon size={14} /> {s.memberCount}{' '}
                    {s.memberCount === 1 ? 'member' : 'members'}
                  </span>
                  <span>
                    {s.expenseCount} {s.expenseCount === 1 ? 'expense' : 'expenses'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {showCreate && (
        <CreateTripModal
          currentUser={user}
          onClose={() => setShowCreate(false)}
          onCreated={(trip) => {
            setShowCreate(false);
            notify(`Created "${trip.name}"`);
            onOpenTrip(trip.id);
          }}
        />
      )}
    </div>
  );
}

function CreateTripModal({ currentUser, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [currency, setCurrency] = useState('MYR');
  const [directory, setDirectory] = useState([]);
  const [selectedUsers, setSelectedUsers] = useState({});
  const [guestText, setGuestText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch('/api/users/directory')
      .then((d) => setDirectory((d.users || []).filter((u) => u.id !== currentUser.id)))
      .catch(() => {});
  }, [currentUser.id]);

  function toggleUser(u) {
    setSelectedUsers((prev) => {
      const next = { ...prev };
      if (next[u.id]) {
        delete next[u.id];
      } else {
        next[u.id] = u.defaultAccess || 'write';
      }
      return next;
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const members = [
        ...Object.entries(selectedUsers).map(([userId, accessLevel]) => ({
          userId: Number(userId),
          accessLevel,
        })),
        ...guestText
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean)
          .map((displayName) => ({ displayName })),
      ];
      const data = await apiFetch('/api/trips', {
        method: 'POST',
        json: { name: name.trim(), description: description.trim(), currency, members },
      });
      onCreated(data.trip);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalSheet title="Create New Trip" onClose={onClose} id="create-trip-modal">
      <form className="form-stack" onSubmit={handleSubmit}>
        {error && <div className="alert alert-error">{error}</div>}

        <div className="field">
          <label htmlFor="trip-name-input">Trip name</label>
          <input
            id="trip-name-input"
            className="input"
            type="text"
            placeholder="e.g., Tokyo Autumn 2026"
            required
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="input-row two-col">
          <div className="field">
            <label htmlFor="trip-currency-select">Default currency</label>
            <select
              id="trip-currency-select"
              className="select"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {CURRENCY_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <span className="field-hint">
              You can log expenses and pool deposits in other currencies separately inside this trip.
            </span>
          </div>
          <div className="field">
            <label htmlFor="trip-desc-input">Description (optional)</label>
            <input
              id="trip-desc-input"
              className="input"
              type="text"
              placeholder="Dates or notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        {directory.length > 0 && (
          <div className="field">
            <span className="field-label">Add registered members</span>
            <div className="split-list">
              {directory.map((u) => {
                const checked = Boolean(selectedUsers[u.id]);
                return (
                  <div key={u.id} className="split-row">
                    <label>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUser(u)}
                      />
                      <span>
                        {u.displayName}{' '}
                        <span style={{ color: 'var(--ink-faint)', fontSize: '0.8rem' }}>
                          @{u.username}
                        </span>
                      </span>
                    </label>
                    {checked && (
                      <select
                        className="select"
                        style={{ minHeight: 34, width: 'auto', padding: '4px 8px', fontSize: '0.82rem' }}
                        value={selectedUsers[u.id]}
                        onChange={(e) =>
                          setSelectedUsers((prev) => ({ ...prev, [u.id]: e.target.value }))
                        }
                      >
                        <option value="write">Write</option>
                        <option value="read">Read Only</option>
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="field">
          <label htmlFor="trip-guests-input">Guest participants (optional, comma-separated)</label>
          <input
            id="trip-guests-input"
            className="input"
            type="text"
            placeholder="e.g., Sam, Priya"
            value={guestText}
            onChange={(e) => setGuestText(e.target.value)}
          />
          <span className="field-hint">Guests appear in expense splits without needing a login.</span>
        </div>

        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button id="create-trip-submit" type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create Trip'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
