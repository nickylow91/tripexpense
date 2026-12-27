import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { CURRENCY_OPTIONS, getInitials } from '../utils/format.js';
import { DownloadIcon, LockIcon, PlusIcon, TrashIcon } from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';

export function MembersTab({
  trip,
  members,
  user,
  canWrite,
  onReload,
  onTripDeleted,
  notify,
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [tripName, setTripName] = useState(trip.name);
  const [tripDesc, setTripDesc] = useState(trip.description || '');
  const [tripCurrency, setTripCurrency] = useState(trip.currency);
  const [savingSettings, setSavingSettings] = useState(false);

  const canDeleteTrip = user.role === 'admin' || trip.createdBy === user.id;

  useEffect(() => {
    setTripName(trip.name);
    setTripDesc(trip.description || '');
    setTripCurrency(trip.currency);
  }, [trip.id, trip.name, trip.description, trip.currency]);

  async function handleAccessChange(member, nextAccess) {
    try {
      await apiFetch(`/api/trips/${trip.id}/members/${member.id}`, {
        method: 'PATCH',
        json: { accessLevel: nextAccess },
      });
      notify(`${member.displayName} is now ${nextAccess === 'write' ? 'Write' : 'Read Only'}`);
      onReload();
    } catch (err) {
      notify(err.message, true);
    }
  }

  async function handleRemoveMember(member) {
    if (!window.confirm(`Remove "${member.displayName}" from this trip?`)) return;
    try {
      await apiFetch(`/api/trips/${trip.id}/members/${member.id}`, { method: 'DELETE' });
      notify(`Removed ${member.displayName}`);
      onReload();
    } catch (err) {
      notify(err.message, true);
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await apiFetch(`/api/trips/${trip.id}`, {
        method: 'PATCH',
        json: { name: tripName.trim(), description: tripDesc.trim(), currency: tripCurrency },
      });
      notify('Trip settings saved');
      onReload();
    } catch (err) {
      notify(err.message, true);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleDeleteTrip() {
    if (
      !window.confirm(
        `Delete "${trip.name}" and ALL its expenses, pool records, and receipt photos? This cannot be undone.`
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/api/trips/${trip.id}`, { method: 'DELETE' });
      notify(`Deleted "${trip.name}"`);
      onTripDeleted();
    } catch (err) {
      notify(err.message, true);
    }
  }

  return (
    <div>
      <div className="section-head">
        <div>
          <h2>Trip Members</h2>
          <p>Control who can view only or add/edit expenses in this trip.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a
            id="export-csv-btn"
            href={`/api/trips/${trip.id}/export.csv`}
            className="btn btn-secondary btn-sm"
            download
          >
            <DownloadIcon size={16} /> Export CSV
          </a>
          {canWrite && (
            <button
              id="add-member-btn"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setShowAdd(true)}
            >
              <PlusIcon size={16} /> Add Member
            </button>
          )}
        </div>
      </div>

      <div className="list-card">
        {members.map((m) => (
          <div key={m.id} className="list-row">
            <div className="avatar">{getInitials(m.displayName)}</div>
            <div className="row-main">
              <div className="row-title">{m.displayName}</div>
              <div className="row-sub">
                {m.username ? (
                  <span>@{m.username}</span>
                ) : (
                  <span className="badge badge-neutral">Guest (no login)</span>
                )}
              </div>
            </div>
            <div className="member-controls">
              {canWrite && m.userId ? (
                <select
                  id={`member-access-${m.id}`}
                  className="select"
                  aria-label={`Access level for ${m.displayName}`}
                  value={m.accessLevel}
                  onChange={(e) => handleAccessChange(m, e.target.value)}
                >
                  <option value="write">Write</option>
                  <option value="read">Read Only</option>
                </select>
              ) : (
                <span className={`badge ${m.accessLevel === 'write' ? 'badge-pool' : 'badge-amber'}`}>
                  {m.accessLevel === 'read' && <LockIcon size={11} />}
                  {m.accessLevel === 'write' ? 'Write' : 'Read Only'}
                </span>
              )}
              {canWrite && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  style={{ color: 'var(--danger)', minWidth: 36, minHeight: 36 }}
                  aria-label={`Remove ${m.displayName}`}
                  onClick={() => handleRemoveMember(m)}
                >
                  <TrashIcon size={16} />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {canWrite && (
        <>
          <div className="sub-heading">Trip Settings</div>
          <div className="card">
            <form className="form-stack" onSubmit={handleSaveSettings}>
              <div className="input-row two-col">
                <div className="field">
                  <label htmlFor="ts-name">Trip name</label>
                  <input
                    id="ts-name"
                    className="input"
                    type="text"
                    required
                    value={tripName}
                    onChange={(e) => setTripName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ts-currency">Currency</label>
                  <select
                    id="ts-currency"
                    className="select"
                    value={tripCurrency}
                    onChange={(e) => setTripCurrency(e.target.value)}
                  >
                    {CURRENCY_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="ts-desc">Description</label>
                <input
                  id="ts-desc"
                  className="input"
                  type="text"
                  value={tripDesc}
                  onChange={(e) => setTripDesc(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                {canDeleteTrip ? (
                  <button type="button" className="btn btn-danger-soft" onClick={handleDeleteTrip}>
                    <TrashIcon size={16} /> Delete Trip
                  </button>
                ) : (
                  <span />
                )}
                <button type="submit" className="btn btn-primary" disabled={savingSettings}>
                  {savingSettings ? 'Saving…' : 'Save Settings'}
                </button>
              </div>
            </form>
          </div>
        </>
      )}

      {showAdd && (
        <AddMemberModal
          tripId={trip.id}
          existingMembers={members}
          onClose={() => setShowAdd(false)}
          onAdded={() => {
            setShowAdd(false);
            notify('Member added');
            onReload();
          }}
        />
      )}
    </div>
  );
}

function AddMemberModal({ tripId, existingMembers, onClose, onAdded }) {
  const [mode, setMode] = useState('account');
  const [directory, setDirectory] = useState([]);
  const [userId, setUserId] = useState('');
  const [guestName, setGuestName] = useState('');
  const [accessLevel, setAccessLevel] = useState('read');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const existingUserIds = new Set(existingMembers.map((m) => m.userId).filter(Boolean));

  useEffect(() => {
    apiFetch('/api/users/directory')
      .then((d) => {
        const available = (d.users || []).filter((u) => !existingUserIds.has(u.id));
        setDirectory(available);
        if (available.length > 0) {
          setUserId(String(available[0].id));
          setAccessLevel(available[0].defaultAccess || 'read');
        } else {
          setMode('guest');
        }
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload =
        mode === 'account'
          ? { userId: Number(userId), accessLevel }
          : { displayName: guestName.trim(), accessLevel: 'read' };
      await apiFetch(`/api/trips/${tripId}/members`, { method: 'POST', json: payload });
      onAdded();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalSheet title="Add Trip Member" onClose={onClose} id="add-member-modal">
      <form className="form-stack" onSubmit={handleSubmit}>
        {error && <div className="alert alert-error">{error}</div>}

        <div className="segmented">
          <button
            type="button"
            className={mode === 'account' ? 'active' : ''}
            onClick={() => setMode('account')}
            disabled={directory.length === 0}
          >
            Existing User
          </button>
          <button
            type="button"
            className={mode === 'guest' ? 'active' : ''}
            onClick={() => setMode('guest')}
          >
            Guest (No Login)
          </button>
        </div>

        {mode === 'account' ? (
          <>
            <div className="field">
              <label htmlFor="am-user">Select user account</label>
              <select
                id="am-user"
                className="select"
                value={userId}
                onChange={(e) => {
                  const val = e.target.value;
                  setUserId(val);
                  const found = directory.find((u) => String(u.id) === val);
                  if (found) setAccessLevel(found.defaultAccess || 'read');
                }}
              >
                {directory.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.displayName} (@{u.username})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="am-access">Trip access level</label>
              <select
                id="am-access"
                className="select"
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value)}
              >
                <option value="write">Write (add/edit expenses, pool &amp; settlements)</option>
                <option value="read">Read Only (view ledger &amp; receipts only)</option>
              </select>
            </div>
          </>
        ) : (
          <div className="field">
            <label htmlFor="am-guest-name">Guest name</label>
            <input
              id="am-guest-name"
              className="input"
              type="text"
              placeholder="e.g., Uncle Lim"
              required
              autoFocus
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
            />
            <span className="field-hint">
              Guests can be included in expense splits without needing a login account.
            </span>
          </div>
        )}

        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button id="am-submit-btn" type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Adding…' : 'Add Member'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
