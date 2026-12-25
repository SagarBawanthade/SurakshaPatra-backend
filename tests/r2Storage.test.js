import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import request from 'supertest';
import { ObjectId } from 'mongodb';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';

import { createApp } from '../src/app.js';
import { loadConfig, validateConfig } from '../src/config/index.js';
import { MongoDatabase } from '../src/db/index.js';
import { createPdfStorage, resolvePdfStorageProvider, R2PdfStorage } from '../src/storage/index.js';
import { createLogger, redact } from '../src/utils/logger.js';
import { computeSignature } from '../src/middleware/signatureVerification.js';

function createFakeR2Client() {
  const objects = new Map();
  const sentCommands = [];

  const s3Client = {
    async send(command) {
      sentCommands.push(command);
      if (command instanceof PutObjectCommand) {
        const key = command.input.Key;
        objects.set(`${command.input.Bucket}/${key}`, {
          bucket: command.input.Bucket,
          key,
          body: Buffer.from(command.input.Body),
          contentType: command.input.ContentType,
          contentDisposition: command.input.ContentDisposition,
          metadata: command.input.Metadata,
        });
        return { ETag: '"mock-etag-123"' };
      }
      if (command instanceof GetObjectCommand) {
        const entry = objects.get(`${command.input.Bucket}/${command.input.Key}`);
        if (!entry) {
          throw new Error(`NoSuchKey: ${command.input.Key}`);
        }
        return {
          Body: {
            async transformToByteArray() {
              return new Uint8Array(entry.body);
            },
          },
        };
      }
      throw new Error(`Unsupported command: ${command.constructor.name}`);
    },
  };

  async function presigner(_client, command, opts) {
    return `https://signed.example.r2.dev/${command.input.Bucket}/${command.input.Key}?X-Amz-Expires=${opts.expiresIn}`;
  }

  return { s3Client, presigner, objects, sentCommands };
}

function createMinimalFakeMongo() {
  const cols = new Map();
  const gridfsUploads = [];

  function colData(name) {
    if (!cols.has(name)) cols.set(name, []);
    return cols.get(name);
  }

  function getNested(obj, pathStr) {
    return pathStr.split('.').reduce((acc, p) => (acc ? acc[p] : undefined), obj);
  }

  function setNested(obj, pathStr, val) {
    const parts = pathStr.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = val;
  }

  function matches(doc, query = {}) {
    return Object.entries(query).every(([k, v]) => {
      if (k === '$or') return v.some((branch) => matches(doc, branch));
      const actual = getNested(doc, k);
      if (v instanceof ObjectId && actual instanceof ObjectId) return v.equals(actual);
      return actual === v;
    });
  }

  function clone(val) {
    if (val === null || val === undefined || typeof val !== 'object') return val;
    if (val instanceof ObjectId) return new ObjectId(val.toHexString());
    if (val instanceof Date) return new Date(val.getTime());
    if (Buffer.isBuffer(val)) return Buffer.from(val);
    if (Array.isArray(val)) return val.map(clone);
    const out = {};
    for (const [k, v] of Object.entries(val)) out[k] = clone(v);
    return out;
  }

  const client = {
    async connect() {},
    async close() {},
    db() {
      return {
        async command() {
          return { ok: 1 };
        },
        collection(name) {
          return {
            async createIndex() {
              return 'idx';
            },
            async insertOne(doc) {
              const d = clone(doc);
              if (!d._id) d._id = new ObjectId();
              colData(name).push(d);
              return { insertedId: d._id };
            },
            async findOne(query) {
              const found = colData(name).find((d) => matches(d, query));
              return found ? clone(found) : null;
            },
            async updateOne(filter, update, options = {}) {
              let target = colData(name).find((d) => matches(d, filter));
              if (!target) {
                if (!options.upsert) return { matchedCount: 0 };
                target = { _id: new ObjectId(), ...(update.$setOnInsert ? clone(update.$setOnInsert) : {}) };
                if (update.$set) {
                  for (const [k, v] of Object.entries(update.$set)) setNested(target, k, clone(v));
                }
                colData(name).push(target);
                return { upsertedCount: 1 };
              }
              if (update.$set) {
                for (const [k, v] of Object.entries(update.$set)) setNested(target, k, clone(v));
              }
              return { matchedCount: 1 };
            },
            async updateMany() {
              return { matchedCount: 0 };
            },
            find(query = {}) {
              const rows = colData(name).filter((d) => matches(d, query)).map(clone);
              return {
                sort() {
                  return this;
                },
                limit() {
                  return this;
                },
                async toArray() {
                  return rows;
                },
              };
            },
          };
        },
      };
    },
  };

  function bucketFactory() {
    return {
      openUploadStream(filename) {
        gridfsUploads.push(filename);
        const s = new PassThrough();
        s.id = new ObjectId();
        return s;
      },
    };
  }

  return { client, bucketFactory, cols, gridfsUploads };
}

describe('Cloudflare R2 PDF storage integration', () => {
  it('resolves PDF storage provider cleanly, validates R2 config, and redacts R2 secrets', () => {
    const r2Cfg = loadConfig(
      {
        database: { provider: 'auto', mongodbUri: 'mongodb+srv://u:p@c.mongodb.net/' },
        storage: {
          pdfStorageProvider: 'auto',
          r2: {
            accountId: 'acc123',
            bucket: 'surakshapatra-contracts',
            accessKeyId: 'r2_key',
            secretAccessKey: 'r2_secret',
          },
        },
      },
      {},
    );
    assert.equal(resolvePdfStorageProvider(r2Cfg), 'r2');
    const storage = createPdfStorage({ config: r2Cfg });
    assert.ok(storage instanceof R2PdfStorage);
    assert.equal(storage.endpoint, 'https://acc123.r2.cloudflarestorage.com');

    const gridfsCfg = loadConfig(
      {
        database: { provider: 'auto', mongodbUri: 'mongodb+srv://u:p@c.mongodb.net/' },
        storage: { pdfStorageProvider: 'auto' },
      },
      {},
    );
    assert.equal(resolvePdfStorageProvider(gridfsCfg), 'gridfs');

    const aliasCfg = loadConfig(
      {},
      {
        R2_PUBLIC_URL: 'pub-alias123.r2.dev/',
      },
    );
    assert.equal(aliasCfg.storage.r2.publicBaseUrl, 'https://pub-alias123.r2.dev');

    const missingR2Cfg = loadConfig(
      {
        whatsapp: { verifyToken: 't', accessToken: 'a', phoneNumberId: '1', appSecret: 's' },
        storage: { pdfStorageProvider: 'r2' },
      },
      {},
    );
    const missing = validateConfig(missingR2Cfg);
    assert.ok(missing.includes('R2_ACCOUNT_ID or R2_ENDPOINT'));
    assert.ok(missing.includes('R2_BUCKET'));
    assert.ok(missing.includes('R2_ACCESS_KEY_ID'));
    assert.ok(missing.includes('R2_SECRET_ACCESS_KEY'));

    const safe = redact({ accessKeyId: 'ak', secretAccessKey: 'sk' });
    assert.equal(safe.accessKeyId, '[REDACTED]');
    assert.equal(safe.secretAccessKey, '[REDACTED]');
  });

  it('uploads, downloads, and presigns PDFs in R2 with sanitized metadata', async () => {
    const { s3Client, presigner, objects } = createFakeR2Client();
    const r2 = new R2PdfStorage({
      accountId: 'acct_xyz',
      bucket: 'surakshapatra-pdfs',
      accessKeyId: 'ak',
      secretAccessKey: 'sk',
      keyPrefix: 'contracts',
      publicBaseUrl: 'https://cdn.surakshapatra.in/',
      signedUrlTtlSeconds: 600,
      s3Client,
      presigner,
    });

    const pdfBuf = Buffer.from('%PDF-1.4\n%Test R2 PDF\n%%EOF');
    const uploaded = await r2.uploadPdf({
      fileName: 'SurakshaPatra_Civil_LumpSum_SP-20261225-001.pdf',
      buffer: pdfBuf,
      contractNumber: 'SP-20261225-001',
      flowToken: 'sp_9195_tok1',
      customerPhone: '919511733122',
      workType: 'Civil',
      ownerName: 'निखिल पाटील', // non-ASCII must be sanitized safely for S3 headers
      generatedAt: new Date('2026-12-25T10:00:00Z'),
    });

    assert.equal(uploaded.storage, 'r2');
    assert.equal(uploaded.bucket, 'surakshapatra-pdfs');
    assert.equal(uploaded.endpoint, undefined);
    assert.equal(uploaded.key, 'contracts/2026/12/SurakshaPatra_Civil_LumpSum_SP-20261225-001.pdf');
    assert.equal(uploaded.url, 'https://cdn.surakshapatra.in/contracts/2026/12/SurakshaPatra_Civil_LumpSum_SP-20261225-001.pdf');
    assert.equal(uploaded.publicUrl, 'https://cdn.surakshapatra.in/contracts/2026/12/SurakshaPatra_Civil_LumpSum_SP-20261225-001.pdf');
    assert.equal(uploaded.etag, '"mock-etag-123"');
    assert.equal(objects.size, 1);

    const downloaded = await r2.downloadPdfBuffer(uploaded.key);
    assert.deepEqual(downloaded, pdfBuf);

    const signed = await r2.getSignedDownloadUrl(uploaded.key);
    assert.match(signed, /https:\/\/signed\.example\.r2\.dev\/surakshapatra-pdfs\/contracts\/2026\/12\/.*X-Amz-Expires=600/);
  });

  it('stores metadata in MongoDB Atlas and PDF binary in R2 without duplicating GridFS chunks, and recovers from R2 on retry', async () => {
    const { client, bucketFactory, gridfsUploads } = createMinimalFakeMongo();
    const mongoDb = new MongoDatabase({
      uri: 'mongodb+srv://u:p@cluster.mongodb.net/',
      client,
      bucketFactory,
    });
    await mongoDb.init();

    const { s3Client, presigner, objects } = createFakeR2Client();
    const r2 = new R2PdfStorage({
      accountId: 'acct_prod',
      bucket: 'surakshapatra-prod',
      accessKeyId: 'ak',
      secretAccessKey: 'sk',
      publicBaseUrl: 'pub-prod123.r2.dev/',
      s3Client,
      presigner,
    });

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-r2-int-'));
    const appSecret = 'r2_webhook_secret';
    let failUploadOnce = true;
    let pdfGenCount = 0;
    const sentDocuments = [];

    const mockWhatsapp = {
      async sendTextMessage() {
        return { messages: [{ id: 'wamid.txt' }] };
      },
      async sendFlowMessage() {
        return { messages: [{ id: 'wamid.flow' }] };
      },
      async uploadMedia() {
        if (failUploadOnce) {
          failUploadOnce = false;
          throw new Error('Transient WhatsApp upload timeout');
        }
        return { id: 'media_r2_ok' };
      },
      async sendDocumentMessage(args) {
        sentDocuments.push(args);
        return { messages: [{ id: 'wamid.doc.r2' }] };
      },
    };

    const mockPdfGen = {
      async generateContractPdf(data) {
        pdfGenCount += 1;
        fs.mkdirSync(tempDir, { recursive: true });
        const fileName = `SurakshaPatra_${data.workType}_${data.contractNumber}.pdf`;
        const filePath = path.join(tempDir, fileName);
        const buffer = Buffer.from(`%PDF-1.4\n%R2 Contract ${data.contractNumber}\n%%EOF`);
        fs.writeFileSync(filePath, buffer);
        return { filePath, fileName, buffer };
      },
      async close() {},
    };

    const app = createApp({
      config: loadConfig(
        {
          logging: { level: 'silent' },
          whatsapp: { verifyToken: 'v', appSecret, accessToken: 'a', phoneNumberId: '1580546558466606' },
        },
        {},
      ),
      logger: createLogger('silent'),
      db: mongoDb,
      pdfStorage: r2,
      pdfStorageProvider: 'r2',
      whatsappClient: mockWhatsapp,
      pdfGenerator: mockPdfGen,
    });

    try {
      const healthRes = await request(app).get('/health');
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.body.pdfStorage, 'r2');

      const flowResponse = {
        flow_token: 'sp_919511733122_r2_flow_1',
        submission_stage: 'Final',
        work_type: 'Plumbing',
        contract_type: 'Labour Only',
        measurement_type: 'Lumpsum',
        rate: '68000',
        owner_name: 'Nikhil',
        owner_phone: '919511733122',
        owner_address: 'Pune',
        contractor_name: 'Suresh',
        contractor_phone: '919822223333',
        contractor_address: 'Pune',
      };

      const makeWebhook = (id) =>
        JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [
            {
              id: '1190357203574642',
              changes: [
                {
                  field: 'messages',
                  value: {
                    messaging_product: 'whatsapp',
                    messages: [
                      {
                        id,
                        from: '919511733122',
                        type: 'interactive',
                        interactive: {
                          type: 'nfm_reply',
                          nfm_reply: { name: 'flow', body: 'Sent', response_json: JSON.stringify(flowResponse) },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        });

      // Attempt 1: PDF generated + uploaded to R2, then WhatsApp /media transiently fails
      const body1 = makeWebhook('wamid.r2.1');
      await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(body1), appSecret))
        .send(body1);
      await app.locals.flushWebhookTasks();

      assert.equal(pdfGenCount, 1);
      assert.equal(objects.size, 1);
      assert.equal(gridfsUploads.length, 0);

      // Delete local PDF file to simulate container restart before retry
      const [firstContract] = await mongoDb.listContracts();
      assert.equal(firstContract.pdf_storage, 'r2');
      assert.equal(firstContract.deliveryStatus, 'failed');
      fs.rmSync(firstContract.pdf_path, { force: true });

      // Attempt 2: Retry recovers PDF directly from Cloudflare R2 without regenerating or re-uploading to R2
      const body2 = makeWebhook('wamid.r2.2');
      await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(body2), appSecret))
        .send(body2);
      await app.locals.flushWebhookTasks();

      assert.equal(pdfGenCount, 1);
      assert.equal(objects.size, 1);
      assert.equal(gridfsUploads.length, 0);
      assert.equal(sentDocuments.length, 1);

      const [finalContract] = await mongoDb.listContracts();
      assert.equal(finalContract.deliveryStatus, 'sent');
      assert.equal(finalContract.pdf.storage, 'r2');
      assert.equal(finalContract.pdf.bucket, 'surakshapatra-prod');
      assert.equal(finalContract.pdf.endpoint, undefined);
      assert.match(finalContract.pdf.key, /^contracts\/\d{4}\/\d{2}\/SurakshaPatra_Plumbing_SP-/);
      const expectedUrl = `https://pub-prod123.r2.dev/${finalContract.pdf.key}`;
      assert.equal(finalContract.pdf.url, expectedUrl);
      assert.equal(finalContract.pdf.publicUrl, expectedUrl);
      assert.equal(finalContract.pdfUrl, expectedUrl);
      assert.equal(finalContract.pdf_url, expectedUrl);

      const session = await mongoDb.getWorkflowSessionByFlowToken('sp_919511733122_r2_flow_1');
      assert.equal(session.contract.pdfUrl, expectedUrl);
      assert.equal(session.contract.pdf.url, expectedUrl);
      assert.equal(session.contract.pdf.endpoint, undefined);
    } finally {
      await app.locals.shutdown();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
