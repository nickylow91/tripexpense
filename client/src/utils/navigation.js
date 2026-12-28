import { useEffect, useRef } from 'react';

const VALID_TABS = new Set(['expenses', 'pool', 'balances', 'members']);

let overlayCounter = 0;
const overlayStack = [];
let pendingBackForId = null;
const routeListeners = new Set();
let popListenerAttached = false;

function notifyRouteListeners() {
  const route = parseRoute(window.location.pathname);
  for (const fn of routeListeners) {
    try {
      fn(route);
    } catch {
      // ignore listener errors
    }
  }
}

function handlePopState() {
  const currentOverlayId = window.history.state?.overlayId || null;

  // Pop any overlays above the entry we just navigated back to.
  // Only notify route listeners if no overlay was popped (Wait: if the top overlay
  // closed via popstate, stay on the current route unless the route itself changed).
  let closedAny = false;
  while (overlayStack.length > 0) {
    const top = overlayStack[overlayStack.length - 1];
    if (top.id === currentOverlayId) break;
    overlayStack.pop();
    top.closedByPop = true;
    closedAny = true;
    top.close?.();
  }

  if (!closedAny) {
    notifyRouteListeners();
  }
}

function ensurePopListener() {
  if (popListenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', handlePopState);
  popListenerAttached = true;
}

export function parseRoute(pathname = '/') {
  const clean = String(pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/admin') {
    return { view: 'admin', tripId: null, tab: 'expenses' };
  }
  const tripMatch = clean.match(/^\/trips\/(\d+)(?:\/([a-z]+))?$/);
  if (tripMatch) {
    const tripId = Number(tripMatch[1]);
    const rawTab = tripMatch[2] || 'expenses';
    const tab = VALID_TABS.has(rawTab) ? rawTab : 'expenses';
    return { view: 'trip', tripId, tab };
  }
  return { view: 'trips', tripId: null, tab: 'expenses' };
}

export function buildRoutePath({ view, tripId, tab = 'expenses' }) {
  if (view === 'admin') return '/admin';
  if (view === 'trip' && tripId) {
    const safeTab = VALID_TABS.has(tab) ? tab : 'expenses';
    return `/trips/${tripId}/${safeTab}`;
  }
  return '/';
}

export function initHistoryState() {
  if (typeof window === 'undefined') return;
  ensurePopListener();
  const state = window.history.state || {};
  if (typeof state.appDepth !== 'number') {
    window.history.replaceState(
      { ...state, appRoute: true, appDepth: 0 },
      '',
      `${window.location.pathname}${window.location.search}${window.location.hash}`
    );
  }
}

export function subscribeRoutePop(listener) {
  ensurePopListener();
  routeListeners.add(listener);
  return () => routeListeners.delete(listener);
}

export function navigateTo(path, { replace = false } = {}) {
  if (typeof window === 'undefined') return;
  ensurePopListener();
  const state = window.history.state || {};
  const currentDepth = typeof state.appDepth === 'number' ? state.appDepth : 0;
  const search = window.location.search;
  const target = `${path}${search}`;
  const current = `${window.location.pathname}${window.location.search}`;

  const hadPendingOverlay = pendingBackForId !== null;
  const hadActiveOverlay = Boolean(state.overlayId);
  if (hadPendingOverlay) {
    pendingBackForId = null;
  }
  if (hadActiveOverlay && overlayStack.length > 0) {
    // Clear stack entries that belonged to the old route without triggering back
    while (overlayStack.length > 0) {
      const top = overlayStack.pop();
      top.closedByPop = true;
    }
  }

  const useReplace = replace || hadPendingOverlay || hadActiveOverlay;
  if (!useReplace && current === target) {
    return;
  }

  const nextDepth = useReplace
    ? replace
      ? currentDepth
      : currentDepth + 1
    : currentDepth + 1;

  const nextState = { appRoute: true, appDepth: nextDepth };
  if (useReplace) {
    window.history.replaceState(nextState, '', target);
  } else {
    window.history.pushState(nextState, '', target);
  }
}

export function goBackOrHome(fallbackPath = '/') {
  if (typeof window === 'undefined') return;
  ensurePopListener();
  const state = window.history.state || {};
  const currentDepth = typeof state.appDepth === 'number' ? state.appDepth : 0;
  if (currentDepth > 0) {
    window.history.back();
  } else {
    navigateTo(fallbackPath, { replace: true });
    notifyRouteListeners();
  }
}

/**
 * Push a history entry for an open modal/lightbox so hardware/browser Back closes
 * the overlay first instead of leaving the current screen.
 * Safe under React StrictMode and modal-to-modal swaps.
 */
export function useOverlayBackStack(onClose) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    ensurePopListener();

    overlayCounter += 1;
    const id = `overlay-${overlayCounter}`;
    const entry = {
      id,
      closedByPop: false,
      close: () => onCloseRef.current?.(),
    };

    const state = window.history.state || {};
    const baseDepth = typeof state.appDepth === 'number' ? state.appDepth : 0;
    const url = `${window.location.pathname}${window.location.search}${window.location.hash}`;

    if (pendingBackForId !== null) {
      // Replacing a just-closed overlay (e.g., detail -> edit modal, or StrictMode remount)
      pendingBackForId = null;
      window.history.replaceState({ appRoute: true, appDepth: baseDepth, overlayId: id }, '', url);
    } else {
      window.history.pushState({ appRoute: true, appDepth: baseDepth, overlayId: id }, '', url);
    }

    overlayStack.push(entry);

    return () => {
      const idx = overlayStack.indexOf(entry);
      if (idx !== -1) {
        overlayStack.splice(idx, 1);
      }
      if (!entry.closedByPop && window.history.state?.overlayId === id) {
        pendingBackForId = id;
        queueMicrotask(() => {
          if (pendingBackForId === id) {
            pendingBackForId = null;
            if (window.history.state?.overlayId === id) {
              window.history.back();
            }
          }
        });
      }
    };
  }, []);
}
