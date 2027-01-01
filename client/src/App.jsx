import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './api.js';
import { AcceptInviteView } from './components/AcceptInviteView.jsx';
import { AdminUsersView } from './components/AdminUsersView.jsx';
import { ChangePasswordModal } from './components/ChangePasswordModal.jsx';
import {
  ArrowLeftIcon,
  CompassIcon,
  KeyIcon,
  LogOutIcon,
  SettingsIcon,
  ShieldIcon,
} from './components/Icons.jsx';
import { LoginView } from './components/LoginView.jsx';
import { SetupView } from './components/SetupView.jsx';
import { TripDetailView } from './components/TripDetailView.jsx';
import { TripsHomeView } from './components/TripsHomeView.jsx';
import {
  buildRoutePath,
  goBackOrHome,
  initHistoryState,
  navigateTo,
  parseRoute,
  subscribeRoutePop,
} from './utils/navigation.js';

function readInviteTokenFromUrl() {
  try {
    return new URLSearchParams(window.location.search).get('invite') || '';
  } catch {
    return '';
  }
}

function clearInviteTokenFromUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('invite');
    window.history.replaceState(
      window.history.state || { appRoute: true, appDepth: 0 },
      '',
      `${url.pathname}${url.search}${url.hash}`
    );
  } catch {
    // ignore history errors
  }
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [inviteToken, setInviteToken] = useState(() => readInviteTokenFromUrl());
  const [user, setUser] = useState(null);
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  const [activeTripMeta, setActiveTripMeta] = useState(null);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [toast, setToast] = useState(null);

  const view = route.view;
  const activeTripId = route.tripId;
  const activeTab = route.tab;

  const hasAndroidSettings =
    typeof window !== 'undefined' && typeof window.TripExpenseAndroid?.openSettings === 'function';

  const notify = useCallback((message, isError = false) => {
    setToast({ message, isError, id: Date.now() });
  }, []);

  useEffect(() => {
    initHistoryState();
    return subscribeRoutePop((nextRoute) => {
      setRoute(nextRoute);
      if (nextRoute.view !== 'trip') {
        setActiveTripMeta(null);
      }
    });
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

  function applyRoute(nextRoute, { replace = false } = {}) {
    const path = buildRoutePath(nextRoute);
    navigateTo(path, { replace });
    setRoute(nextRoute);
    if (nextRoute.view !== 'trip') {
      setActiveTripMeta(null);
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout error
    }
    setUser(null);
    applyRoute({ view: 'trips', tripId: null, tab: 'expenses' }, { replace: true });
  }

  function handleOpenTrip(id, tab = 'expenses') {
    setActiveTripMeta(null);
    applyRoute({ view: 'trip', tripId: id, tab });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  const handleTabChange = useCallback(
    (nextTab) => {
      if (!activeTripId || nextTab === activeTab) return;
      const next = { view: 'trip', tripId: activeTripId, tab: nextTab };
      navigateTo(buildRoutePath(next));
      setRoute(next);
      window.scrollTo({ top: 0, behavior: 'instant' });
    },
    [activeTripId, activeTab]
  );

  function handleBackToTrips() {
    if (view === 'trip' || view === 'admin') {
      goBackOrHome('/');
    }
  }

  function handleGoHomeDirect() {
    applyRoute({ view: 'trips', tripId: null, tab: 'expenses' }, { replace: view === 'trips' });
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

  if (inviteToken && !needsSetup) {
    return (
      <AcceptInviteView
        token={inviteToken}
        onAccepted={(newUser) => {
          clearInviteTokenFromUrl();
          setInviteToken('');
          setUser(newUser);
          applyRoute({ view: 'trips', tripId: null, tab: 'expenses' }, { replace: true });
        }}
        onCancel={() => {
          clearInviteTokenFromUrl();
          setInviteToken('');
        }}
      />
    );
  }

  if (needsSetup) {
    return (
      <SetupView
        onComplete={(newUser) => {
          setNeedsSetup(false);
          setUser(newUser);
          applyRoute({ view: 'trips', tripId: null, tab: 'expenses' }, { replace: true });
        }}
      />
    );
  }

  if (!user) {
    return (
      <LoginView
        onLogin={(loggedUser) => {
          setUser(loggedUser);
          applyRoute(parseRoute(window.location.pathname), { replace: true });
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
                  aria-label="Back"
                  onClick={handleBackToTrips}
                >
                  <ArrowLeftIcon size={20} />
                </button>
                <span className="trip-title-text">
                  {activeTripMeta?.name || 'Trip'}
                </span>
                {activeTripMeta?.currency && (
                  <span className="badge badge-primary">
                    {activeTripMeta.summary?.currencies?.length > 1
                      ? activeTripMeta.summary.currencies.join(' · ')
                      : activeTripMeta.currency}
                  </span>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="brand-mark"
                onClick={handleGoHomeDirect}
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
                onClick={() => applyRoute({ view: 'admin', tripId: null, tab: 'expenses' })}
                title="Admin: Users & Invitations"
              >
                <ShieldIcon size={17} />
                <span className="nav-label">Admin</span>
              </button>
            )}
            {hasAndroidSettings && (
              <button
                id="nav-android-settings-btn"
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="App connection settings"
                title="Server & connection settings"
                onClick={() => window.TripExpenseAndroid.openSettings()}
              >
                <SettingsIcon size={18} />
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
            activeTab={activeTab}
            onTabChange={handleTabChange}
            user={user}
            onBack={handleGoHomeDirect}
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
