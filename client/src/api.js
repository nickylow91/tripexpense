export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

const ALLOWED_BRIDGE_HEADERS = ['CF-Access-Client-Id', 'CF-Access-Client-Secret'];

function readAndroidAccessHeaders() {
  try {
    const raw = window?.TripExpenseAndroid?.getAccessHeadersJson?.();
    if (!raw || typeof raw !== 'string') return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out = {};
    for (const key of ALLOWED_BRIDGE_HEADERS) {
      const val = parsed[key];
      if (typeof val === 'string' && val.trim()) {
        out[key] = val.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function apiFetch(urlPath, { method = 'GET', json, formData } = {}) {
  const headers = readAndroidAccessHeaders();
  let body;
  if (formData) {
    body = formData;
  } else if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }

  const res = await fetch(urlPath, {
    method,
    headers,
    body,
    credentials: 'same-origin',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message = data?.error || `Request failed (${res.status})`;
    throw new ApiError(message, res.status, data);
  }
  return data;
}
