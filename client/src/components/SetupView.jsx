import { useState } from 'react';
import { apiFetch } from '../api.js';
import { CompassIcon } from './Icons.jsx';

export function SetupView({ onComplete }) {
  const [username, setUsername] = useState('admin');
  const [displayName, setDisplayName] = useState('Administrator');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const data = await apiFetch('/api/auth/setup', {
        method: 'POST',
        json: { username: username.trim(), displayName: displayName.trim(), password },
      });
      onComplete(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-icon">
            <CompassIcon size={22} />
          </div>
          <h1>TripExpense</h1>
        </div>

        <h2 className="auth-heading">Set up administrator account</h2>
        <p className="auth-subtitle">
          Welcome! Create your admin password to lock and manage your group travel ledger.
        </p>

        <form className="form-stack" onSubmit={handleSubmit}>
          {error && <div className="alert alert-error">{error}</div>}

          <div className="field">
            <label htmlFor="setup-username">Admin username</label>
            <input
              id="setup-username"
              className="input"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="setup-display-name">Display name</label>
            <input
              id="setup-display-name"
              className="input"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="setup-password">Admin password</label>
            <input
              id="setup-password"
              className="input"
              type="password"
              autoComplete="new-password"
              minLength={8}
              placeholder="Minimum 8 characters"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="setup-confirm">Confirm password</label>
            <input
              id="setup-confirm"
              className="input"
              type="password"
              autoComplete="new-password"
              minLength={8}
              placeholder="Re-enter admin password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>

          <button
            id="setup-submit-btn"
            type="submit"
            className="btn btn-primary btn-block"
            disabled={submitting}
          >
            {submitting ? 'Setting up…' : 'Create Admin & Start'}
          </button>
        </form>
      </div>
    </div>
  );
}
