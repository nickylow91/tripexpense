import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { CURRENCY_OPTIONS, formatRate, getInitials } from '../utils/format.js';
import {
  CopyIcon,
  DownloadIcon,
  EditIcon,
  GlobeIcon,
  LockIcon,
  MailIcon,
  PlusIcon,
  TrashIcon,
  UserPlusIcon,
} from './Icons.jsx';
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
  const [savingSettings, setSavingSettings] = useState(false);

  const isAdmin = user.role === 'admin';
  const canDeleteTrip = isAdmin || trip.createdBy === user.id;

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

  async function handleSendMemberInvite(member) {
    if (!member.userId) return;
    try {
      const data = await apiFetch(`/api/admin/users/${member.userId}/invite`, {
        method: 'POST',
        json: {
          email: member.email || undefined,
          tripId: trip.id,
          sendEmail: Boolean(member.email),
        },
      });
      if (data.inviteSent) {
        notify(`Invitation sent to ${data.sentTo}`);
      } else {
        setInviteInfo({
          name: member.displayName,
          url: data.inviteUrl,
          note: 'Share this link directly with the member (valid for 7 days):',
        });
      }
    } catch (err) {
      if (err.data?.inviteUrl) {
        setInviteInfo({
          name: member.displayName,
          url: err.data.inviteUrl,
          note: `Email failed (${err.message}). Copy and share this link directly:`,
        });
      } else {
        notify(err.message, true);
      }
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
          <div key={m.id} className="list-row member-row">
            <div className="avatar">{getInitials(m.displayName)}</div>
            <div className="row-main">
              <div className="row-title">{m.displayName}</div>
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
                  type="button"
                  className="btn btn-ghost btn-icon"
                  style={{ minWidth: 36, minHeight: 36 }}
                  title={m.email ? 'Send invite email' : 'Get invite link'}
                  aria-label={`Invite ${m.displayName}`}
                  onClick={() => handleSendMemberInvite(m)}
                >
                  <MailIcon size={16} />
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
        ))}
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
          onAdded={(result) => {
            setShowAdd(false);
            const actionText = result?.replacedGuest
              ? `Guest replaced with ${result.member?.displayName}`
              : 'Member added';
            if (result?.inviteUrl && !result.inviteSent) {
              setInviteInfo({
                name: result.member?.displayName || 'Member',
                url: result.inviteUrl,
                note: result.inviteError
                  ? `${actionText}! Email could not be sent (${result.inviteError}). Share this link directly:`
                  : `${actionText}! Share this one-time invitation link (valid for 7 days):`,
              });
            } else if (result?.inviteSent) {
              notify(`${actionText} & invited by email`);
            } else {
              notify(actionText);
            }
            onReload();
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
          onAssigned={(result) => {
            setAssigningGuest(null);
            const targetName = result?.member?.displayName || assigningGuest.displayName;
            if (result?.inviteUrl && !result.inviteSent) {
              setInviteInfo({
                name: targetName,
                url: result.inviteUrl,
                note: result.inviteError
                  ? `Replaced guest with ${targetName}! Email could not be sent (${result.inviteError}). Share this link directly:`
                  : `Replaced guest with ${targetName}! Share this one-time invitation link (valid for 7 days):`,
              });
            } else if (result?.inviteSent) {
              notify(`Replaced guest with ${targetName} & sent invite email`);
            } else {
              notify(`Assigned ${targetName} to replace guest`);
            }
            onReload();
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
        <ModalSheet
          title={`Invite Link — ${inviteInfo.name}`}
          onClose={() => setInviteInfo(null)}
          id="member-invite-link-modal"
        >
          <div className="invite-link-box">
            <span style={{ fontSize: '0.88rem' }}>{inviteInfo.note}</span>
            <div className="invite-link-url">{inviteInfo.url}</div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                navigator.clipboard?.writeText(inviteInfo.url);
                notify('Invite link copied');
              }}
            >
              <CopyIcon size={15} /> Copy Invite Link
            </button>
          </div>
        </ModalSheet>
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

  // Admin Invite-by-Email fields
  const [invUsername, setInvUsername] = useState('');
  const [invDisplayName, setInvDisplayName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invPassword, setInvPassword] = useState('');
  const [invSendEmail, setInvSendEmail] = useState(true);
  const [invGenInvite, setInvGenInvite] = useState(false);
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
          sendInvite: invSendEmail,
          generateInvite: invGenInvite || invSendEmail || !invPassword,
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
              Invite Email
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
                <label htmlFor="am-inv-email">
                  Email address {invSendEmail ? '' : '(optional)'}
                </label>
                <input
                  id="am-inv-email"
                  className="input"
                  type="email"
                  placeholder="chloe@example.com"
                  required={invSendEmail}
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  type="checkbox"
                  checked={invSendEmail}
                  onChange={(e) => {
                    setInvSendEmail(e.target.checked);
                    if (e.target.checked) setInvGenInvite(true);
                  }}
                  style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
                />
                Send invitation email now (via SMTP settings)
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  type="checkbox"
                  checked={invGenInvite || invSendEmail || !invPassword}
                  disabled={invSendEmail || !invPassword}
                  onChange={(e) => setInvGenInvite(e.target.checked)}
                  style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
                />
                Generate copyable invite link
              </label>
            </div>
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
                : 'Create & Invite'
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
  const [sendInvite, setSendInvite] = useState(false);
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
            sendInvite,
            generateInvite: generateInvite || sendInvite || !password,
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
                <label htmlFor="ag-email">
                  Email address {sendInvite ? '' : '(optional)'}
                </label>
                <input
                  id="ag-email"
                  className="input"
                  type="email"
                  placeholder="name@example.com"
                  required={sendInvite}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="ag-password">
                  Password {sendInvite || generateInvite ? '(optional)' : ''}
                </label>
                <input
                  id="ag-password"
                  className="input"
                  type="password"
                  minLength={sendInvite || generateInvite ? 0 : 8}
                  placeholder={sendInvite || generateInvite ? 'Optional — set via invite' : 'Min 8 characters'}
                  required={!sendInvite && !generateInvite}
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

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  id="ag-send-invite"
                  type="checkbox"
                  checked={sendInvite}
                  onChange={(e) => {
                    setSendInvite(e.target.checked);
                    if (e.target.checked) setGenerateInvite(true);
                  }}
                  style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
                />
                Send invitation email via SMTP
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  id="ag-gen-invite"
                  type="checkbox"
                  checked={generateInvite || sendInvite || !password}
                  disabled={sendInvite || !password}
                  onChange={(e) => setGenerateInvite(e.target.checked)}
                  style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
                />
                Generate copyable invite link
              </label>
            </div>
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
