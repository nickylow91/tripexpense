import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { CompassIcon } from './Icons.jsx';

export function AcceptInviteView({ token, onAccepted, onCancel }) {
  const [loading, setLoading] = useState(true);
  const [invitation, setInvitation] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLoading(true);
    setLoadError('');
    apiFetch(`/api/auth/invite/${encodeURIComponent(token)}`)
      .then((data) => {
        setInvitation(data.invitation);
        setDisplayName(data.invitation.displayName || '');
      })
      .catch((err) => setLoadError(err.message))
      .finally(() => setLoading(false));
  }, [token]);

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
      const data = await apiFetch(`/api/auth/invite/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        json: { password, displayName: displayName.trim() },
      });
      onAccepted(data.user);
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

        {loading ? (
          <div className="center-loader" style={{ minHeight: 160 }}>
            <div className="spinner" />
            <span>Checking invitation…</span>
          </div>
        ) : loadError ? (
          <div>
            <h2 className="auth-heading">Invitation unavailable</h2>
            <div className="alert alert-error" style={{ marginTop: 12, marginBottom: 16 }}>
              {loadError}
            </div>
            <button type="button" className="btn btn-primary btn-block" onClick={onCancel}>
              Go to Sign In
            </button>
          </div>
        ) : (
          <>
            <h2 className="auth-heading">Accept your invitation</h2>
            <p className="auth-subtitle">
              {invitation.tripName
                ? `You're invited to join "${invitation.tripName}". Set your password to get started.`
                : 'Set your password to activate your TripExpense account.'}
            </p>

            <div
              style={{
                background: 'var(--bg)',
                borderRadius: 'var(--radius-md)',
                padding: '10px 13px',
                marginBottom: 16,
                fontSize: '0.88rem',
              }}
            >
              <div>
                <strong>Username:</strong> {invitation.username}
              </div>
              {invitation.email && (
                <div style={{ color: 'var(--ink-muted)', marginTop: 2 }}>{invitation.email}</div>
              )}
            </div>

            <form className="form-stack" onSubmit={handleSubmit}>
              {error && <div className="alert alert-error">{error}</div>}

              <div className="field">
                <label htmlFor="inv-display-name">Display name</label>
                <input
                  id="inv-display-name"
                  className="input"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="inv-password">Create password</label>
                <input
                  id="inv-password"
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  placeholder="Minimum 8 characters"
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="inv-confirm">Confirm password</label>
                <input
                  id="inv-confirm"
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  placeholder="Re-enter your password"
                  required
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </div>

              <button
                id="inv-submit-btn"
                type="submit"
                className="btn btn-primary btn-block"
                disabled={submitting}
              >
                {submitting ? 'Activating…' : 'Set Password & Sign In'}
              </button>
              <button type="button" className="btn btn-ghost btn-block btn-sm" onClick={onCancel}>
                Back to Sign In
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
