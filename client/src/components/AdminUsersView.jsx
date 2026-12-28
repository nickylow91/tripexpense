import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { getInitials } from '../utils/format.js';
import { autoCopyAndShareInvite } from '../utils/share.js';
import {
  ArrowLeftIcon,
  EditIcon,
  PlusIcon,
  ShareIcon,
  ShieldIcon,
  TrashIcon,
} from './Icons.jsx';
import { InviteShareModal } from './InviteShareModal.jsx';
import { ModalSheet } from './ModalSheet.jsx';

export function AdminUsersView({ currentUser, onBack, notify }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [inviteModal, setInviteModal] = useState(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/api/admin/users');
      setUsers(data.users || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  async function presentInviteShare({ name, url, tripName, note }) {
    const { copied } = await autoCopyAndShareInvite({ name, url, tripName });
    setInviteModal({ name, url, tripName, note, copied });
  }

  async function handleDelete(u) {
    if (
      !window.confirm(
        `Delete user "${u.displayName}" (@${u.username})? Their trip history remains as unlinked names.`
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      notify(`Deleted @${u.username}`);
      loadUsers();
    } catch (err) {
      notify(err.message, true);
    }
  }

  async function handleShareInvite(u) {
    try {
      const data = await apiFetch(`/api/admin/users/${u.id}/invite`, {
        method: 'POST',
        json: {},
      });
      await presentInviteShare({
        name: u.displayName,
        url: data.inviteUrl,
        note: 'Share this one-time link (valid for 7 days) so they can set their password:',
      });
      loadUsers();
    } catch (err) {
      notify(err.message, true);
    }
  }

  return (
    <div>
      <div className="section-head">
        <div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onBack}
            style={{ marginLeft: -10, marginBottom: 4 }}
          >
            <ArrowLeftIcon size={16} /> Back
          </button>
          <h1>User Management</h1>
          <p>Create accounts, replace trip guests, and share one-time invite links via phone apps.</p>
        </div>
        <button
          id="admin-add-user-btn"
          type="button"
          className="btn btn-primary"
          onClick={() => setShowAdd(true)}
        >
          <PlusIcon size={18} /> Add User
        </button>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="center-loader">
          <div className="spinner" />
        </div>
      ) : (
        <div className="list-card">
          {users.map((u) => (
            <div key={u.id} className="list-row member-row">
              <div className="avatar">{getInitials(u.displayName)}</div>
              <div className="row-main">
                <div className="row-title">
                  {u.displayName}{' '}
                  {u.id === currentUser.id && (
                    <span className="badge badge-neutral">You</span>
                  )}
                </div>
                <div className="row-sub">
                  <span>@{u.username}</span>
                  {u.email && <span style={{ overflowWrap: 'anywhere' }}>{u.email}</span>}
                  {u.role === 'admin' ? (
                    <span className="badge badge-primary">
                      <ShieldIcon size={11} /> Admin
                    </span>
                  ) : (
                    <span
                      className={`badge ${
                        u.defaultAccess === 'write' ? 'badge-pool' : 'badge-amber'
                      }`}
                    >
                      Default: {u.defaultAccess === 'write' ? 'Write' : 'Read Only'}
                    </span>
                  )}
                  {u.hasPendingInvite && (
                    <span className="badge badge-primary">Invite pending</span>
                  )}
                  {!u.isActive && <span className="badge badge-danger">Disabled</span>}
                </div>
              </div>
              <div className="member-controls">
                {u.id !== currentUser.id && u.isActive && (
                  <button
                    id={`admin-share-invite-${u.id}`}
                    type="button"
                    className="btn btn-ghost btn-icon"
                    title="Generate & share invite link"
                    aria-label={`Share invite link for ${u.displayName}`}
                    onClick={() => handleShareInvite(u)}
                  >
                    <ShareIcon size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label={`Edit ${u.displayName}`}
                  onClick={() => setEditing(u)}
                >
                  <EditIcon />
                </button>
                {u.id !== currentUser.id && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    style={{ color: 'var(--danger)' }}
                    aria-label={`Delete ${u.displayName}`}
                    onClick={() => handleDelete(u)}
                  >
                    <TrashIcon />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {showAdd && (
        <UserFormModal
          onClose={() => setShowAdd(false)}
          onSaved={async (result) => {
            setShowAdd(false);
            const replacedText =
              result?.assignedTrips?.length > 0
                ? ` & replaced guest in ${result.assignedTrips.map((t) => t.tripName).join(', ')}`
                : '';
            const tripName =
              result?.assignedTrips?.length === 1 ? result.assignedTrips[0].tripName : null;
            loadUsers();
            if (result?.inviteUrl) {
              await presentInviteShare({
                name: result.user.displayName,
                url: result.inviteUrl,
                tripName,
                note: `User created${replacedText}! Share this one-time invitation link (valid for 7 days):`,
              });
            } else {
              notify(`User created${replacedText}`);
            }
          }}
        />
      )}

      {editing && (
        <UserFormModal
          user={editing}
          isSelf={editing.id === currentUser.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            notify('User updated');
            loadUsers();
          }}
        />
      )}

      {inviteModal && (
        <InviteShareModal
          invite={inviteModal}
          onClose={() => setInviteModal(null)}
          notify={notify}
        />
      )}
    </div>
  );
}

function suggestUsernameFromName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '')
    .slice(0, 32);
}

function UserFormModal({ user, isSelf, onClose, onSaved }) {
  const isEdit = Boolean(user);
  const [username, setUsername] = useState(user?.username || '');
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(user?.role || 'user');
  const [defaultAccess, setDefaultAccess] = useState(user?.defaultAccess || 'write');
  const [isActive, setIsActive] = useState(user ? user.isActive : true);
  const [generateInvite, setGenerateInvite] = useState(true);
  const [availableGuests, setAvailableGuests] = useState([]);
  const [guestSelections, setGuestSelections] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isEdit) return;
    apiFetch('/api/admin/guest-members')
      .then((d) => setAvailableGuests(d.guests || []))
      .catch(() => {});
  }, [isEdit]);

  const selectedTripIds = new Set(
    availableGuests
      .filter((g) => Boolean(guestSelections[g.memberId]))
      .map((g) => g.tripId)
  );

  function toggleGuest(guest) {
    setGuestSelections((prev) => {
      const next = { ...prev };
      if (next[guest.memberId]) {
        delete next[guest.memberId];
        return next;
      }
      // Enforce 1 guest per trip
      for (const g of availableGuests) {
        if (g.tripId === guest.tripId && g.memberId !== guest.memberId) {
          delete next[g.memberId];
        }
      }
      next[guest.memberId] = role === 'admin' ? 'write' : defaultAccess;
      return next;
    });

    if (!guestSelections[guest.memberId]) {
      if (!displayName.trim()) setDisplayName(guest.displayName);
      if (!username.trim()) {
        const suggested = suggestUsernameFromName(guest.displayName);
        if (suggested.length >= 2) setUsername(suggested);
      }
      if (!email.trim() && guest.email) setEmail(guest.email);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      let data;
      if (isEdit) {
        const body = {
          displayName: displayName.trim(),
          email: email.trim(),
          role,
          defaultAccess,
          isActive,
        };
        if (password) body.password = password;
        data = await apiFetch(`/api/admin/users/${user.id}`, { method: 'PATCH', json: body });
      } else {
        const guestAssignments = Object.entries(guestSelections).map(([memberId, accessLevel]) => ({
          memberId: Number(memberId),
          accessLevel: role === 'admin' ? 'write' : accessLevel,
        }));
        data = await apiFetch('/api/admin/users', {
          method: 'POST',
          json: {
            username: username.trim(),
            displayName: displayName.trim(),
            email: email.trim(),
            password,
            role,
            defaultAccess,
            generateInvite: generateInvite || !password,
            guestAssignments,
          },
        });
      }
      onSaved(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const passwordOptional = !isEdit && generateInvite;

  return (
    <ModalSheet
      title={isEdit ? `Edit @${user.username}` : 'Add New User'}
      onClose={onClose}
      id="admin-user-modal"
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {error && <div className="alert alert-error">{error}</div>}

        {!isEdit && (
          <div className="field">
            <label htmlFor="au-username">Username</label>
            <input
              id="au-username"
              className="input"
              type="text"
              placeholder="e.g., alice"
              required
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
        )}

        <div className="input-row two-col">
          <div className="field">
            <label htmlFor="au-display-name">Display name</label>
            <input
              id="au-display-name"
              className="input"
              type="text"
              placeholder="e.g., Alice Tan"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="au-email">Email address (optional)</label>
            <input
              id="au-email"
              className="input"
              type="email"
              placeholder="alice@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="au-password">
            {isEdit
              ? 'Reset password (leave blank to keep current)'
              : passwordOptional
              ? 'Initial password (optional — user sets via invite link)'
              : 'Password'}
          </label>
          <input
            id="au-password"
            className="input"
            type="password"
            minLength={isEdit || passwordOptional ? 0 : 8}
            placeholder={
              isEdit
                ? 'Leave blank to keep unchanged'
                : passwordOptional
                ? 'Optional — leave blank to let user set it'
                : 'Minimum 8 characters'
            }
            required={!isEdit && !passwordOptional}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <div className="input-row two-col">
          <div className="field">
            <label htmlFor="au-role">Role</label>
            <select
              id="au-role"
              className="select"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="user">Member</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="au-access">Default access</label>
            <select
              id="au-access"
              className="select"
              value={role === 'admin' ? 'write' : defaultAccess}
              disabled={role === 'admin'}
              onChange={(e) => setDefaultAccess(e.target.value)}
            >
              <option value="write">Write (Can edit)</option>
              <option value="read">Read Only</option>
            </select>
          </div>
        </div>

        {!isEdit && availableGuests.length > 0 && (
          <div className="field" id="au-replace-guests-section">
            <span className="field-label">Replace guest member in existing trip (optional)</span>
            <div className="split-list">
              {availableGuests.map((g) => {
                const checked = Boolean(guestSelections[g.memberId]);
                const tripTaken = !checked && selectedTripIds.has(g.tripId);
                return (
                  <div
                    key={g.memberId}
                    className="split-row"
                    style={{ opacity: tripTaken ? 0.55 : 1, flexWrap: 'wrap' }}
                  >
                    <label style={{ cursor: tripTaken ? 'not-allowed' : 'pointer' }}>
                      <input
                        id={`au-guest-check-${g.memberId}`}
                        type="checkbox"
                        checked={checked}
                        disabled={tripTaken}
                        onChange={() => toggleGuest(g)}
                      />
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong>{g.displayName}</strong>
                        <span className="badge badge-neutral">{g.tripName}</span>
                        {tripTaken && (
                          <span style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>
                            1 per trip
                          </span>
                        )}
                      </span>
                    </label>
                    {checked && (
                      <select
                        id={`au-guest-access-${g.memberId}`}
                        className="select"
                        style={{ minHeight: 34, width: 'auto', padding: '4px 8px', fontSize: '0.82rem' }}
                        value={role === 'admin' ? 'write' : guestSelections[g.memberId]}
                        disabled={role === 'admin'}
                        onChange={(e) =>
                          setGuestSelections((prev) => ({ ...prev, [g.memberId]: e.target.value }))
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
            <span className="field-hint">
              Replaces the guest row in-place so all past expenses, splits, pool deposits, and balances are kept.
            </span>
          </div>
        )}

        {!isEdit && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.88rem' }}>
            <input
              id="au-gen-invite"
              type="checkbox"
              checked={generateInvite || !password}
              disabled={!password}
              onChange={(e) => setGenerateInvite(e.target.checked)}
              style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
            />
            Generate shareable invite link (auto-copies &amp; opens quick share)
          </label>
        )}

        {isEdit && !isSelf && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.92rem' }}>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              style={{ width: 18, height: 18, accentColor: 'var(--primary)' }}
            />
            Account is active (can sign in)
          </label>
        )}

        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button id="au-submit-btn" type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create User'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
