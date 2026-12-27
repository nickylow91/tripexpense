import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

const SAFE_FILENAME_RE = /^[a-f0-9-]+\.(jpg|png|gif|webp)$/i;

export class UploadError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'UploadError';
    this.status = status;
  }
}

export function createReceiptUploader(maxBytes = 15 * 1024 * 1024) {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxBytes,
      files: 1,
    },
  });
}

export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  // GIF: GIF87a or GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return { ext: 'gif', mime: 'image/gif' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

export function validateAndSaveReceipt(file, uploadDir) {
  if (!file) return null;
  const detected = detectImageType(file.buffer);
  if (!detected) {
    throw new UploadError('Receipt must be a valid JPEG, PNG, GIF, or WebP image', 400);
  }
  fs.mkdirSync(uploadDir, { recursive: true });
  const filename = `${crypto.randomUUID()}.${detected.ext}`;
  const targetPath = path.join(uploadDir, filename);
  fs.writeFileSync(targetPath, file.buffer, { mode: 0o640 });
  return { filename, mime: detected.mime };
}

export function isSafeReceiptFilename(filename) {
  return typeof filename === 'string' && SAFE_FILENAME_RE.test(filename);
}

export function deleteReceiptFile(filename, uploadDir) {
  if (!isSafeReceiptFilename(filename)) return;
  const targetPath = path.join(uploadDir, filename);
  try {
    fs.unlinkSync(targetPath);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      // log silently so DB deletion succeeds cleanly
      console.error('Failed to delete receipt file:', err.message);
    }
  }
}
