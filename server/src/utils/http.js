export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function parsePositiveInt(raw, label = 'value') {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw httpError(400, `Invalid ${label}`);
  }
  return num;
}

export function parseBoolean(raw) {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    return lower === 'true' || lower === '1' || lower === 'yes';
  }
  return false;
}

export function parseJsonField(raw, fallback = null) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    throw httpError(400, 'Invalid JSON field format');
  }
}

export function parseTimestamp(raw) {
  if (!raw || typeof raw !== 'string') {
    return new Date().toISOString();
  }
  const trimmed = raw.trim();
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw httpError(400, 'Invalid date/time value');
  }
  return parsed.toISOString();
}

export function sanitizeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  const formulaRisk = /^[=+\-@\t\r]/.test(str);
  const safe = formulaRisk ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
