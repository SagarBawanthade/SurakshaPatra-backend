import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, validateConfig } from './config/index.js';
import { createLogger } from './utils/logger.js';
import { createApp } from './app.js';

export async function startServer() {
  const config = loadConfig();
  const logger = createLogger(config.logging.level);

  const missingVars = validateConfig(config);
  if (missingVars.length > 0) {
    logger.warn('Starting server with placeholder or missing environment variables', {
      missingVars,
    });
  }

  const app = createApp({ config, logger });

  if (typeof app.locals.db?.init === 'function') {
    await app.locals.db.init();
  }

  const server = app.listen(config.server.port, () => {
    logger.info('Suraksha Patra WhatsApp backend listening', {
      port: config.server.port,
      env: config.env,
      flowName: config.flow.id || config.flow.name,
      database: config.database?.provider || 'auto',
      pdfStorage: app.locals.pdfStorage ? 'r2' : config.storage?.pdfStorageProvider || 'auto',
    });
  });

  let shuttingDown = false;
  async function gracefulShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Received shutdown signal, closing resources', { signal });

    server.close(async () => {
      try {
        await app.locals.shutdown();
        logger.info('Shutdown complete');
        process.exit(0);
      } catch (err) {
        logger.error('Error during shutdown', { err });
        process.exit(1);
      }
    });
  }

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return { app, server };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  startServer().catch((err) => {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        message: 'Failed to start Suraksha Patra WhatsApp backend',
        error: err?.message || String(err),
      }),
    );
    process.exit(1);
  });
}
