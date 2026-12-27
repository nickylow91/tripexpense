import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import multer from 'multer';
import { loadConfig } from './config.js';
import { initDatabase } from './db.js';
import { attachAuth } from './middleware/auth.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createBalancesRouter } from './routes/balances.js';
import { createExpensesRouter } from './routes/expenses.js';
import { createPoolRouter } from './routes/pool.js';
import { createReceiptsRouter } from './routes/receipts.js';
import { createTripsRouter } from './routes/trips.js';
import { createReceiptUploader } from './services/uploads.js';

export function createApp(overrides = {}) {
  const config = loadConfig(overrides);
  const db = overrides.db || initDatabase({ dbPath: config.dbPath, uploadDir: config.uploadDir });
  const uploader = createReceiptUploader(config.maxReceiptBytes);
  const loginRateLimiter = overrides.loginRateLimiter || createRateLimiter();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers without forcing HTTPS so plain HTTP LAN Portainer deployments work cleanly
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(attachAuth(db, config.cookieName));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, status: 'healthy' });
  });

  const { adminRouter, directoryRouter } = createAdminRouter({
    db,
    config,
    transportFactory: overrides.transportFactory,
  });
  app.use('/api/auth', createAuthRouter({ db, config, loginRateLimiter }));
  app.use('/api/admin', adminRouter);
  app.use('/api/users', directoryRouter);
  app.use(
    '/api/trips',
    createTripsRouter({ db, config, transportFactory: overrides.transportFactory })
  );
  app.use('/api/trips/:tripId/expenses', createExpensesRouter({ db, config, uploader }));
  app.use('/api/trips/:tripId/pool', createPoolRouter({ db, config, uploader }));
  app.use('/api/trips/:tripId', createBalancesRouter({ db }));
  app.use('/api/receipts', createReceiptsRouter({ db, config }));

  // JSON 404 for unknown API paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Serve built React frontend if present
  const indexHtmlPath = path.join(config.clientDistDir, 'index.html');
  if (fs.existsSync(config.clientDistDir)) {
    app.use(express.static(config.clientDistDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return next();
      }
      if (fs.existsSync(indexHtmlPath)) {
        return res.sendFile(path.resolve(indexHtmlPath));
      }
      return next();
    });
  }

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: `Receipt photo is too large (max ${Math.round(config.maxReceiptBytes / (1024 * 1024))} MB)`,
        });
      }
      return res.status(400).json({ error: err.message });
    }
    const status = Number.isInteger(err?.status) ? err.status : 500;
    if (status >= 500) {
      console.error('[TripExpense Error]', err);
    }
    const message = status >= 500 ? 'Internal server error' : err.message || 'Request failed';
    return res.status(status).json({ error: message });
  });

  return { app, db, config, loginRateLimiter };
}
