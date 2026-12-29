import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import request from 'supertest';
import { ObjectId } from 'mongodb';

import { createApp } from '../src/app.js';
import { loadConfig, validateConfig } from '../src/config/index.js';
import { createDatabase, resolveDatabaseProvider, MongoDatabase } from '../src/db/index.js';
import { createLogger, redact } from '../src/utils/logger.js';
import { computeSignature } from '../src/middleware/signatureVerification.js';

function cloneBson(value) {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (value instanceof ObjectId) return new ObjectId(value.toHexString());
  if (value instanceof Date) return new Date(value.getTime());
  if (Buffer.isBuffer(value)) return Buffer.from(value);
  if (Array.isArray(value)) return value.map(cloneBson);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = cloneBson(v);
  }
  return out;
}

function getNestedValue(obj, dottedPath) {
  return dottedPath.split('.').reduce((acc, part) => (acc ? acc[part] : undefined), obj);
}

function setNestedValue(obj, dottedPath, value) {
  const parts = dottedPath.split('.');
  let curr = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (!curr[key] || typeof curr[key] !== 'object') {
      curr[key] = {};
    }
    curr = curr[key];
  }
  curr[parts[parts.length - 1]] = value;
}

function matchesQuery(doc, query = {}) {
  for (const [key, expected] of Object.entries(query)) {
    if (key === '$or') {
      if (!expected.some((branch) => matchesQuery(doc, branch))) return false;
      continue;
    }
    const actual = getNestedValue(doc, key);
    if (expected instanceof ObjectId && actual instanceof ObjectId) {
      if (!expected.equals(actual)) return false;
    } else if (actual !== expected) {
      return false;
    }
  }
  return true;
}

function createFakeMongoClient() {
  const store = {
    collections: new Map(),
    gridfs: new Map(),
  };

  function getCollectionData(name) {
    if (!store.collections.has(name)) {
      store.collections.set(name, { docs: [], indexes: [] });
    }
    return store.collections.get(name);
  }

  function checkUniqueViolations(colData, candidate) {
    for (const idx of colData.indexes) {
      if (!idx.options?.unique) continue;
      const fields = Object.keys(idx.spec);
      const partialField = idx.options.partialFilterExpression
        ? Object.keys(idx.options.partialFilterExpression)[0]
        : null;
      if (partialField && typeof getNestedValue(candidate, partialField) !== 'string') {
        continue;
      }
      const conflict = colData.docs.some((existing) =>
        fields.every((field) => getNestedValue(existing, field) === getNestedValue(candidate, field)),
      );
      if (conflict) {
        const err = new Error('E11000 duplicate key error');
        err.code = 11000;
        throw err;
      }
    }
  }

  function makeCollection(name) {
    return {
      async createIndex(spec, options = {}) {
        getCollectionData(name).indexes.push({ spec, options });
        return `${name}_idx`;
      },
      async insertOne(doc) {
        const colData = getCollectionData(name);
        const clone = cloneBson(doc);
        if (!clone._id) clone._id = new ObjectId();
        checkUniqueViolations(colData, clone);
        colData.docs.push(clone);
        return { insertedId: clone._id };
      },
      async findOne(query) {
        const colData = getCollectionData(name);
        const found = colData.docs.find((d) => matchesQuery(d, query));
        return found ? cloneBson(found) : null;
      },
      async deleteOne(query) {
        const colData = getCollectionData(name);
        const idx = colData.docs.findIndex((d) => matchesQuery(d, query));
        if (idx === -1) return { deletedCount: 0 };
        colData.docs.splice(idx, 1);
        return { deletedCount: 1 };
      },
      async updateOne(filter, update, options = {}) {
        const colData = getCollectionData(name);
        let target = colData.docs.find((d) => matchesQuery(d, filter));
        if (!target) {
          if (!options.upsert) return { matchedCount: 0, modifiedCount: 0 };
          target = { _id: new ObjectId(), ...(update.$setOnInsert ? cloneBson(update.$setOnInsert) : {}) };
          if (update.$set) {
            for (const [k, v] of Object.entries(update.$set)) {
              setNestedValue(target, k, cloneBson(v));
            }
          }
          checkUniqueViolations(colData, target);
          colData.docs.push(target);
          return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
        }
        if (update.$set) {
          for (const [k, v] of Object.entries(update.$set)) {
            setNestedValue(target, k, cloneBson(v));
          }
        }
        if (update.$push) {
          for (const [k, v] of Object.entries(update.$push)) {
            const arr = getNestedValue(target, k) || [];
            arr.push(cloneBson(v));
            setNestedValue(target, k, arr);
          }
        }
        return { matchedCount: 1, modifiedCount: 1 };
      },
      async updateMany(filter, update) {
        const colData = getCollectionData(name);
        let modified = 0;
        for (const target of colData.docs) {
          if (!matchesQuery(target, filter)) continue;
          if (update.$set) {
            for (const [k, v] of Object.entries(update.$set)) {
              setNestedValue(target, k, cloneBson(v));
            }
          }
          if (update.$push) {
            for (const [k, v] of Object.entries(update.$push)) {
              const arr = getNestedValue(target, k) || [];
              arr.push(cloneBson(v));
              setNestedValue(target, k, arr);
            }
          }
          modified += 1;
        }
        return { matchedCount: modified, modifiedCount: modified };
      },
      find(query = {}) {
        const colData = getCollectionData(name);
        let results = colData.docs.filter((d) => matchesQuery(d, query)).map((d) => cloneBson(d));
        return {
          sort(sortSpec) {
            const [[field, dir]] = Object.entries(sortSpec);
            results.sort((a, b) => {
              const av = getNestedValue(a, field);
              const bv = getNestedValue(b, field);
              if (av === bv) return 0;
              return (av > bv ? 1 : -1) * dir;
            });
            return this;
          },
          limit(n) {
            results = results.slice(0, n);
            return this;
          },
          async toArray() {
            return results;
          },
        };
      },
    };
  }

  function bucketFactory(_db, bucketName) {
    if (!store.gridfs.has(bucketName)) {
      store.gridfs.set(bucketName, new Map());
    }
    const filesMap = store.gridfs.get(bucketName);

    return {
      openUploadStream(filename, options = {}) {
        const id = new ObjectId();
        const chunks = [];
        const stream = new PassThrough();
        stream.id = id;
        stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        stream.on('finish', () => {
          filesMap.set(id.toString(), {
            _id: id,
            filename,
            metadata: options.metadata || {},
            buffer: Buffer.concat(chunks),
          });
        });
        return stream;
      },
      openDownloadStream(id) {
        const stream = new PassThrough();
        queueMicrotask(() => {
          const entry = filesMap.get(id.toString());
          if (!entry) {
            stream.emit('error', new Error(`GridFS file ${id} not found`));
            return;
          }
          stream.end(entry.buffer);
        });
        return stream;
      },
    };
  }

  const client = {
    connected: false,
    closed: false,
    async connect() {
      this.connected = true;
    },
    db() {
      return {
        async command() {
          return { ok: 1 };
        },
        collection(name) {
          return makeCollection(name);
        },
      };
    },
    async close() {
      this.closed = true;
    },
  };

  return { client, bucketFactory, store };
}

describe('MongoDatabase & Atlas persistence', () => {
  it('selects mongodb vs sqlite cleanly via resolveDatabaseProvider and validates MONGODB_URI', () => {
    const sqliteCfg = loadConfig({ database: { provider: 'auto', mongodbUri: '' } }, {});
    assert.equal(resolveDatabaseProvider(sqliteCfg), 'sqlite');

    const mongoAutoCfg = loadConfig(
      {
        database: {
          provider: 'auto',
          mongodbUri: 'mongodb+srv://user:pass@cluster0.example.mongodb.net/?retryWrites=true',
        },
      },
      {},
    );
    assert.equal(resolveDatabaseProvider(mongoAutoCfg), 'mongodb');
    const createdMongo = createDatabase({ config: mongoAutoCfg });
    assert.ok(createdMongo instanceof MongoDatabase);

    const missingUriCfg = loadConfig(
      {
        whatsapp: {
          verifyToken: 'tok',
          accessToken: 'acc',
          phoneNumberId: '123',
          appSecret: 'sec',
        },
        database: { provider: 'mongodb', mongodbUri: '' },
      },
      {},
    );
    assert.ok(validateConfig(missingUriCfg).includes('MONGODB_URI'));

    const redacted = redact({
      mongodbUri: 'mongodb+srv://secret:pass@cluster0.mongodb.net',
      mongodb_uri: 'mongodb+srv://secret:pass@cluster0.mongodb.net',
    });
    assert.equal(redacted.mongodbUri, '[REDACTED]');
    assert.equal(redacted.mongodb_uri, '[REDACTED]');
  });

  it('stores full workflow sessions, user Flow responses, statuses, and PDF binary in GridFS', async () => {
    const { client, bucketFactory, store } = createFakeMongoClient();
    const mongoDb = new MongoDatabase({
      uri: 'mongodb+srv://test:test@cluster.example.mongodb.net/',
      dbName: 'surakshapatra_test',
      pdfBucketName: 'contract_pdfs',
      client,
      bucketFactory,
    });
    await mongoDb.init();

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-mongo-int-'));
    const appSecret = 'mongo_test_secret';
    const whatsappCalls = { texts: [], flows: [], uploads: [], documents: [] };

    const mockWhatsappClient = {
      async sendTextMessage(args) {
        whatsappCalls.texts.push(args);
        return { messages: [{ id: `wamid.txt.${whatsappCalls.texts.length}` }] };
      },
      async sendFlowMessage(args) {
        whatsappCalls.flows.push(args);
        return { messages: [{ id: `wamid.flow.${whatsappCalls.flows.length}` }] };
      },
      async uploadMedia(args) {
        whatsappCalls.uploads.push(args);
        return { id: `media_${whatsappCalls.uploads.length}` };
      },
      async sendDocumentMessage(args) {
        whatsappCalls.documents.push(args);
        return { messages: [{ id: `wamid.doc.${whatsappCalls.documents.length}` }] };
      },
    };

    const mockPdfGenerator = {
      async generateContractPdf(data) {
        fs.mkdirSync(tempDir, { recursive: true });
        const fileName = `SurakshaPatra_${data.workType}_${data.contractNumber}.pdf`;
        const filePath = path.join(tempDir, fileName);
        const buffer = Buffer.from(`%PDF-1.4\n%Suraksha Patra Contract ${data.contractNumber}\n%%EOF`);
        fs.writeFileSync(filePath, buffer);
        return { filePath, fileName, buffer };
      },
      async close() {},
    };

    const config = loadConfig(
      {
        logging: { level: 'silent' },
        whatsapp: {
          verifyToken: 'verify',
          appSecret,
          accessToken: 'dummy',
          phoneNumberId: '1580546558466606',
          validateSignature: true,
        },
        flow: {
          id: '1186446627215685',
          name: 'SurakshaPatra',
          mode: 'published',
          initialScreen: 'WORK_TYPE_SELECTION',
        },
        storage: { dbPath: ':memory:', pdfOutputDir: tempDir },
      },
      {},
    );

    const app = createApp({
      config,
      logger: createLogger('silent'),
      db: mongoDb,
      pdfStorage: null,
      pdfStorageProvider: 'gridfs',
      whatsappClient: mockWhatsappClient,
      pdfGenerator: mockPdfGenerator,
    });

    try {
      const healthRes = await request(app).get('/health');
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.body.service, 'surakshapatra-whatsapp-backend');

      // 1. User initiates workflow with HI
      const hiPayload = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: '1190357203574642',
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: '1580546558466606' },
                  contacts: [{ wa_id: '919511733122', profile: { name: 'Nikhil Patil' } }],
                  messages: [
                    {
                      id: 'wamid.hi.1',
                      from: '919511733122',
                      timestamp: '1700000001',
                      type: 'text',
                      text: { body: 'HI' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      });

      const hiRes = await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(hiPayload), appSecret))
        .send(hiPayload);
      assert.equal(hiRes.status, 200);

      // Duplicate HI webhook should be deduplicated atomically by Mongo unique index
      const dupHiRes = await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(hiPayload), appSecret))
        .send(hiPayload);
      assert.equal(dupHiRes.status, 200);

      await app.locals.flushWebhookTasks();

      assert.equal(whatsappCalls.flows.length, 1);
      const launchedFlowToken = whatsappCalls.flows[0].flowToken;
      assert.match(launchedFlowToken, /^sp_919511733122_/);

      // 2. Meta delivers flow status update
      const flowDeliveredPayload = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: '1190357203574642',
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: '1580546558466606' },
                  statuses: [
                    {
                      id: 'wamid.flow.1',
                      status: 'delivered',
                      recipient_id: '919511733122',
                      timestamp: '1700000002',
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
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(flowDeliveredPayload), appSecret))
        .send(flowDeliveredPayload);
      await app.locals.flushWebhookTasks();

      // 3. User submits full Flow form
      const flowResponse = {
        flow_token: launchedFlowToken,
        submission_stage: 'Final',
        work_type: 'Electrification',
        contract_type: 'Labour Only',
        measurement_type: 'Lumpsum',
        superstructure_floors: 'G+1',
        rate: '85000',
        rate_unit: 'Lumpsum',
        trade_s1: 'Concealed Conduit',
        trade_s2: 'Wiring Work',
        owner_name: 'Nikhil Patil',
        owner_age: '36',
        owner_phone: '919511733122',
        owner_address: 'Baner, Pune',
        contractor_name: 'Suresh Kale',
        contractor_age: '41',
        contractor_phone: '919822223333',
        contractor_address: 'Kothrud, Pune',
        contractor_license: 'EL-MH-2026-88',
        site_address: 'Plot 24, Baner',
        scope_notes: 'Main panel earthing included',
      };

      const submitPayload = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: '1190357203574642',
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: '1580546558466606' },
                  contacts: [{ wa_id: '919511733122', profile: { name: 'Nikhil Patil' } }],
                  messages: [
                    {
                      id: 'wamid.submit.1',
                      from: '919511733122',
                      timestamp: '1700000005',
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

      const submitRes = await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(submitPayload), appSecret))
        .send(submitPayload);
      assert.equal(submitRes.status, 200);
      await app.locals.flushWebhookTasks();

      // 4. Meta delivers PDF document read receipt
      const docReadPayload = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: '1190357203574642',
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: '1580546558466606' },
                  statuses: [
                    {
                      id: 'wamid.doc.1',
                      status: 'read',
                      recipient_id: '919511733122',
                      timestamp: '1700000009',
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
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(docReadPayload), appSecret))
        .send(docReadPayload);
      await app.locals.flushWebhookTasks();

      // Verify full workflow session captured in MongoDB
      const session = await mongoDb.getWorkflowSessionByFlowToken(launchedFlowToken);
      assert.ok(session);
      assert.equal(session.stage, 'sent');
      assert.equal(session.customerProfileName, 'Nikhil Patil');
      assert.equal(session.trigger.messageText, 'HI');
      assert.equal(session.outboundFlow.welcomeMessageId, 'wamid.txt.1');
      assert.equal(session.outboundFlow.flowMessageId, 'wamid.flow.1');
      assert.equal(session.submission.parsedPayload.site_address, 'Plot 24, Baner');
      assert.equal(session.submission.parsedPayload.scope_notes, 'Main panel earthing included');
      assert.equal(session.contract.documentMessageId, 'wamid.doc.1');
      assert.equal(session.messageStatuses.length, 2);
      assert.equal(session.messageStatuses[0].status, 'delivered');
      assert.equal(session.messageStatuses[1].status, 'read');

      // Verify contract document & GridFS PDF storage
      const contracts = await mongoDb.listContracts();
      assert.equal(contracts.length, 1);
      const saved = contracts[0];
      assert.equal(saved.deliveryStatus, 'sent');
      assert.equal(saved.customerProfileName, 'Nikhil Patil');
      assert.equal(saved.ownerDetails.name, 'Nikhil Patil');
      assert.equal(saved.contractorDetails.license, 'EL-MH-2026-88');
      assert.equal(saved.projectDetails.siteAddress, 'Plot 24, Baner');
      assert.equal(saved.rawFlowSubmission.rate, '85000');
      assert.equal(saved.whatsappDocumentMessageId, 'wamid.doc.1');
      assert.equal(saved.lastWhatsAppStatus, 'read');
      assert.equal(saved.pdf.storage, 'gridfs');
      assert.equal(saved.pdf.bucket, 'contract_pdfs');
      assert.equal(saved.pdf.contentType, 'application/pdf');
      assert.ok(saved.pdf.fileId);
      assert.ok(saved.pdf.sha256);

      // Verify PDF binary can be retrieved from GridFS even after deleting local file
      fs.rmSync(saved.pdf_path, { force: true });
      assert.equal(fs.existsSync(saved.pdf_path), false);
      const gridfsBuffer = await mongoDb.getContractPdfBuffer(saved);
      assert.ok(Buffer.isBuffer(gridfsBuffer));
      assert.match(gridfsBuffer.toString('utf8'), /%PDF-1\.4/);

      // Verify GridFS metadata includes contract & customer info
      const gridfsFiles = store.gridfs.get('contract_pdfs');
      assert.equal(gridfsFiles.size, 1);
      const storedFile = Array.from(gridfsFiles.values())[0];
      assert.equal(storedFile.metadata.contractNumber, saved.contractNumber);
      assert.equal(storedFile.metadata.ownerName, 'Nikhil Patil');
    } finally {
      await app.locals.shutdown();
      assert.equal(client.closed, true);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('retains user Draft submission data in workflow_sessions when draft PDF generation is rejected', async () => {
    const { client, bucketFactory } = createFakeMongoClient();
    const mongoDb = new MongoDatabase({
      uri: 'mongodb+srv://test:test@cluster.example.mongodb.net/',
      client,
      bucketFactory,
    });
    await mongoDb.init();

    const appSecret = 'mongo_draft_secret';
    const config = loadConfig(
      {
        logging: { level: 'silent' },
        whatsapp: {
          verifyToken: 'verify',
          appSecret,
          accessToken: 'dummy',
          phoneNumberId: '1580546558466606',
          validateSignature: true,
        },
      },
      {},
    );
    const app = createApp({
      config,
      logger: createLogger('silent'),
      db: mongoDb,
      pdfStorage: null,
      whatsappClient: {
        async sendTextMessage() {
          return { messages: [{ id: 'wamid.err.1' }] };
        },
        async sendFlowMessage() {
          return {};
        },
        async uploadMedia() {
          return {};
        },
        async sendDocumentMessage() {
          return {};
        },
      },
      pdfGenerator: { async generateContractPdf() {}, async close() {} },
    });

    try {
      const draftFlowToken = 'sp_919511733122_draft_tok';
      const draftPayload = JSON.stringify({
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
                      id: 'wamid.draft.mongo.1',
                      from: '919511733122',
                      type: 'interactive',
                      interactive: {
                        type: 'nfm_reply',
                        nfm_reply: {
                          name: 'flow',
                          body: 'Sent',
                          response_json: JSON.stringify({
                            flow_token: draftFlowToken,
                            submission_stage: 'Draft',
                            work_type: 'Civil',
                            owner_name: 'Draft User',
                          }),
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

      const res = await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(draftPayload), appSecret))
        .send(draftPayload);
      assert.equal(res.status, 200);
      await app.locals.flushWebhookTasks();

      const session = await mongoDb.getWorkflowSessionByFlowToken(draftFlowToken);
      assert.ok(session);
      assert.equal(session.stage, 'draft_rejected');
      assert.equal(session.submission.parsedPayload.owner_name, 'Draft User');
      assert.match(session.validationError.message, /Draft submissions/);
      assert.equal((await mongoDb.listContracts()).length, 0);
    } finally {
      await app.locals.shutdown();
    }
  });

  it('supports Admin CRUD, workflow queries, and live marketing campaign status tracking in MongoDB', async () => {
    const { client, bucketFactory } = createFakeMongoClient();
    const mongoDb = new MongoDatabase({
      uri: 'mongodb+srv://test:test@cluster.example.mongodb.net/',
      client,
      bucketFactory,
    });
    await mongoDb.init();

    await mongoDb.recordFlowLaunch({
      flowToken: 'sp_919511733122_crud1',
      customerPhone: '919511733122',
      customerProfileName: 'Nikhil',
      triggerWebhookEventId: 'wamid.trig.1',
      triggerMessageText: 'HI',
      welcomeMessageId: 'wamid.w.1',
      flowMessageId: 'wamid.f.1',
    });

    const { contract } = await mongoDb.createContractIfAbsent({
      contractNumber: 'SP-20261228-CRUD01',
      idempotencyKey: 'flow:sp_919511733122_crud1',
      webhookEventId: 'wamid.sub.1',
      flowToken: 'sp_919511733122_crud1',
      customerPhone: '919511733122',
      customerProfileName: 'Nikhil',
      workType: 'Civil',
      contractType: 'Labour Only',
      measurementType: 'Lumpsum',
      rate: '450000',
      ownerDetails: { name: 'Nikhil', phone: '919511733122', address: 'Pune' },
      contractorDetails: { name: 'Ramesh', phone: '919822223333', address: 'Pune' },
      rawResponseJson: { work_type: 'Civil' },
    });

    const queried = await mongoDb.queryContracts({ search: 'Nikhil', workType: 'Civil' });
    assert.equal(queried.total, 1);
    assert.equal(queried.stats.totalValue, 450000);

    const updated = await mongoDb.updateContractByNumber(
      contract.contractNumber,
      {
        rate: '510000',
        ownerDetails: { name: 'Nikhil Updated' },
        adminNotes: 'Updated from dashboard',
      },
      'nikhil-admin',
    );
    assert.equal(updated.rate, '510000');
    assert.equal(updated.ownerDetails.name, 'Nikhil Updated');
    assert.equal(updated.editHistory[0].editedBy, 'nikhil-admin');

    const details = await mongoDb.getContractDetails(contract.contractNumber);
    assert.equal(details.workflowSession.contract.rate, '510000');

    const contacts = await mongoDb.listMarketingContacts();
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0].phone, '919511733122');

    const camp = await mongoDb.createMarketingCampaign({
      name: 'New Year Promo',
      messageType: 'template',
      templateName: 'promo_v1',
      recipients: [{ phone: '919511733122', name: 'Nikhil', status: 'sent', messageId: 'wamid.cmp.1' }],
      stats: { total: 1, sent: 1, delivered: 0, read: 0, failed: 0 },
    });
    assert.equal(camp.status, 'sending');

    await mongoDb.recordMessageStatusUpdate({ messageId: 'wamid.cmp.1', status: 'read' });
    const updatedCamp = await mongoDb.getMarketingCampaignById(camp.campaignId);
    assert.equal(updatedCamp.stats.delivered, 1);
    assert.equal(updatedCamp.stats.read, 1);

    const deleted = await mongoDb.deleteContractByNumber(contract.contractNumber);
    assert.equal(deleted.contractNumber, contract.contractNumber);
    assert.equal((await mongoDb.queryContracts()).total, 0);

    await mongoDb.close();
  });
});
