import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './api.js';
import { AdminUsersView } from './components/AdminUsersView.jsx';
import { ChangePasswordModal } from './components/ChangePasswordModal.jsx';
import {
  ArrowLeftIcon,
  CompassIcon,
  KeyIcon,
  LogOutIcon,
  ShieldIcon,
} from './components/Icons.jsx';
import { LoginView } from './components/LoginView.jsx';
import { SetupView } from './components/SetupView.jsx';
import { TripDetailView } from './components/TripDetailView.jsx';
import { TripsHomeView } from './components/TripsHomeView.jsx';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState(null);
  const [view, setView] = useState('trips'); // 'trips' | 'trip' | 'admin'
  const [activeTripId, setActiveTripId] = useState(null);
  const [activeTripMeta, setActiveTripMeta] = useState(null);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [toast, setToast] = useState(null);

  const notify = useCallback((message, isError = false) => {
    setToast({ message, isError, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const checkAuth = useCallback(async () => {
    try {
      const data = await apiFetch('/api/auth/status');
      setNeedsSetup(Boolean(data.needsSetup));
      setUser(data.user || null);
    } catch {
      setUser(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout error
    }
    setUser(null);
    setView('trips');
    setActiveTripId(null);
    setActiveTripMeta(null);
  }

  function handleOpenTrip(id) {
    setActiveTripId(id);
    setActiveTripMeta(null);
    setView('trip');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function handleBackToTrips() {
    setActiveTripId(null);
    setActiveTripMeta(null);
    setView('trips');
  }

  const handleTripMeta = useCallback((t) => {
    setActiveTripMeta(t);
  }, []);

  if (booting) {
    return (
      <div className="center-loader" style={{ minHeight: '100dvh' }}>
        <div className="spinner" />
        <span>Loading TripExpense…</span>
      </div>
    );
  }

  if (needsSetup) {
    return (
      <SetupView
        onComplete={(newUser) => {
          setNeedsSetup(false);
          setUser(newUser);
          setView('trips');
        }}
      />
    );
  }

  if (!user) {
    return (
      <LoginView
        onLogin={(loggedUser) => {
          setUser(loggedUser);
          setView('trips');
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="top-bar-left">
            {view === 'trip' ? (
              <div className="trip-title-bar">
                <button
                  id="back-to-trips-btn"
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Back to trips"
                  onClick={handleBackToTrips}
                >
                  <ArrowLeftIcon size={20} />
                </button>
                <span className="trip-title-text">
                  {activeTripMeta?.name || 'Trip'}
                </span>
                {activeTripMeta?.currency && (
                  <span className="badge badge-primary">{activeTripMeta.currency}</span>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="brand-mark"
                onClick={handleBackToTrips}
              >
                <span className="brand-icon">
                  <CompassIcon size={18} />
                </span>
                <span>TripExpense</span>
              </button>
            )}
          </div>

          <div className="top-bar-right">
            {user.role === 'admin' && view !== 'admin' && (
              <button
                id="nav-admin-users-btn"
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setView('admin')}
                title="Manage Users"
              >
                <ShieldIcon size={17} />
                <span className="nav-label">Users</span>
              </button>
            )}
            <button
              id="nav-change-password-btn"
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Change password"
              title="Change password"
              onClick={() => setShowChangePassword(true)}
            >
              <KeyIcon size={18} />
            </button>
            <button
              id="nav-logout-btn"
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label="Sign out"
              title="Sign out"
              onClick={handleLogout}
            >
              <LogOutIcon size={18} />
            </button>
          </div>
        </div>
      </header>

      <main className={`page-main ${view === 'trip' ? 'has-bottom-nav' : ''}`}>
        {view === 'trips' && (
          <TripsHomeView user={user} onOpenTrip={handleOpenTrip} notify={notify} />
        )}
        {view === 'trip' && activeTripId && (
          <TripDetailView
            tripId={activeTripId}
            user={user}
            onBack={handleBackToTrips}
            onTripMeta={handleTripMeta}
            notify={notify}
          />
        )}
        {view === 'admin' && user.role === 'admin' && (
          <AdminUsersView
            currentUser={user}
            onBack={handleBackToTrips}
            notify={notify}
          />
        )}
      </main>

      {showChangePassword && (
        <ChangePasswordModal
          onClose={() => setShowChangePassword(false)}
          notify={notify}
        />
      )}

      {toast && (
        <div key={toast.id} className={`toast ${toast.isError ? 'error' : ''}`} role="status">
          {toast.message}
        </div>
      )}
    </div>
  );
}
