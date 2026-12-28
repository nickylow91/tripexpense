export async function copyToClipboard(text) {
  const value = String(text || '');
  if (!value) return false;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to execCommand fallback (e.g., plain HTTP LAN or permission block)
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Boolean(copied);
  } catch {
    return false;
  }
}

export function buildInviteShareMessage({ name, tripName }) {
  if (tripName) {
    return `Hi ${name}, join "${tripName}" on TripExpense! Open this invite link to set your password:`;
  }
  return `Hi ${name}, you've been invited to TripExpense! Open this invite link to set your password:`;
}

export function canNativeQuickShare() {
  return (
    typeof window !== 'undefined' &&
    (typeof window.TripExpenseAndroid?.shareInvite === 'function' ||
      typeof navigator?.share === 'function')
  );
}

/**
 * Invoke native share sheet via Android WebView bridge (works on plain HTTP LAN)
 * or standard Web Share API.
 * Returns 'shared' | 'cancelled' | 'unavailable'.
 */
export async function triggerQuickShare({ name, url, tripName }) {
  const title = tripName ? `Join ${tripName} on TripExpense` : 'Join TripExpense';
  const text = buildInviteShareMessage({ name, tripName });

  if (typeof window !== 'undefined' && typeof window.TripExpenseAndroid?.shareInvite === 'function') {
    try {
      window.TripExpenseAndroid.shareInvite(title, text, url);
      return 'shared';
    } catch {
      // fall through to Web Share
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      return 'unavailable';
    }
  }

  return 'unavailable';
}

/**
 * Auto-copy invite link immediately and attempt to trigger the phone's quick share sheet.
 */
export async function autoCopyAndShareInvite({ name, url, tripName }) {
  const copied = await copyToClipboard(url);
  const shareResult = await triggerQuickShare({ name, url, tripName });
  return { copied, shareResult };
}
