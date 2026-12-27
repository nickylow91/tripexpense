export const CURRENCY_OPTIONS = [
  'MYR',
  'USD',
  'SGD',
  'JPY',
  'EUR',
  'GBP',
  'THB',
  'KRW',
  'TWD',
  'AUD',
  'IDR',
  'VND',
  'CNY',
  'HKD',
  'CHF',
  'CAD',
  'NZD',
  'PHP',
  'INR',
  'AED',
];

export const CATEGORY_OPTIONS = [
  { value: 'food', label: 'Food' },
  { value: 'drinks', label: 'Drinks' },
  { value: 'transport', label: 'Transport' },
  { value: 'flight', label: 'Flight' },
  { value: 'accommodation', label: 'Stay' },
  { value: 'activities', label: 'Activities' },
  { value: 'tickets', label: 'Tickets' },
  { value: 'groceries', label: 'Groceries' },
  { value: 'shopping', label: 'Shopping' },
  { value: 'fuel', label: 'Fuel' },
  { value: 'health', label: 'Health' },
  { value: 'other', label: 'Other' },
];

export function getCategoryLabel(value) {
  return CATEGORY_OPTIONS.find((c) => c.value === value)?.label || 'Other';
}

export function formatRate(rate) {
  const num = Number(rate);
  if (!Number.isFinite(num)) return '';
  return num.toFixed(6).replace(/\.?0+$/, '');
}

export function formatMoney(cents, currency = 'MYR', { showSign = false } = {}) {
  const num = Number(cents || 0) / 100;
  const absFormatted = Math.abs(num).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sign = num < 0 ? '-' : showSign && num > 0 ? '+' : '';
  return `${sign}${currency} ${absFormatted}`;
}

export function parseAmountToCents(input) {
  const cleaned = String(input ?? '').replace(/[^0-9.]/g, '').trim();
  if (!cleaned) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val <= 0) return null;
  return Math.round(val * 100);
}

export function parseNonNegativeToCents(input) {
  const cleaned = String(input ?? '').replace(/[^0-9.]/g, '').trim();
  if (cleaned === '') return 0;
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val < 0) return null;
  return Math.round(val * 100);
}

export function centsToInput(cents) {
  if (cents === null || cents === undefined) return '';
  return (Number(cents) / 100).toFixed(2);
}

export function toLocalDateTimeInput(isoString) {
  const d = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function formatDateHeading(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'Unknown date';
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTime(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateTime(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return `${formatDateHeading(isoString)} · ${formatTime(isoString)}`;
}

export function getLocalDateKey(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'unknown';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function getInitials(name) {
  const parts = String(name || '?')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
