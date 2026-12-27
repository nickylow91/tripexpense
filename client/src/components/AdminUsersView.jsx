import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { getInitials } from '../utils/format.js';
import { ArrowLeftIcon, EditIcon, PlusIcon, ShieldIcon, TrashIcon } from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';

export function AdminUsersView({ currentUser, onBack, notify }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);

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
    if (!window.confirm(`Delete user "${u.displayName}" (@${u.username})? Their trip history remains as unlinked names.`)) {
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

  return (
    <div>
      <div className="section-head">
        <div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack} style={{ marginLeft: -10, marginBottom: 4 }}>
            <ArrowLeftIcon size={16} /> Back to Trips
          </button>
          <h1>User Accounts</h1>
          <p>Create member logins and configure default Write or Read Only permissions.</p>
        </div>
        <button id="admin-add-user-btn" type="button" className="btn btn-primary" onClick={() => setShowAdd(true)}>
          <PlusIcon size={18} /> Add User
        </button>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}

      {loading ? (
        <div className="center-loader">
          <div className="spinner" />
        </div>
      ) : (
        <div className="list-card">
          {users.map((u) => (
            <div key={u.id} className="list-row">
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
                  {u.role === 'admin' ? (
                    <span className="badge badge-primary">
                      <ShieldIcon size={11} /> Admin
                    </span>
                  ) : (
                    <span className={`badge ${u.defaultAccess === 'write' ? 'badge-pool' : 'badge-amber'}`}>
                      Default: {u.defaultAccess === 'write' ? 'Write' : 'Read Only'}
                    </span>
                  )}
                  {!u.isActive && <span className="badge badge-danger">Disabled</span>}
                </div>
              </div>
              <div className="member-controls">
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
          onSaved={() => {
            setShowAdd(false);
            notify('User created');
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
    </div>
  );
}

function UserFormModal({ user, isSelf, onClose, onSaved }) {
  const isEdit = Boolean(user);
  const [username, setUsername] = useState(user?.username || '');
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(user?.role || 'user');
  const [defaultAccess, setDefaultAccess] = useState(user?.defaultAccess || 'write');
  const [isActive, setIsActive] = useState(user ? user.isActive : true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (isEdit) {
        const body = { displayName: displayName.trim(), role, defaultAccess, isActive };
        if (password) body.password = password;
        await apiFetch(`/api/admin/users/${user.id}`, { method: 'PATCH', json: body });
      } else {
        await apiFetch('/api/admin/users', {
          method: 'POST',
          json: {
            username: username.trim(),
            displayName: displayName.trim(),
            password,
            role,
            defaultAccess,
          },
        });
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalSheet title={isEdit ? `Edit @${user.username}` : 'Add New User'} onClose={onClose} id="admin-user-modal">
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
          <label htmlFor="au-password">
            {isEdit ? 'Reset password (leave blank to keep current)' : 'Password'}
          </label>
          <input
            id="au-password"
            className="input"
            type="password"
            minLength={isEdit ? 0 : 8}
            placeholder={isEdit ? 'Leave blank to keep unchanged' : 'Minimum 8 characters'}
            required={!isEdit}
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
