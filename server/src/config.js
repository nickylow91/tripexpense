import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function loadConfig(overrides = {}) {
  const dataDir = overrides.dataDir || process.env.DATA_DIR || path.resolve(__dirname, '../../data');
  return {
    port: Number(overrides.port ?? process.env.PORT ?? 4000),
    dataDir,
    dbPath: overrides.dbPath || path.join(dataDir, 'tripexpense.db'),
    uploadDir: overrides.uploadDir || path.join(dataDir, 'uploads'),
    clientDistDir:
      overrides.clientDistDir ||
      process.env.CLIENT_DIST_DIR ||
      path.resolve(__dirname, '../../client/dist'),
    cookieName: overrides.cookieName || 'te_session',
    cookieSecure: overrides.cookieSecure || process.env.COOKIE_SECURE || 'auto',
    sessionTtlDays: Number(overrides.sessionTtlDays ?? process.env.SESSION_TTL_DAYS ?? 30),
    maxReceiptBytes: Number(overrides.maxReceiptBytes ?? 15 * 1024 * 1024),
  };
}

export function shouldUseSecureCookie(req, cookieSecureMode) {
  if (cookieSecureMode === 'true') return true;
  if (cookieSecureMode === 'false') return false;
  return Boolean(req.secure);
}
