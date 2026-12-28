import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { CURRENCY_OPTIONS, formatRate, getInitials } from '../utils/format.js';
import { autoCopyAndShareInvite } from '../utils/share.js';
import {
  DownloadIcon,
  EditIcon,
  GlobeIcon,
  LockIcon,
  PlusIcon,
  ShareIcon,
  StarIcon,
  TrashIcon,
  UserPlusIcon,
} from './Icons.jsx';
import { InviteShareModal } from './InviteShareModal.jsx';
import { ModalSheet } from './ModalSheet.jsx';

function suggestUsernameFromName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '')
    .slice(0, 32);
}

export function MembersTab({
  trip,
  members,
  exchangeRates = [],
  user,
  canWrite,
  onReload,
  onTripDeleted,
  notify,
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [assigningGuest, setAssigningGuest] = useState(null);
  const [showRateModal, setShowRateModal] = useState(false);
  const [editingRate, setEditingRate] = useState(null);
  const [inviteInfo, setInviteInfo] = useState(null);
  const [tripName, setTripName] = useState(trip.name);
  const [tripDesc, setTripDesc] = useState(trip.description || '');
  const [tripCurrency, setTripCurrency] = useState(trip.currency);
  const [tripKeyPayerId, setTripKeyPayerId] = useState(
    trip.keyPayerMemberId ? String(trip.keyPayerMemberId) : ''
  );
  const [savingSettings, setSavingSettings] = useState(false);

  const isAdmin = user.role === 'admin';
  const canDeleteTrip = isAdmin || trip.createdBy === user.id;

  useEffect(() => {
    setTripName(trip.name);
    setTripDesc(trip.description || '');
    setTripCurrency(trip.currency);
    setTripKeyPayerId(trip.keyPayerMemberId ? String(trip.keyPayerMemberId) : '');
  }, [trip.id, trip.name, trip.description, trip.currency, trip.keyPayerMemberId]);

  async function presentInviteShare({ name, url, note }) {
    const { copied } = await autoCopyAndShareInvite({
      name,
      url,
      tripName: trip.name,
    });
    setInviteInfo({
      name,
      url,
      tripName: trip.name,
      note,
      copied,
    });
  }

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

  async function handleShareMemberInvite(member) {
    if (!member.userId) return;
    try {
      const data = await apiFetch(`/api/admin/users/${member.userId}/invite`, {
        method: 'POST',
        json: {
          email: member.email || undefined,
          tripId: trip.id,
        },
      });
      await presentInviteShare({
        name: member.displayName,
        url: data.inviteUrl,
        note: 'Share this one-time invitation link (valid for 7 days) so they can set their password:',
      });
    } catch (err) {
      notify(err.message, true);
    }
  }

  async function handleDeleteRate(rate) {
    if (!window.confirm(`Remove fixed rate for ${rate.currency}? Existing expenses keep their recorded rate.`)) {
      return;
    }
    try {
      await apiFetch(`/api/trips/${trip.id}/rates/${rate.currency}`, { method: 'DELETE' });
      notify(`Removed ${rate.currency} fixed rate`);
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
        json: {
          name: tripName.trim(),
          description: tripDesc.trim(),
          currency: tripCurrency,
          keyPayerMemberId: tripKeyPayerId ? Number(tripKeyPayerId) : null,
        },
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
        {members.map((m) => {
          const isKeyPayer =
            trip.keyPayerMemberId !== null &&
            trip.keyPayerMemberId !== undefined &&
            Number(trip.keyPayerMemberId) === m.id;
          return (
            <div key={m.id} className="list-row member-row">
              <div className="avatar">{getInitials(m.displayName)}</div>
              <div className="row-main">
                <div className="row-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', whiteSpace: 'normal' }}>
                  <span>{m.displayName}</span>
                  {isKeyPayer && (
                    <span className="badge badge-keypayer">
                      <StarIcon size={11} /> Key Payer
                    </span>
                  )}
                </div>
                <div className="row-sub">
                  {m.username ? (
                    <span>@{m.username}</span>
                  ) : (
                    <span className="badge badge-neutral">Guest (no login)</span>
                  )}
                  {m.email && <span style={{ overflowWrap: 'anywhere' }}>{m.email}</span>}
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
                {canWrite && !m.userId && (
                  <button
                    id={`assign-guest-${m.id}`}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ minHeight: 34, padding: '0 10px', fontSize: '0.8rem' }}
                    title="Assign a login account to replace this guest"
                    onClick={() => setAssigningGuest(m)}
                  >
                    <UserPlusIcon size={14} /> Assign Account
                  </button>
                )}
                {isAdmin && m.userId && m.userId !== user.id && (
                  <button
                    id={`share-invite-member-${m.id}`}
                    type="button"
                    className="btn btn-ghost btn-icon"
                    style={{ minWidth: 36, minHeight: 36 }}
                    title="Share invite link"
                    aria-label={`Share invite link for ${m.displayName}`}
                    onClick={() => handleShareMemberInvite(m)}
                  >
                    <ShareIcon size={16} />
                  </button>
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
          );
        })}
      </div>

      {/* Fixed Exchange Rates Section */}
      <div className="section-head" style={{ marginTop: 24, marginBottom: 10 }}>
        <div>
          <h2 style={{ fontSize: '1.08rem', display: 'flex', alignItems: 'center', gap: 7 }}>
            <GlobeIcon size={18} /> Fixed Exchange Rates
          </h2>
          <p style={{ fontSize: '0.84rem' }}>
            Agreed conversion rates into trip main currency (<strong>{trip.currency}</strong>).
          </p>
        </div>
        {canWrite && (
          <button
            id="add-rate-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setEditingRate(null);
              setShowRateModal(true);
            }}
          >
            <PlusIcon size={15} /> Add Rate
          </button>
        )}
      </div>

      {exchangeRates.length === 0 ? (
        <div className="card" style={{ padding: '14px 16px', fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
          No fixed foreign currency rates saved yet. Add one here (e.g., 1 JPY = 0.0300 {trip.currency}) or when logging a foreign-currency expense.
        </div>
      ) : (
        <div className="list-card">
          {exchangeRates.map((r) => (
            <div key={r.id} className="rate-row">
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                  1 {r.currency} = <span className="mono">{formatRate(r.rateToBase)}</span> {trip.currency}
                </div>
                <div className="row-sub">
                  {r.rateToBase < 0.2 && (
                    <span>
                      100 {r.currency} = {formatRate(r.rateToBase * 100)} {trip.currency}
                    </span>
                  )}
                  {r.note && <span>{r.note}</span>}
                </div>
              </div>
              {canWrite && (
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    style={{ minWidth: 36, minHeight: 36 }}
                    aria-label={`Edit ${r.currency} rate`}
                    onClick={() => {
                      setEditingRate(r);
                      setShowRateModal(true);
                    }}
                  >
                    <EditIcon size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    style={{ color: 'var(--danger)', minWidth: 36, minHeight: 36 }}
                    aria-label={`Delete ${r.currency} rate`}
                    onClick={() => handleDeleteRate(r)}
                  >
                    <TrashIcon size={15} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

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
                  <label htmlFor="ts-currency">Main currency</label>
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
                <label htmlFor="ts-key-payer">Key payer (main collector)</label>
                <select
                  id="ts-key-payer"
                  className="select"
                  value={tripKeyPayerId}
                  onChange={(e) => setTripKeyPayerId(e.target.value)}
                >
                  <option value="">None (Minimal transfers)</option>
                  {members.map((m) => (
                    <option key={m.id} value={String(m.id)}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
                <span className="field-hint">
                  When selected, everyone who owes pays back this person instead of cross-member transfers.
                </span>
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
          isAdmin={isAdmin}
          existingMembers={members}
          onClose={() => setShowAdd(false)}
          onAdded={async (result) => {
            setShowAdd(false);
            const actionText = result?.replacedGuest
              ? `Guest replaced with ${result.member?.displayName}`
              : 'Member added';
            onReload();
            if (result?.inviteUrl) {
              await presentInviteShare({
                name: result.member?.displayName || 'Member',
                url: result.inviteUrl,
                note: `${actionText}! Share this one-time invitation link (valid for 7 days):`,
              });
            } else {
              notify(actionText);
            }
          }}
        />
      )}

      {assigningGuest && (
        <AssignGuestModal
          tripId={trip.id}
          guest={assigningGuest}
          isAdmin={isAdmin}
          existingMembers={members}
          onClose={() => setAssigningGuest(null)}
          onAssigned={async (result) => {
            const targetName = result?.member?.displayName || assigningGuest.displayName;
            setAssigningGuest(null);
            onReload();
            if (result?.inviteUrl) {
              await presentInviteShare({
                name: targetName,
                url: result.inviteUrl,
                note: `Replaced guest with ${targetName}! Share this one-time invitation link (valid for 7 days):`,
              });
            } else {
              notify(`Assigned ${targetName} to replace guest`);
            }
          }}
        />
      )}

      {showRateModal && (
        <FixedRateModal
          trip={trip}
          rate={editingRate}
          onClose={() => {
            setShowRateModal(false);
            setEditingRate(null);
          }}
          onSaved={(count) => {
            setShowRateModal(false);
            setEditingRate(null);
            notify(
              count > 0
                ? `Fixed rate saved (${count} expense${count === 1 ? '' : 's'} recalculated)`
                : 'Fixed rate saved'
            );
            onReload();
          }}
        />
      )}

      {inviteInfo && (
        <InviteShareModal
          invite={inviteInfo}
          onClose={() => setInviteInfo(null)}
          notify={notify}
        />
      )}
    </div>
  );
}

function FixedRateModal({ trip, rate, onClose, onSaved }) {
  const isEdit = Boolean(rate);
  const availableCurrencies = CURRENCY_OPTIONS.filter((c) => c !== trip.currency);
  const [currency, setCurrency] = useState(rate?.currency || availableCurrencies[0] || 'USD');
  const [rateStr, setRateStr] = useState(rate ? formatRate(rate.rateToBase) : '');
  const [note, setNote] = useState(rate?.note || '');
  const [recalculate, setRecalculate] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const numRate = Number(rateStr);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!Number.isFinite(numRate) || numRate <= 0) {
      setError('Exchange rate must be a positive number.');
      return;
    }
    setSaving(true);
    try {
      const data = await apiFetch(`/api/trips/${trip.id}/rates/${currency}`, {
        method: 'PUT',
        json: {
          rateToBase: numRate,
          note: note.trim(),
          recalculateExisting: isEdit && recalculate,
        },
      });
      onSaved(data.recalculatedCount || 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalSheet
      title={isEdit ? `Edit ${rate.currency} Rate` : 'Add Fixed Exchange Rate'}
      onClose={onClose}
      id="fixed-rate-modal"
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {error && <div className="alert alert-error">{error}</div>}

        <div className="input-row two-col">
          <div className="field">
            <label htmlFor="rate-currency">Foreign currency</label>
            <select
              id="rate-currency"
              className="select"
              disabled={isEdit}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {availableCurrencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rate-value">
              1 {currency} = ? {trip.currency}
            </label>
            <input
              id="rate-value"
              className="input mono"
              type="number"
              step="any"
              min="0.000001"
              placeholder="e.g., 0.0300"
              required
              autoFocus
              value={rateStr}
              onChange={(e) => setRateStr(e.target.value)}
            />
          </div>
        </div>

        {Number.isFinite(numRate) && numRate > 0 && (
          <div className="alert alert-info">
            <span>
              1 {currency} = {formatRate(numRate)} {trip.currency}
              {numRate < 0.2 ? ` · 100 ${currency} = ${formatRate(numRate * 100)} ${trip.currency}` : ''}
              {` · 1 ${trip.currency} = ${formatRate(1 / numRate)} ${currency}`}
            </span>
          </div>
        )}

        <div className="field">
          <label htmlFor="rate-note">Note (optional)</label>
          <input
            id="rate-note"
            className="input"
            type="text"
            placeholder="e.g., Money changer rate before departure"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        {isEdit && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.9rem' }}>
            <input
              id="rate-recalc"
              type="checkbox"
              checked={recalculate}
              onChange={(e) => setRecalculate(e.target.checked)}
              style={{ width: 18, height: 18, accentColor: 'var(--primary)' }}
            />
            Recalculate all existing {currency} expenses using this new rate
          </label>
        )}

        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button id="rate-submit-btn" type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save Fixed Rate'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}

function AddMemberModal({ tripId, isAdmin, existingMembers, onClose, onAdded }) {
  const [mode, setMode] = useState('account');
  const [directory, setDirectory] = useState([]);
  const [userId, setUserId] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [accessLevel, setAccessLevel] = useState('read');

  // Admin New Account + Invite Link fields
  const [invUsername, setInvUsername] = useState('');
  const [invDisplayName, setInvDisplayName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invPassword, setInvPassword] = useState('');
  const [invGenInvite, setInvGenInvite] = useState(true);
  const [replaceGuestId, setReplaceGuestId] = useState('');

  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const existingUserIds = new Set(existingMembers.map((m) => m.userId).filter(Boolean));
  const guestMembers = existingMembers.filter((m) => !m.userId);

  useEffect(() => {
    apiFetch('/api/users/directory')
      .then((d) => {
        const available = (d.users || []).filter((u) => !existingUserIds.has(u.id));
        setDirectory(available);
        if (available.length > 0) {
          setUserId(String(available[0].id));
          setAccessLevel(available[0].defaultAccess || 'read');
        } else {
          setMode(isAdmin ? 'invite' : 'guest');
        }
      })
      .catch(() => {});
  }, []);

  function handleSelectReplaceGuest(guestIdStr) {
    setReplaceGuestId(guestIdStr);
    if (!guestIdStr) return;
    const found = guestMembers.find((g) => String(g.id) === guestIdStr);
    if (!found) return;
    if (!invDisplayName.trim()) setInvDisplayName(found.displayName);
    if (!invUsername.trim()) {
      const suggested = suggestUsernameFromName(found.displayName);
      if (suggested.length >= 2) setInvUsername(suggested);
    }
    if (!invEmail.trim() && found.email) setInvEmail(found.email);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      let payload;
      if (mode === 'account') {
        payload = { userId: Number(userId), accessLevel };
      } else if (mode === 'invite') {
        payload = {
          createAccount: true,
          username: invUsername.trim(),
          displayName: invDisplayName.trim(),
          email: invEmail.trim(),
          password: invPassword,
          accessLevel,
          generateInvite: invGenInvite || !invPassword,
          replaceGuestMemberId: replaceGuestId ? Number(replaceGuestId) : null,
        };
      } else {
        payload = {
          displayName: guestName.trim(),
          email: guestEmail.trim(),
          accessLevel: 'read',
        };
      }
      const data = await apiFetch(`/api/trips/${tripId}/members`, { method: 'POST', json: payload });
      onAdded(data);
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
            Existing
          </button>
          {isAdmin && (
            <button
              type="button"
              className={mode === 'invite' ? 'active' : ''}
              onClick={() => setMode('invite')}
            >
              New Account
            </button>
          )}
          <button
            type="button"
            className={mode === 'guest' ? 'active' : ''}
            onClick={() => setMode('guest')}
          >
            Guest
          </button>
        </div>

        {mode === 'account' && (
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
                    {u.displayName} (@{u.username}){u.email ? ` — ${u.email}` : ''}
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
        )}

        {mode === 'invite' && (
          <>
            {guestMembers.length > 0 && (
              <div className="field">
                <label htmlFor="am-inv-replace-guest">Replace existing guest (optional)</label>
                <select
                  id="am-inv-replace-guest"
                  className="select"
                  value={replaceGuestId}
                  onChange={(e) => handleSelectReplaceGuest(e.target.value)}
                >
                  <option value="">None — add as new member</option>
                  {guestMembers.map((g) => (
                    <option key={g.id} value={String(g.id)}>
                      {g.displayName} (keeps all expenses &amp; balances)
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="input-row two-col">
              <div className="field">
                <label htmlFor="am-inv-username">Username</label>
                <input
                  id="am-inv-username"
                  className="input"
                  type="text"
                  placeholder="e.g., chloe"
                  required
                  value={invUsername}
                  onChange={(e) => setInvUsername(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="am-inv-name">Display name</label>
                <input
                  id="am-inv-name"
                  className="input"
                  type="text"
                  placeholder="e.g., Chloe Lim"
                  required
                  value={invDisplayName}
                  onChange={(e) => setInvDisplayName(e.target.value)}
                />
              </div>
            </div>
            <div className="input-row two-col">
              <div className="field">
                <label htmlFor="am-inv-email">Email address (optional)</label>
                <input
                  id="am-inv-email"
                  className="input"
                  type="email"
                  placeholder="chloe@example.com"
                  value={invEmail}
                  onChange={(e) => setInvEmail(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="am-inv-password">Password (optional)</label>
                <input
                  id="am-inv-password"
                  className="input"
                  type="password"
                  minLength={0}
                  placeholder="Optional — set via invite"
                  value={invPassword}
                  onChange={(e) => setInvPassword(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="am-inv-access">Trip access level</label>
              <select
                id="am-inv-access"
                className="select"
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value)}
              >
                <option value="write">Write (add/edit expenses, pool &amp; settlements)</option>
                <option value="read">Read Only (view ledger &amp; receipts only)</option>
              </select>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.88rem' }}>
              <input
                id="am-gen-invite"
                type="checkbox"
                checked={invGenInvite || !invPassword}
                disabled={!invPassword}
                onChange={(e) => setInvGenInvite(e.target.checked)}
                style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
              />
              Generate shareable invite link (auto-copies &amp; opens quick share)
            </label>
          </>
        )}

        {mode === 'guest' && (
          <>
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
            </div>
            <div className="field">
              <label htmlFor="am-guest-email">Email (optional)</label>
              <input
                id="am-guest-email"
                className="input"
                type="email"
                placeholder="Optional contact email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
              />
              <span className="field-hint">
                Guests can be included in expense splits without needing a login account.
              </span>
            </div>
          </>
        )}

        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button id="am-submit-btn" type="submit" className="btn btn-primary" disabled={saving}>
            {saving
              ? 'Saving…'
              : mode === 'invite'
              ? replaceGuestId
                ? 'Replace Guest & Create'
                : 'Create & Share Link'
              : 'Add Member'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}

function AssignGuestModal({ tripId, guest, isAdmin, existingMembers, onClose, onAssigned }) {
  const [mode, setMode] = useState(isAdmin ? 'create' : 'existing');
  const [directory, setDirectory] = useState([]);
  const [userId, setUserId] = useState('');
  const [username, setUsername] = useState(() => suggestUsernameFromName(guest.displayName));
  const [displayName, setDisplayName] = useState(guest.displayName || '');
  const [email, setEmail] = useState(guest.email || '');
  const [password, setPassword] = useState('');
  const [accessLevel, setAccessLevel] = useState('read');
  const [generateInvite, setGenerateInvite] = useState(true);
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
          if (!isAdmin) setAccessLevel(available[0].defaultAccess || 'read');
        }
      })
      .catch(() => {});
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      let data;
      if (mode === 'create') {
        data = await apiFetch(`/api/trips/${tripId}/members`, {
          method: 'POST',
          json: {
            createAccount: true,
            replaceGuestMemberId: guest.id,
            username: username.trim(),
            displayName: displayName.trim(),
            email: email.trim(),
            password,
            accessLevel,
            generateInvite: generateInvite || !password,
          },
        });
      } else {
        const selectedUser = directory.find((u) => String(u.id) === userId);
        data = await apiFetch(`/api/trips/${tripId}/members/${guest.id}`, {
          method: 'PATCH',
          json: {
            userId: Number(userId),
            displayName: selectedUser?.displayName || guest.displayName,
            email: selectedUser?.email || guest.email || '',
            accessLevel,
          },
        });
      }
      onAssigned(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalSheet
      title={`Assign Account — ${guest.displayName}`}
      onClose={onClose}
      id="assign-guest-modal"
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {error && <div className="alert alert-error">{error}</div>}

        <div className="alert alert-info" style={{ fontSize: '0.85rem' }}>
          <span>
            Replaces guest <strong>{guest.displayName}</strong> in-place so all existing expenses, splits, pool deposits, and balances are preserved.
          </span>
        </div>

        {isAdmin && (
          <div className="segmented">
            <button
              type="button"
              className={mode === 'create' ? 'active' : ''}
              onClick={() => setMode('create')}
            >
              Create New User
            </button>
            <button
              type="button"
              className={mode === 'existing' ? 'active' : ''}
              disabled={directory.length === 0}
              onClick={() => setMode('existing')}
            >
              Link Existing
            </button>
          </div>
        )}

        {mode === 'create' ? (
          <>
            <div className="input-row two-col">
              <div className="field">
                <label htmlFor="ag-username">Username</label>
                <input
                  id="ag-username"
                  className="input"
                  type="text"
                  placeholder="e.g., mina"
                  required
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="ag-display-name">Display name</label>
                <input
                  id="ag-display-name"
                  className="input"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
            </div>

            <div className="input-row two-col">
              <div className="field">
                <label htmlFor="ag-email">Email address (optional)</label>
                <input
                  id="ag-email"
                  className="input"
                  type="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="ag-password">
                  Password {generateInvite ? '(optional)' : ''}
                </label>
                <input
                  id="ag-password"
                  className="input"
                  type="password"
                  minLength={generateInvite ? 0 : 8}
                  placeholder={generateInvite ? 'Optional — set via invite' : 'Min 8 characters'}
                  required={!generateInvite}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="ag-access">Trip access level</label>
              <select
                id="ag-access"
                className="select"
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value)}
              >
                <option value="write">Write (add/edit expenses, pool &amp; settlements)</option>
                <option value="read">Read Only (view ledger &amp; receipts only)</option>
              </select>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.88rem' }}>
              <input
                id="ag-gen-invite"
                type="checkbox"
                checked={generateInvite || !password}
                disabled={!password}
                onChange={(e) => setGenerateInvite(e.target.checked)}
                style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
              />
              Generate shareable invite link (auto-copies &amp; opens quick share)
            </label>
          </>
        ) : directory.length === 0 ? (
          <div className="alert alert-readonly">
            No unlinked user accounts are available. Ask an admin to create a new user account.
          </div>
        ) : (
          <>
            <div className="field">
              <label htmlFor="ag-existing-user">Select existing user</label>
              <select
                id="ag-existing-user"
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
                    {u.displayName} (@{u.username}){u.email ? ` — ${u.email}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ag-existing-access">Trip access level</label>
              <select
                id="ag-existing-access"
                className="select"
                value={accessLevel}
                onChange={(e) => setAccessLevel(e.target.value)}
              >
                <option value="write">Write (add/edit expenses, pool &amp; settlements)</option>
                <option value="read">Read Only (view ledger &amp; receipts only)</option>
              </select>
            </div>
          </>
        )}

        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            id="ag-submit-btn"
            type="submit"
            className="btn btn-primary"
            disabled={saving || (mode === 'existing' && directory.length === 0)}
          >
            {saving ? 'Assigning…' : mode === 'create' ? 'Create & Assign' : 'Link Account'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
