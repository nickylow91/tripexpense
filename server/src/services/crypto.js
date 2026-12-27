import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SECRET_FILE = '.app_secret';
const ALGO = 'aes-256-gcm';

export function getOrCreateAppSecret(dataDir) {
  if (process.env.APP_SECRET && process.env.APP_SECRET.trim()) {
    return crypto.createHash('sha256').update(process.env.APP_SECRET.trim()).digest();
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const secretPath = path.join(dataDir, SECRET_FILE);
  if (fs.existsSync(secretPath)) {
    const raw = fs.readFileSync(secretPath, 'utf8').trim();
    if (raw) {
      return crypto.createHash('sha256').update(raw).digest();
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, generated, { mode: 0o600 });
  return crypto.createHash('sha256').update(generated).digest();
}

export function encryptSecret(plaintext, dataDir) {
  if (!plaintext || typeof plaintext !== 'string') return '';
  const key = getOrCreateAppSecret(dataDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `aes256gcm$${iv.toString('hex')}$${tag.toString('hex')}$${encrypted.toString('hex')}`;
}

export function decryptSecret(stored, dataDir) {
  if (!stored || typeof stored !== 'string') return '';
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'aes256gcm') return '';
  try {
    const [, ivHex, tagHex, cipherHex] = parts;
    const key = getOrCreateAppSecret(dataDir);
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(cipherHex, 'hex');
    const decipher = crypto.createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
