import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { buildContractsCsv, buildContractsWorkbookBuffer } from './exportService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ADMIN_PUBLIC_DIR = path.resolve(__dirname, 'public');

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function setAdminSecurityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
}

function setNoStoreHeaders(_req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  next();
}

export function createAdminRouter({ adminAuth, adminService, googleSheetsService, config }) {
  const apiRouter = express.Router();
  apiRouter.use(setAdminSecurityHeaders);
  apiRouter.use(setNoStoreHeaders);

  apiRouter.post('/auth/login', asyncHandler(async (req, res) => adminAuth.login(req, res)));
  apiRouter.post('/auth/logout', asyncHandler(async (req, res) => adminAuth.logout(req, res)));
  apiRouter.get('/auth/me', adminAuth.requireAdmin, (req, res) => {
    res.status(200).json({
      authenticated: true,
      user: req.adminUser,
    });
  });

  apiRouter.get(
    '/contracts',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
      const skip = Math.max(0, Number.parseInt(req.query.skip, 10) || 0);
      const result = await adminService.listContracts({
        search: req.query.search || '',
        workType: req.query.workType || '',
        deliveryStatus: req.query.deliveryStatus || '',
        limit,
        skip,
      });
      res.status(200).json(result);
    }),
  );

  apiRouter.get(
    '/contracts/export.csv',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const { items } = await adminService.listContracts({
        search: req.query.search || '',
        workType: req.query.workType || '',
        deliveryStatus: req.query.deliveryStatus || '',
        limit: 5000,
        skip: 0,
      });
      const csv = buildContractsCsv(items);
      const dateStamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="SurakshaPatra_Contracts_${dateStamp}.csv"`,
      );
      res.status(200).send(csv);
    }),
  );

  apiRouter.get(
    '/contracts/export.xlsx',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const [{ items: contracts }, { items: workflowSessions }, campaigns] = await Promise.all([
        adminService.listContracts({
          search: req.query.search || '',
          workType: req.query.workType || '',
          deliveryStatus: req.query.deliveryStatus || '',
          limit: 5000,
          skip: 0,
        }),
        adminService.listWorkflows({ limit: 5000, skip: 0 }),
        adminService.listMarketingCampaigns(500),
      ]);
      const buffer = await buildContractsWorkbookBuffer({
        contracts,
        workflowSessions,
        campaigns,
      });
      const dateStamp = new Date().toISOString().slice(0, 10);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="SurakshaPatra_Report_${dateStamp}.xlsx"`,
      );
      res.status(200).send(buffer);
    }),
  );

  apiRouter.get(
    '/contracts/:contractNumber',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const details = await adminService.getContractDetails(req.params.contractNumber);
      res.status(200).json(details);
    }),
  );

  apiRouter.patch(
    '/contracts/:contractNumber',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const details = await adminService.updateContract(
        req.params.contractNumber,
        req.body || {},
        req.adminUser?.username || 'admin',
      );
      res.status(200).json(details);
    }),
  );

  apiRouter.delete(
    '/contracts/:contractNumber',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await adminService.deleteContract(req.params.contractNumber);
      res.status(200).json(result);
    }),
  );

  apiRouter.post(
    '/contracts/:contractNumber/regenerate-pdf',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const { contract } = await adminService.getContractDetails(req.params.contractNumber);
      const regen = await adminService.regeneratePdfForContract(contract);
      let finalContract = regen.contract;
      if (req.body?.resendOnWhatsapp) {
        finalContract = await adminService.sendContractPdfOnWhatsApp(
          finalContract,
          regen.pdfResult.buffer,
        );
      }
      res.status(200).json({ contract: finalContract });
    }),
  );

  apiRouter.post(
    '/contracts/:contractNumber/resend',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const { contract } = await adminService.getContractDetails(req.params.contractNumber);
      const updated = await adminService.sendContractPdfOnWhatsApp(contract);
      res.status(200).json({ contract: updated });
    }),
  );

  apiRouter.get(
    '/contracts/:contractNumber/pdf',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const { buffer, fileName, contentType } = await adminService.getPdfDownloadPayload(
        req.params.contractNumber,
      );
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `${disposition}; filename="${fileName}"`);
      res.status(200).send(buffer);
    }),
  );

  apiRouter.get(
    '/workflows',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
      const skip = Math.max(0, Number.parseInt(req.query.skip, 10) || 0);
      const result = await adminService.listWorkflows({
        search: req.query.search || '',
        stage: req.query.stage || '',
        limit,
        skip,
      });
      res.status(200).json(result);
    }),
  );

  apiRouter.get(
    '/integrations/google-sheets',
    adminAuth.requireAdmin,
    asyncHandler(async (_req, res) => {
      const status = await googleSheetsService.getStatus();
      res.status(200).json(status);
    }),
  );

  apiRouter.put(
    '/integrations/google-sheets',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const status = await googleSheetsService.saveSettings(req.body || {});
      res.status(200).json(status);
    }),
  );

  apiRouter.post(
    '/integrations/google-sheets/sync',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const { items } = await adminService.listContracts({
        search: req.body?.search || '',
        workType: req.body?.workType || '',
        deliveryStatus: req.body?.deliveryStatus || '',
        limit: 5000,
        skip: 0,
      });
      const result = await googleSheetsService.syncContracts(items);
      res.status(200).json(result);
    }),
  );

  apiRouter.get(
    '/marketing/contacts',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const contacts = await adminService.listMarketingContacts({
        workType: req.query.workType || '',
        search: req.query.search || '',
      });
      res.status(200).json({ items: contacts, total: contacts.length });
    }),
  );

  apiRouter.get(
    '/marketing/templates',
    adminAuth.requireAdmin,
    asyncHandler(async (_req, res) => {
      const templates = await adminService.listTemplates();
      res.status(200).json({
        items: templates,
        wabaId: config?.whatsapp?.businessAccountId || null,
      });
    }),
  );

  apiRouter.get(
    '/marketing/campaigns',
    adminAuth.requireAdmin,
    asyncHandler(async (_req, res) => {
      const campaigns = await adminService.listMarketingCampaigns(100);
      res.status(200).json({ items: campaigns, total: campaigns.length });
    }),
  );

  apiRouter.post(
    '/marketing/campaigns',
    adminAuth.requireAdmin,
    asyncHandler(async (req, res) => {
      const campaign = await adminService.launchMarketingCampaign(
        req.body || {},
        req.adminUser?.username || 'admin',
      );
      res.status(201).json({ campaign });
    }),
  );

  const uiRouter = express.Router();
  uiRouter.use(setAdminSecurityHeaders);
  uiRouter.use(express.static(ADMIN_PUBLIC_DIR));
  uiRouter.get('*', (_req, res) => {
    res.sendFile(path.join(ADMIN_PUBLIC_DIR, 'index.html'));
  });

  return { apiRouter, uiRouter };
}
