import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/index.js';
import { ContractDatabase } from '../src/db/database.js';
import { R2PdfStorage } from '../src/storage/r2Storage.js';
import { WhatsAppClient } from '../src/whatsapp/client.js';
import { GoogleSheetsService } from '../src/admin/googleSheetsService.js';
import { createLogger } from '../src/utils/logger.js';
import { computeSignature } from '../src/middleware/signatureVerification.js';

function createFakeR2() {
  const objects = new Map();
  const s3Client = {
    async send(cmd) {
      if (cmd instanceof PutObjectCommand) {
        objects.set(cmd.input.Key, Buffer.from(cmd.input.Body));
        return { ETag: '"etag-admin-1"' };
      }
      if (cmd instanceof GetObjectCommand) {
        const buf = objects.get(cmd.input.Key);
        if (!buf) throw new Error('NoSuchKey');
        return {
          Body: {
            async transformToByteArray() {
              return new Uint8Array(buf);
            },
          },
        };
      }
      throw new Error('Unsupported');
    },
  };
  return {
    objects,
    storage: new R2PdfStorage({
      accountId: 'acct_admin',
      bucket: 'surakshapatra-contracts',
      accessKeyId: 'ak',
      secretAccessKey: 'sk',
      publicBaseUrl: 'https://pub-32348ff763a0477fbe79c71c444c74eb.r2.dev',
      s3Client,
    }),
  };
}

describe('Admin Dashboard, Exports, Google Sheets & WhatsApp Marketing', () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()();
    }
  });

  function setupAdminTestApp({ adminPassword = 'StrongAdminPassword123', fetchMock = null } = {}) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-admin-test-'));
    const appSecret = 'admin_test_app_secret';
    const config = loadConfig(
      {
        logging: { level: 'silent' },
        whatsapp: {
          apiVersion: 'v21.0',
          businessAccountId: '1190357203574642',
          phoneNumberId: '1580546558466606',
          accessToken: 'wa-token',
          verifyToken: 'verify-tok',
          appSecret,
          validateSignature: true,
          maxRetries: 1,
          retryBaseMs: 5,
        },
        admin: {
          username: 'admin',
          password: adminPassword,
          sessionSecret: 'test-session-secret',
          sessionTtlHours: 12,
        },
        storage: { dbPath: ':memory:', pdfOutputDir: tempDir },
      },
      {},
    );

    const db = new ContractDatabase(':memory:');
    const { storage: r2Storage, objects: r2Objects } = createFakeR2();
    const waPosts = [];
    const waGets = [];
    let msgSeq = 1;

    const mockHttp = {
      async post(url, body) {
        waPosts.push({ url, body });
        if (url === '/media') {
          return { data: { id: `media_${msgSeq++}` } };
        }
        return { data: { messages: [{ id: `wamid.out.${msgSeq++}` }] } };
      },
    };
    const mockGraphHttp = {
      async get(url) {
        waGets.push({ url });
        return {
          data: {
            data: [
              {
                name: 'suraksha_promo_offer',
                language: 'en',
                status: 'APPROVED',
                category: 'MARKETING',
                components: [{ type: 'BODY', text: 'Hello {{1}}, welcome to Suraksha Patra!' }],
              },
            ],
          },
        };
      },
    };

    const whatsappClient = new WhatsAppClient({
      config,
      logger: createLogger('silent'),
      httpClient: mockHttp,
      graphHttpClient: mockGraphHttp,
    });

    let pdfCounter = 0;
    const pdfGenerator = {
      async generateContractPdf(data) {
        pdfCounter += 1;
        fs.mkdirSync(tempDir, { recursive: true });
        const fileName = `SurakshaPatra_${data.workType}_${data.contractNumber}_v${pdfCounter}.pdf`;
        const filePath = path.join(tempDir, fileName);
        const buffer = Buffer.from(
          `%PDF-1.4\n%Owner=${data.ownerDetails?.name} Rate=${data.rate} v${pdfCounter}\n%%EOF`,
        );
        fs.writeFileSync(filePath, buffer);
        return { filePath, fileName, buffer };
      },
      async close() {},
    };

    const googleSheetsService = new GoogleSheetsService({
      config,
      db,
      logger: createLogger('silent'),
      fetchImpl: fetchMock,
    });

    const app = createApp({
      config,
      logger: createLogger('silent'),
      db,
      pdfStorage: r2Storage,
      pdfStorageProvider: 'r2',
      pdfGenerator,
      whatsappClient,
      googleSheetsService,
    });

    cleanups.push(async () => {
      await app.locals.shutdown();
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    return { app, appSecret, db, r2Objects, waPosts, waGets, googleSheetsService };
  }

  async function seedContractViaWebhook(app, appSecret, overrides = {}) {
    const flowResponse = {
      flow_token: overrides.flow_token || 'sp_919511733122_seed1',
      submission_stage: 'Final',
      work_type: overrides.work_type || 'Plumbing',
      contract_type: overrides.contract_type || 'Labour Only',
      measurement_type: overrides.measurement_type || 'Lumpsum',
      rate: overrides.rate !== undefined ? overrides.rate : '75000',
      ...(overrides.unit_rate ? { unit_rate: overrides.unit_rate } : {}),
      ...(overrides.percentage_rate ? { percentage_rate: overrides.percentage_rate } : {}),
      ...(overrides.rate_unit ? { rate_unit: overrides.rate_unit } : {}),
      owner_name: overrides.owner_name || 'Sagar Patil',
      owner_phone: overrides.owner_phone || '919511733122',
      owner_address: 'Baner, Pune',
      contractor_name: 'Ramesh Kale',
      contractor_phone: '919822223333',
      contractor_address: 'Kothrud, Pune',
    };

    const payload = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '1190357203574642',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                contacts: [{ wa_id: flowResponse.owner_phone, profile: { name: flowResponse.owner_name } }],
                messages: [
                  {
                    id: overrides.wamid || `wamid.seed.${Date.now()}.${Math.random()}`,
                    from: flowResponse.owner_phone,
                    type: 'interactive',
                    interactive: {
                      type: 'nfm_reply',
                      nfm_reply: {
                        name: 'flow',
                        body: 'Sent',
                        response_json: JSON.stringify(flowResponse),
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', computeSignature(Buffer.from(payload), appSecret))
      .send(payload);
    await app.locals.flushWebhookTasks();
  }

  it('enforces admin authentication and fails closed when ADMIN_PASSWORD is empty', async () => {
    const { app: unconfiguredApp } = setupAdminTestApp({ adminPassword: '' });
    const unconfRes = await request(unconfiguredApp).get('/api/admin/contracts');
    assert.equal(unconfRes.status, 503);
    assert.equal(unconfRes.body.error, 'ADMIN_NOT_CONFIGURED');

    const { app } = setupAdminTestApp({ adminPassword: 'MySecretPassword!' });
    const noAuthRes = await request(app).get('/api/admin/contracts');
    assert.equal(noAuthRes.status, 401);

    const badLogin = await request(app)
      .post('/api/admin/auth/login')
      .send({ username: 'admin', password: 'wrong' });
    assert.equal(badLogin.status, 401);

    const okLogin = await request(app)
      .post('/api/admin/auth/login')
      .send({ username: 'admin', password: 'MySecretPassword!' });
    assert.equal(okLogin.status, 200);
    assert.equal(okLogin.body.authenticated, true);
    assert.ok(okLogin.body.token);
    const setCookie = okLogin.headers['set-cookie']?.[0] || '';
    assert.match(setCookie, /sp_admin_session=/);
    assert.match(setCookie, /HttpOnly/);

    const meWithBearer = await request(app)
      .get('/api/admin/auth/me')
      .set('Authorization', `Bearer ${okLogin.body.token}`);
    assert.equal(meWithBearer.status, 200);
    assert.equal(meWithBearer.body.user.username, 'admin');

    const uiRes = await request(app).get('/admin/');
    assert.equal(uiRes.status, 200);
    assert.match(uiRes.text, /Suraksha Patra/);
  });

  it('supports full contract CRUD, PDF regeneration to R2, inline PDF streaming, and WhatsApp resend', async () => {
    const { app, appSecret, r2Objects, waPosts } = setupAdminTestApp();
    await seedContractViaWebhook(app, appSecret);

    const loginRes = await request(app)
      .post('/api/admin/auth/login')
      .send({ username: 'admin', password: 'StrongAdminPassword123' });
    const authHeader = `Bearer ${loginRes.body.token}`;

    const listRes = await request(app)
      .get('/api/admin/contracts?search=Sagar')
      .set('Authorization', authHeader);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.total, 1);
    assert.equal(listRes.body.stats.sentCount, 1);
    assert.equal(listRes.body.stats.totalValue, 75000);

    const contractNumber = listRes.body.items[0].contractNumber;
    const oldR2Url = listRes.body.items[0].pdfUrl;
    assert.match(oldR2Url, /^https:\/\/pub-32348ff763a0477fbe79c71c444c74eb\.r2\.dev\/contracts\//);

    // Edit details + regenerate PDF
    const patchRes = await request(app)
      .patch(`/api/admin/contracts/${contractNumber}`)
      .set('Authorization', authHeader)
      .send({
        rate: '95000',
        ownerDetails: { name: 'Sagar Updated' },
        adminNotes: 'Verified stamp paper margin',
        regeneratePdf: true,
      });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.contract.rate, '95000');
    assert.equal(patchRes.body.contract.ownerDetails.name, 'Sagar Updated');
    assert.equal(patchRes.body.contract.adminNotes, 'Verified stamp paper margin');
    assert.equal(patchRes.body.contract.editHistory.length, 1);
    assert.notEqual(patchRes.body.contract.pdfUrl, oldR2Url);
    assert.equal(r2Objects.size, 2);

    // Stream updated PDF inline
    const pdfRes = await request(app)
      .get(`/api/admin/contracts/${contractNumber}/pdf`)
      .set('Authorization', authHeader)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');
    assert.match(pdfRes.body.toString('utf8'), /Owner=Sagar Updated Rate=95000/);

    // Resend updated PDF on WhatsApp
    const postsBeforeResend = waPosts.length;
    const resendRes = await request(app)
      .post(`/api/admin/contracts/${contractNumber}/resend`)
      .set('Authorization', authHeader);
    assert.equal(resendRes.status, 200);
    assert.equal(waPosts.length, postsBeforeResend + 2); // /media + /messages

    // Delete contract
    const delRes = await request(app)
      .delete(`/api/admin/contracts/${contractNumber}`)
      .set('Authorization', authHeader);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.deleted, true);

    const afterDel = await request(app)
      .get('/api/admin/contracts')
      .set('Authorization', authHeader);
    assert.equal(afterDel.body.total, 0);
  });

  it('exports contracts to CSV, multi-sheet Excel (.xlsx), and syncs to Google Sheets', async () => {
    const fetchCalls = [];
    const fetchMock = async (url, opts) => {
      fetchCalls.push({ url, opts });
      if (url === 'https://oauth2.googleapis.com/token') {
        return { ok: true, json: async () => ({ access_token: 'google_tok_123' }) };
      }
      return { ok: true, text: async () => 'ok', json: async () => ({ ok: true }) };
    };

    const { app, appSecret, db } = setupAdminTestApp({ fetchMock });
    await seedContractViaWebhook(app, appSecret, {
      flow_token: 'sp_919511733122_exp1',
      owner_name: 'निखिल पाटील',
      rate: '125000',
    });

    const loginRes = await request(app)
      .post('/api/admin/auth/login')
      .send({ username: 'admin', password: 'StrongAdminPassword123' });
    const authHeader = `Bearer ${loginRes.body.token}`;

    // CSV export
    const csvRes = await request(app)
      .get('/api/admin/contracts/export.csv')
      .set('Authorization', authHeader);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers['content-type'], /text\/csv/);
    assert.match(csvRes.text, /Contract No,Created At/);
    assert.match(csvRes.text, /निखिल पाटील/);
    assert.match(csvRes.text, /125000/);

    // Excel (.xlsx) export
    const xlsxRes = await request(app)
      .get('/api/admin/contracts/export.xlsx')
      .set('Authorization', authHeader)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    assert.equal(xlsxRes.status, 200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body);
    assert.ok(wb.getWorksheet('Contracts'));
    assert.ok(wb.getWorksheet('Workflow Sessions'));
    assert.ok(wb.getWorksheet('Marketing Campaigns'));
    assert.equal(wb.getWorksheet('Contracts').rowCount, 2);

    // Google Sheets Apps Script Webhook sync
    await request(app)
      .put('/api/admin/integrations/google-sheets')
      .set('Authorization', authHeader)
      .send({
        webhookUrl: 'https://script.google.com/macros/s/test123/exec',
        tabName: 'SurakshaContracts',
      });

    const syncRes = await request(app)
      .post('/api/admin/integrations/google-sheets/sync')
      .set('Authorization', authHeader)
      .send({});
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.body.synced, true);
    assert.equal(syncRes.body.mode, 'apps_script_webhook');
    assert.equal(syncRes.body.rowCount, 1);

    const webhookCall = fetchCalls.find((c) => c.url.includes('script.google.com'));
    assert.ok(webhookCall);
    const sentBody = JSON.parse(webhookCall.opts.body);
    assert.equal(sentBody.tabName, 'SurakshaContracts');
    assert.equal(sentBody.rows.length, 1);

    // Google Sheets Service Account JWT sync path
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const saService = new GoogleSheetsService({
      config: {
        googleSheets: {
          spreadsheetId: 'sheet_id_abc',
          tabName: 'Contracts',
          clientEmail: 'svc@test.iam.gserviceaccount.com',
          privateKey,
        },
      },
      db,
      fetchImpl: fetchMock,
    });
    const saResult = await saService.syncContracts([]);
    assert.equal(saResult.mode, 'service_account');
    assert.ok(fetchCalls.some((c) => c.url.includes('sheets.googleapis.com')));
  });

  it('lists Meta templates, filters opted-out contacts, and launches WhatsApp marketing campaigns', async () => {
    const { app, appSecret, waPosts, waGets } = setupAdminTestApp();
    await seedContractViaWebhook(app, appSecret, {
      flow_token: 'sp_919511733122_m1',
      wamid: 'wamid.m.1',
      owner_name: 'Nikhil',
      owner_phone: '919511733122',
    });
    await seedContractViaWebhook(app, appSecret, {
      flow_token: 'sp_919822223333_m2',
      wamid: 'wamid.m.2',
      owner_name: 'Opted Out User',
      owner_phone: '919822223333',
    });

    const loginRes = await request(app)
      .post('/api/admin/auth/login')
      .send({ username: 'admin', password: 'StrongAdminPassword123' });
    const authHeader = `Bearer ${loginRes.body.token}`;

    // Opt-out second contract customer
    const listRes = await request(app)
      .get('/api/admin/contracts')
      .set('Authorization', authHeader);
    const optOutContract = listRes.body.items.find((c) => c.customerPhone === '919822223333');
    await request(app)
      .patch(`/api/admin/contracts/${optOutContract.contractNumber}`)
      .set('Authorization', authHeader)
      .send({ marketingOptOut: true });

    // Fetch Meta templates
    const tplRes = await request(app)
      .get('/api/admin/marketing/templates')
      .set('Authorization', authHeader);
    assert.equal(tplRes.status, 200);
    assert.equal(tplRes.body.items[0].name, 'suraksha_promo_offer');
    assert.equal(waGets[0].url, '/1190357203574642/message_templates');

    // Launch marketing campaign using DB audience (should skip opted-out user)
    const postsBefore = waPosts.length;
    const campRes = await request(app)
      .post('/api/admin/marketing/campaigns')
      .set('Authorization', authHeader)
      .send({
        name: 'Monsoon Contractor Outreach',
        messageType: 'template',
        templateName: 'suraksha_promo_offer',
        languageCode: 'en',
        bodyParams: ['{{name}}'],
        useAudienceFromDb: true,
        delayMs: 0,
      });

    assert.equal(campRes.status, 201);
    assert.equal(campRes.body.campaign.stats.total, 1);
    assert.equal(campRes.body.campaign.stats.sent, 1);
    assert.equal(waPosts.length, postsBefore + 1);
    const sentTemplatePayload = waPosts[waPosts.length - 1].body;
    assert.equal(sentTemplatePayload.type, 'template');
    assert.equal(sentTemplatePayload.to, '919511733122');
    assert.equal(sentTemplatePayload.template.name, 'suraksha_promo_offer');
    assert.equal(sentTemplatePayload.template.components[0].parameters[0].text, 'Nikhil');

    const campaignsList = await request(app)
      .get('/api/admin/marketing/campaigns')
      .set('Authorization', authHeader);
    assert.equal(campaignsList.status, 200);
    assert.equal(campaignsList.body.total, 1);
  });

  it('validates Percentage and Per Unit rates on Admin PATCH and regenerates PDF', async () => {
    const { app, appSecret } = setupAdminTestApp();
    await seedContractViaWebhook(app, appSecret, {
      flow_token: 'sp_919511733122_furn',
      wamid: 'wamid.furn.1',
      work_type: 'Furniture',
      contract_type: 'Labour Only',
      measurement_type: 'Percentage',
      rate: '',
      percentage_rate: '20',
      rate_unit: '%',
      owner_name: 'Vikram',
    });

    const loginRes = await request(app)
      .post('/api/admin/auth/login')
      .send({ username: 'admin', password: 'StrongAdminPassword123' });
    const authHeader = `Bearer ${loginRes.body.token}`;

    const listRes = await request(app)
      .get('/api/admin/contracts?workType=Furniture')
      .set('Authorization', authHeader);
    assert.equal(listRes.body.total, 1);
    const cn = listRes.body.items[0].contractNumber;

    const badPctRes = await request(app)
      .patch(`/api/admin/contracts/${cn}`)
      .set('Authorization', authHeader)
      .send({ rate: '125' });
    assert.equal(badPctRes.status, 400);

    const okPctRes = await request(app)
      .patch(`/api/admin/contracts/${cn}`)
      .set('Authorization', authHeader)
      .send({ rate: '18.5%', regeneratePdf: true });
    assert.equal(okPctRes.status, 200);
    assert.equal(okPctRes.body.contract.rate, '18.5');
    assert.equal(okPctRes.body.contract.rateUnit, '%');
  });
});
