import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { getUserTripAccess, requireAuth } from '../middleware/auth.js';
import { isSafeReceiptFilename } from '../services/uploads.js';

export function createReceiptsRouter({ db, config }) {
  const router = express.Router();

  router.get('/:filename', requireAuth, (req, res) => {
    const { filename } = req.params;
    if (!isSafeReceiptFilename(filename)) {
      return res.status(400).json({ error: 'Invalid receipt filename' });
    }

    const expRow = db
      .prepare('SELECT trip_id, receipt_mime FROM expenses WHERE receipt_filename = ?')
      .get(filename);
    const poolRow = expRow
      ? null
      : db
          .prepare('SELECT trip_id, receipt_mime FROM pool_transactions WHERE receipt_filename = ?')
          .get(filename);

    const record = expRow || poolRow;
    if (!record) {
      return res.status(404).json({ error: 'Receipt not found' });
    }

    const { accessLevel } = getUserTripAccess(db, req.user, record.trip_id);
    if (!accessLevel) {
      return res.status(403).json({ error: 'You do not have access to this receipt' });
    }

    const fullPath = path.join(config.uploadDir, filename);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'Receipt file missing on disk' });
    }

    res.setHeader('Content-Type', record.receipt_mime || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.sendFile(path.resolve(fullPath));
  });

  return router;
}
