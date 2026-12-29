import express from 'express';
import { loadConfig } from './config/index.js';
import { createLogger } from './utils/logger.js';
import { createRawJsonParser } from './middleware/rawBody.js';
import { createSignatureMiddleware } from './middleware/signatureVerification.js';
import { notFoundHandler, createErrorHandler } from './middleware/errorHandler.js';
import { createDatabase, resolveDatabaseProvider } from './db/index.js';
import { createPdfStorage, resolvePdfStorageProvider } from './storage/index.js';
import { WhatsAppClient } from './whatsapp/client.js';
import { PdfGenerator } from './pdf/pdfGenerator.js';
import { ContractService } from './contract/contractService.js';
import { ConversationHandler } from './conversation/conversationHandler.js';
import { createWebhookController } from './webhook/webhookController.js';
import { createWebhookRouter } from './webhook/webhookRoutes.js';
import { createAdminAuth } from './admin/adminAuth.js';
import { GoogleSheetsService } from './admin/googleSheetsService.js';
import { AdminService } from './admin/adminService.js';
import { createAdminRouter } from './admin/adminRoutes.js';

export function createApp(dependencies = {}) {
  const config = dependencies.config || loadConfig();
  const logger = dependencies.logger || createLogger(config.logging.level);
  const db = dependencies.db || createDatabase({ config, logger });
  const dbProvider = dependencies.db ? 'custom' : resolveDatabaseProvider(config);
  const pdfStorage =
    dependencies.pdfStorage !== undefined
      ? dependencies.pdfStorage
      : createPdfStorage({ config, logger });
  const pdfStorageProvider =
    dependencies.pdfStorageProvider ||
    (dependencies.pdfStorage ? 'r2' : resolvePdfStorageProvider(config));
  const pdfGenerator =
    dependencies.pdfGenerator ||
    new PdfGenerator({
      outputDir: config.storage.pdfOutputDir,
      firstPageTopMargin: config.pdf?.firstPageTopMargin,
      logger,
    });
  const whatsappClient =
    dependencies.whatsappClient ||
    new WhatsAppClient({
      config,
      logger,
    });
  const contractService =
    dependencies.contractService ||
    new ContractService({
      db,
      pdfGenerator,
      pdfStorage,
      whatsappClient,
      logger,
    });
  const conversationHandler =
    dependencies.conversationHandler ||
    new ConversationHandler({
      config,
      db,
      whatsappClient,
      contractService,
      logger,
    });
  const googleSheetsService =
    dependencies.googleSheetsService ||
    new GoogleSheetsService({
      config,
      db,
      logger,
    });
  const adminAuth = dependencies.adminAuth || createAdminAuth({ config });
  const adminService =
    dependencies.adminService ||
    new AdminService({
      config,
      db,
      pdfGenerator,
      pdfStorage,
      whatsappClient,
      googleSheetsService,
      logger,
    });

  const pendingTasks = new Set();

  const app = express();
  app.disable('x-powered-by');
  app.use(createRawJsonParser());

  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'surakshapatra-whatsapp-backend',
      database: dbProvider,
      pdfStorage: pdfStorageProvider,
    });
  });

  const signatureMiddleware = createSignatureMiddleware({ config, logger });
  const webhookController = createWebhookController({
    config,
    conversationHandler,
    logger,
    pendingTasks,
  });

  const { apiRouter, uiRouter } = createAdminRouter({
    adminAuth,
    adminService,
    googleSheetsService,
    config,
  });
  app.use('/api/admin', apiRouter);
  app.use('/admin', uiRouter);

  app.use('/', createWebhookRouter({ controller: webhookController, signatureMiddleware }));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  app.locals.config = config;
  app.locals.logger = logger;
  app.locals.db = db;
  app.locals.pdfGenerator = pdfGenerator;
  app.locals.pdfStorage = pdfStorage;
  app.locals.whatsappClient = whatsappClient;
  app.locals.contractService = contractService;
  app.locals.conversationHandler = conversationHandler;
  app.locals.adminService = adminService;
  app.locals.googleSheetsService = googleSheetsService;

  app.locals.flushWebhookTasks = async () => {
    while (pendingTasks.size > 0) {
      await Promise.allSettled(Array.from(pendingTasks));
    }
  };

  app.locals.shutdown = async () => {
    await app.locals.flushWebhookTasks();
    await pdfGenerator.close();
    await db.close();
  };

  return app;
}
