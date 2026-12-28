import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { getInitials } from '../utils/format.js';
import {
  ArrowLeftIcon,
  CopyIcon,
  EditIcon,
  LinkIcon,
  MailIcon,
  PlusIcon,
  SendIcon,
  SettingsIcon,
  ShieldIcon,
  TrashIcon,
  UsersIcon,
} from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';

export function AdminUsersView({ currentUser, onBack, notify }) {
  const [adminTab, setAdminTab] = useState('users'); // 'users' | 'smtp'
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

  async function handleInviteAction(u, sendEmail) {
    try {
      const data = await apiFetch(`/api/admin/users/${u.id}/invite`, {
        method: 'POST',
        json: { sendEmail },
      });
      if (data.inviteSent) {
        notify(`Invitation email sent to ${data.sentTo}`);
      } else {
        setInviteModal({
          name: u.displayName,
          url: data.inviteUrl,
          note: 'Share this one-time link (valid for 7 days) so they can set their password:',
        });
      }
      loadUsers();
    } catch (err) {
      if (err.data?.inviteUrl) {
        setInviteModal({
          name: u.displayName,
          url: err.data.inviteUrl,
          note: `Email failed (${err.message}). You can still share this link directly:`,
        });
      } else {
        notify(err.message, true);
      }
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
            <ArrowLeftIcon size={16} /> Back to Trips
          </button>
          <h1>Administration</h1>
          <p>Manage member accounts, email invitations, and SMTP server settings.</p>
        </div>
        {adminTab === 'users' && (
          <button
            id="admin-add-user-btn"
            type="button"
            className="btn btn-primary"
            onClick={() => setShowAdd(true)}
          >
            <PlusIcon size={18} /> Add User
          </button>
        )}
      </div>

      <div className="admin-tabs" role="tablist" aria-label="Admin sections">
        <button
          id="admin-tab-users"
          type="button"
          role="tab"
          aria-selected={adminTab === 'users'}
          className={adminTab === 'users' ? 'active' : ''}
          onClick={() => setAdminTab('users')}
        >
          <UsersIcon size={17} /> Users
        </button>
        <button
          id="admin-tab-smtp"
          type="button"
          role="tab"
          aria-selected={adminTab === 'smtp'}
          className={adminTab === 'smtp' ? 'active' : ''}
          onClick={() => setAdminTab('smtp')}
        >
          <SettingsIcon size={17} /> SMTP Email
        </button>
      </div>

      {adminTab === 'users' ? (
        <>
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
                      <>
                        {u.email && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            title={`Send invite email to ${u.email}`}
                            aria-label={`Send invite email to ${u.displayName}`}
                            onClick={() => handleInviteAction(u, true)}
                          >
                            <MailIcon size={16} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          title="Generate invite link"
                          aria-label={`Generate invite link for ${u.displayName}`}
                          onClick={() => handleInviteAction(u, false)}
                        >
                          <LinkIcon size={16} />
                        </button>
                      </>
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
        </>
      ) : (
        <SmtpSettingsPanel notify={notify} />
      )}

      {showAdd && (
        <UserFormModal
          onClose={() => setShowAdd(false)}
          onSaved={(result) => {
            setShowAdd(false);
            const replacedText =
              result?.assignedTrips?.length > 0
                ? ` & replaced guest in ${result.assignedTrips.map((t) => t.tripName).join(', ')}`
                : '';
            if (result?.inviteUrl && !result.inviteSent) {
              setInviteModal({
                name: result.user.displayName,
                url: result.inviteUrl,
                note: result.inviteError
                  ? `User created${replacedText}! Email could not be sent (${result.inviteError}). Share this link directly:`
                  : `User created${replacedText}! Share this one-time invitation link (valid for 7 days):`,
              });
            } else if (result?.inviteSent) {
              notify(`User created${replacedText} & invite sent to ${result.user.email}`);
            } else {
              notify(`User created${replacedText}`);
            }
            loadUsers();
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
        <ModalSheet
          title={`Invite Link — ${inviteModal.name}`}
          onClose={() => setInviteModal(null)}
          id="admin-invite-link-modal"
        >
          <div className="invite-link-box">
            <span style={{ fontSize: '0.88rem' }}>{inviteModal.note}</span>
            <div className="invite-link-url" id="generated-invite-url">
              {inviteModal.url}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                navigator.clipboard?.writeText(inviteModal.url);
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
  const [sendInvite, setSendInvite] = useState(false);
  const [generateInvite, setGenerateInvite] = useState(false);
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
            sendInvite,
            generateInvite: generateInvite || sendInvite,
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

  const passwordOptional = !isEdit && (sendInvite || generateInvite);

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
            <label htmlFor="au-email">Email address {sendInvite ? '' : '(optional)'}</label>
            <input
              id="au-email"
              className="input"
              type="email"
              placeholder="alice@example.com"
              required={sendInvite}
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
              ? 'Initial password (optional — user sets via invite)'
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.88rem' }}>
              <input
                id="au-send-invite"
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
                id="au-gen-invite"
                type="checkbox"
                checked={generateInvite || sendInvite}
                disabled={sendInvite}
                onChange={(e) => setGenerateInvite(e.target.checked)}
                style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
              />
              Generate copyable invite link (lets user set their own password)
            </label>
          </div>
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

function SmtpSettingsPanel({ notify }) {
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('587');
  const [secure, setSecure] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [hasPassword, setHasPassword] = useState(false);
  const [clearPassword, setClearPassword] = useState(false);
  const [fromName, setFromName] = useState('TripExpense');
  const [fromEmail, setFromEmail] = useState('');
  const [appBaseUrl, setAppBaseUrl] = useState('');
  const [testTo, setTestTo] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/api/admin/smtp')
      .then((data) => {
        const s = data.smtp;
        setEnabled(Boolean(s.enabled));
        setHost(s.host || '');
        setPort(String(s.port || 587));
        setSecure(Boolean(s.secure));
        setUsername(s.username || '');
        setHasPassword(Boolean(s.hasPassword));
        setFromName(s.fromName || 'TripExpense');
        setFromEmail(s.fromEmail || '');
        setAppBaseUrl(s.appBaseUrl || '');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const data = await apiFetch('/api/admin/smtp', {
        method: 'PUT',
        json: {
          enabled,
          host: host.trim(),
          port: Number(port),
          secure,
          username: username.trim(),
          password,
          clearPassword,
          fromName: fromName.trim(),
          fromEmail: fromEmail.trim(),
          appBaseUrl: appBaseUrl.trim(),
        },
      });
      setHasPassword(Boolean(data.smtp.hasPassword));
      setPassword('');
      setClearPassword(false);
      notify('SMTP settings saved');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest(e) {
    e.preventDefault();
    setError('');
    setTesting(true);
    try {
      await apiFetch('/api/admin/smtp/test', {
        method: 'POST',
        json: { to: testTo.trim() },
      });
      notify(`Test email sent to ${testTo.trim()}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return (
      <div className="center-loader" style={{ minHeight: 200 }}>
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <form className="form-stack" onSubmit={handleSave}>
          {error && <div className="alert alert-error">{error}</div>}

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontWeight: 600 }}>
            <input
              id="smtp-enabled"
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              style={{ width: 19, height: 19, accentColor: 'var(--primary)' }}
            />
            Enable SMTP email invitations
          </label>

          <div className="input-row two-col">
            <div className="field">
              <label htmlFor="smtp-host">SMTP host</label>
              <input
                id="smtp-host"
                className="input"
                type="text"
                placeholder="smtp.gmail.com"
                value={host}
                onChange={(e) => setHost(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-port">Port</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  id="smtp-port"
                  className="input mono"
                  type="number"
                  min="1"
                  max="65535"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ minHeight: 46 }}
                  onClick={() => {
                    setPort('587');
                    setSecure(false);
                  }}
                >
                  587
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ minHeight: 46 }}
                  onClick={() => {
                    setPort('465');
                    setSecure(true);
                  }}
                >
                  465
                </button>
              </div>
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: '0.9rem' }}>
            <input
              id="smtp-secure"
              type="checkbox"
              checked={secure}
              onChange={(e) => setSecure(e.target.checked)}
              style={{ width: 17, height: 17, accentColor: 'var(--primary)' }}
            />
            Use implicit SSL/TLS (typically port 465; leave unchecked for STARTTLS on 587)
          </label>

          <div className="input-row two-col">
            <div className="field">
              <label htmlFor="smtp-username">SMTP username</label>
              <input
                id="smtp-username"
                className="input"
                type="text"
                autoComplete="off"
                placeholder="you@gmail.com"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-password">
                SMTP password / app password{' '}
                {hasPassword && !clearPassword && (
                  <span className="badge badge-pool" style={{ marginLeft: 4 }}>
                    Saved
                  </span>
                )}
              </label>
              <input
                id="smtp-password"
                className="input"
                type="password"
                autoComplete="new-password"
                placeholder={hasPassword ? 'Leave blank to keep saved' : 'Enter password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (e.target.value) setClearPassword(false);
                }}
              />
              {hasPassword && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '0.8rem', color: 'var(--ink-muted)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={clearPassword}
                    onChange={(e) => setClearPassword(e.target.checked)}
                  />
                  Clear saved password
                </label>
              )}
            </div>
          </div>

          <div className="input-row two-col">
            <div className="field">
              <label htmlFor="smtp-from-name">From name</label>
              <input
                id="smtp-from-name"
                className="input"
                type="text"
                placeholder="TripExpense"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="smtp-from-email">From email</label>
              <input
                id="smtp-from-email"
                className="input"
                type="email"
                placeholder="noreply@example.com"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="smtp-base-url">Web App Base URL (used inside invite links)</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="smtp-base-url"
                className="input"
                type="url"
                placeholder="http://192.168.1.50:4000"
                value={appBaseUrl}
                onChange={(e) => setAppBaseUrl(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ minHeight: 46 }}
                onClick={() => setAppBaseUrl(window.location.origin)}
              >
                Use Current
              </button>
            </div>
            <span className="field-hint">
              Passwords are encrypted at rest with AES-256-GCM inside your persistent <code>/data</code> volume.
            </span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button id="smtp-save-btn" type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save SMTP Settings'}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <form className="form-stack" onSubmit={handleTest}>
          <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>Send Test Email</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              id="smtp-test-to"
              className="input"
              style={{ flex: 1, minWidth: 200 }}
              type="email"
              placeholder="recipient@example.com"
              required
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
            />
            <button
              id="smtp-test-btn"
              type="submit"
              className="btn btn-secondary"
              disabled={testing || !enabled}
            >
              <SendIcon size={16} /> {testing ? 'Sending…' : 'Send Test'}
            </button>
          </div>
          {!enabled && (
            <span className="field-hint">Enable and save SMTP settings above before sending a test email.</span>
          )}
        </form>
      </div>
    </div>
  );
}
