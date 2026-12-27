import { createApp } from './app.js';

const { app, db, config } = createApp();

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`TripExpense server listening on http://0.0.0.0:${config.port}`);
  console.log(`Data directory: ${config.dataDir}`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore close errors
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
