import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/index.js';
import { createLogger } from '../src/utils/logger.js';
import { ContractDatabase } from '../src/db/database.js';
import { computeSignature } from '../src/middleware/signatureVerification.js';

function createMockWhatsAppClient() {
  const calls = {
    texts: [],
    flows: [],
    uploads: [],
    documents: [],
  };

  return {
    calls,
    async sendTextMessage(args) {
      calls.texts.push(args);
      return { messages: [{ id: `wamid.txt.${calls.texts.length}` }] };
    },
    async sendFlowMessage(args) {
      calls.flows.push(args);
      return { messages: [{ id: `wamid.flow.${calls.flows.length}` }] };
    },
    async uploadMedia(args) {
      calls.uploads.push(args);
      return { id: `media_${calls.uploads.length}` };
    },
    async sendDocumentMessage(args) {
      calls.documents.push(args);
      return { messages: [{ id: `wamid.doc.${calls.documents.length}` }] };
    },
  };
}

function createMockPdfGenerator(outputDir) {
  let count = 0;
  return {
    getCount: () => count,
    async generateContractPdf(contractData) {
      count += 1;
      fs.mkdirSync(outputDir, { recursive: true });
      const fileName = `${contractData.contractNumber}.pdf`;
      const filePath = path.join(outputDir, fileName);
      const buffer = Buffer.from(`%PDF-1.4\n%Mock PDF for ${contractData.contractNumber}`);
      fs.writeFileSync(filePath, buffer);
      return { filePath, fileName, buffer };
    },
    async close() {},
  };
}

function buildWebhookPayload(message) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA_ID_1',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              messages: [message],
            },
          },
        ],
      },
    ],
  };
}

describe('Webhook integration', () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  function setupTestApp() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-int-'));
    const appSecret = 'test_meta_app_secret';
    const verifyToken = 'test_verify_token';

    const config = loadConfig(
      {
        logging: { level: 'silent' },
        whatsapp: {
          verifyToken,
          appSecret,
          accessToken: 'dummy',
          phoneNumberId: '12345',
          validateSignature: true,
        },
        storage: {
          dbPath: ':memory:',
          pdfOutputDir: tempDir,
        },
      },
      {},
    );

    const db = new ContractDatabase(':memory:');
    const whatsappClient = createMockWhatsAppClient();
    const pdfGenerator = createMockPdfGenerator(tempDir);
    const logger = createLogger('silent');

    const app = createApp({
      config,
      logger,
      db,
      pdfStorage: null,
      whatsappClient,
      pdfGenerator,
    });

    cleanups.push(async () => {
      await app.locals.shutdown();
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    return { app, appSecret, verifyToken, db, whatsappClient, pdfGenerator };
  }

  it('verifies Meta webhook GET handshake and rejects invalid tokens', async () => {
    const { app, verifyToken } = setupTestApp();

    const okRes = await request(app)
      .get('/webhook')
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': verifyToken,
        'hub.challenge': 'challenge_12345',
      });

    assert.equal(okRes.status, 200);
    assert.equal(okRes.text, 'challenge_12345');

    const badRes = await request(app)
      .get('/webhook')
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'wrong_token',
        'hub.challenge': 'challenge_12345',
      });

    assert.equal(badRes.status, 403);
  });

  it('rejects POST /webhook with missing or invalid X-Hub-Signature-256', async () => {
    const { app } = setupTestApp();
    const payload = JSON.stringify(buildWebhookPayload({ id: 'm1', from: '911234', type: 'text' }));

    const noSig = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .send(payload);
    assert.equal(noSig.status, 403);

    const badSig = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', 'sha256=' + '0'.repeat(64))
      .send(payload);
    assert.equal(badSig.status, 403);
  });

  it('launches SurakshaPatra on greetings and natural triggers, deduplicating repeats', async () => {
    const { app, appSecret, whatsappClient } = setupTestApp();

    const triggers = [
      'hi',
      'START',
      'Hello!',
      'Namaste',
      'Start contract',
      'नमस्कार',
      'सुरक्षापत्र करार',
    ];
    for (const [idx, keyword] of triggers.entries()) {
      const body = JSON.stringify(
        buildWebhookPayload({
          id: `wamid.msg.${idx}`,
          from: '919876543210',
          timestamp: '1700000000',
          type: 'text',
          text: { body: keyword },
        }),
      );
      const sig = computeSignature(Buffer.from(body), appSecret);

      const res = await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', sig)
        .send(body);
      assert.equal(res.status, 200);
    }

    // Duplicate of wamid.msg.0 should be ignored
    const dupBody = JSON.stringify(
      buildWebhookPayload({
        id: 'wamid.msg.0',
        from: '919876543210',
        timestamp: '1700000000',
        type: 'text',
        text: { body: 'HI' },
      }),
    );
    const dupSig = computeSignature(Buffer.from(dupBody), appSecret);
    const dupRes = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', dupSig)
      .send(dupBody);
    assert.equal(dupRes.status, 200);

    await app.locals.flushWebhookTasks();

    assert.equal(whatsappClient.calls.texts.length, triggers.length);
    assert.equal(whatsappClient.calls.flows.length, triggers.length);
    assert.match(whatsappClient.calls.texts[0].body, /सुरक्षापत्र \(SurakshaPatra\) मध्ये आपले स्वागत आहे!/);
    assert.match(whatsappClient.calls.texts[0].body, /🤝 करार करा सोपा, काम करा निर्धास्त!/);
    assert.equal(whatsappClient.calls.flows[0].to, '919876543210');
    assert.equal(whatsappClient.calls.flows[0].headerText, 'सुरक्षापत्र – बांधकाम करारनामा');
    assert.match(
      whatsappClient.calls.flows[0].bodyText,
      /खालील फॉर्ममध्ये कामाची व्याप्ती, ठरलेले दर आणि मालक व कंत्राटदाराची माहिती भरा\./,
    );
    assert.equal(
      whatsappClient.calls.flows[0].footerText,
      'SurakshaPatra • स्टॅम्प पेपरवर छापण्यासाठी योग्य करारनामे',
    );
  });

  it('processes completed Flow submission, generates PDF once, uploads media, sends document, and stores in SQLite', async () => {
    const { app, appSecret, db, whatsappClient, pdfGenerator } = setupTestApp();

    const flowResponse = {
      flow_token: 'flow_tok_final_1',
      submission_stage: 'Final',
      work_type: 'Civil',
      contract_type: 'Labour Only',
      measurement_type: 'Lumpsum',
      civil_subcategories: ['Substructure', 'Superstructure'],
      superstructure_floors: 'G+1',
      rate: '',
      rate_unit: 'Lumpsum',
      substructure_rate: '200000',
      ground_floor_rate: '250000',
      floor_1_rate: '200000',
      owner_name: 'Aarav Sharma',
      owner_phone: '919876543210',
      owner_address: '12 MG Road, Pune',
      contractor_name: 'Ramesh Verma',
      contractor_phone: '919811112222',
      contractor_address: '45 Civil Lines, Pune',
    };

    const payload = buildWebhookPayload({
      id: 'wamid.flow.1',
      from: '919876543210',
      timestamp: '1700000001',
      type: 'interactive',
      interactive: {
        type: 'nfm_reply',
        nfm_reply: {
          name: 'flow',
          body: 'Sent',
          response_json: JSON.stringify(flowResponse),
        },
      },
    });

    const raw1 = JSON.stringify(payload);
    const res1 = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', computeSignature(Buffer.from(raw1), appSecret))
      .send(raw1);
    assert.equal(res1.status, 200);

    // Second delivery with a new wamid but same flow_token should NOT regenerate PDF
    const replayPayload = buildWebhookPayload({
      id: 'wamid.flow.2',
      from: '919876543210',
      timestamp: '1700000002',
      type: 'interactive',
      interactive: {
        type: 'nfm_reply',
        nfm_reply: {
          name: 'flow',
          body: 'Sent',
          response_json: JSON.stringify(flowResponse),
        },
      },
    });
    const raw2 = JSON.stringify(replayPayload);
    const res2 = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', computeSignature(Buffer.from(raw2), appSecret))
      .send(raw2);
    assert.equal(res2.status, 200);

    await app.locals.flushWebhookTasks();

    assert.equal(pdfGenerator.getCount(), 1);
    assert.equal(whatsappClient.calls.uploads.length, 1);
    assert.equal(whatsappClient.calls.documents.length, 1);
    assert.equal(whatsappClient.calls.documents[0].to, '919876543210');
    assert.match(whatsappClient.calls.documents[0].caption, /Suraksha Patra Construction Contract Ready/);
    assert.match(whatsappClient.calls.documents[0].caption, /SP-/);
    assert.match(whatsappClient.calls.documents[0].caption, /6,50,000/);

    const contracts = db.listContracts();
    assert.equal(contracts.length, 1);
    assert.equal(contracts[0].work_type, 'Civil');
    assert.equal(contracts[0].contract_type, 'Labour Only');
    assert.equal(contracts[0].measurement_type, 'Lumpsum');
    assert.equal(contracts[0].rate, '650000');
    assert.equal(contracts[0].delivery_status, 'sent');
  });

  it('does not generate PDF when Flow submission is marked Draft', async () => {
    const { app, appSecret, db, whatsappClient, pdfGenerator } = setupTestApp();

    const draftPayload = JSON.stringify(
      buildWebhookPayload({
        id: 'wamid.draft.1',
        from: '919876543210',
        timestamp: '1700000003',
        type: 'interactive',
        interactive: {
          type: 'nfm_reply',
          nfm_reply: {
            name: 'flow',
            body: 'Sent',
            response_json: JSON.stringify({
              flow_token: 'flow_tok_draft_1',
              submission_stage: 'Draft',
              work_type: 'Civil',
              contract_type: 'Labour Only',
              measurement_type: 'Lumpsum',
              rate: '450000',
              owner_name: 'Aarav',
              owner_phone: '919876543210',
              owner_address: 'Pune',
              contractor_name: 'Ramesh',
              contractor_phone: '919811112222',
              contractor_address: 'Pune',
            }),
          },
        },
      }),
    );

    const res = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', computeSignature(Buffer.from(draftPayload), appSecret))
      .send(draftPayload);

    assert.equal(res.status, 200);
    await app.locals.flushWebhookTasks();

    assert.equal(pdfGenerator.getCount(), 0);
    assert.equal(db.listContracts().length, 0);
    assert.equal(whatsappClient.calls.texts.length, 1);
    assert.match(whatsappClient.calls.texts[0].body, /Draft submissions/);
  });

  it('skips Meta sample webhook payload ABGGFlA5Fpa (16315551181) without calling outbound WhatsApp API', async () => {
    const { app, appSecret, whatsappClient } = setupTestApp();

    const samplePayload = JSON.stringify(
      buildWebhookPayload({
        id: 'ABGGFlA5Fpa',
        timestamp: '1504902988',
        from: '16315551181',
        from_user_id: 'US.13491208655302741918',
        type: 'text',
        text: { body: 'this is a text message' },
      }),
    );

    const res = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', computeSignature(Buffer.from(samplePayload), appSecret))
      .send(samplePayload);

    assert.equal(res.status, 200);
    await app.locals.flushWebhookTasks();

    assert.equal(whatsappClient.calls.texts.length, 0);
    assert.equal(whatsappClient.calls.flows.length, 0);
  });

  it('extracts normalized sender phone via contacts[].wa_id fallback and handles status updates', async () => {
    const { app, appSecret, whatsappClient } = setupTestApp();

    const statusOnly = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA_ID_1',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { phone_number_id: '12345' },
                statuses: [{ id: 'wamid.stat.1', status: 'delivered', recipient_id: '919999999999' }],
              },
            },
          ],
        },
      ],
    });

    const statusRes = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', computeSignature(Buffer.from(statusOnly), appSecret))
      .send(statusOnly);
    assert.equal(statusRes.status, 200);

    const contactFallback = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA_ID_1',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { phone_number_id: '12345' },
                contacts: [{ wa_id: '+919999999999', profile: { name: 'Customer' } }],
                messages: [
                  {
                    id: 'wamid.real.contact.1',
                    timestamp: '1700000010',
                    type: 'text',
                    text: { body: 'Hi' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const msgRes = await request(app)
      .post('/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', computeSignature(Buffer.from(contactFallback), appSecret))
      .send(contactFallback);
    assert.equal(msgRes.status, 200);

    await app.locals.flushWebhookTasks();

    assert.equal(whatsappClient.calls.texts.length, 1);
    assert.equal(whatsappClient.calls.texts[0].to, '919999999999');
    assert.equal(whatsappClient.calls.flows.length, 1);
    assert.equal(whatsappClient.calls.flows[0].to, '919999999999');
  });

  it('notifies customer politely when unexpected PDF failure occurs on Flow submission', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-fail-'));
    const appSecret = 'test_meta_app_secret';
    const config = loadConfig(
      {
        logging: { level: 'silent' },
        whatsapp: {
          verifyToken: 'tok',
          appSecret,
          accessToken: 'dummy',
          phoneNumberId: '12345',
          validateSignature: true,
        },
        storage: { dbPath: ':memory:', pdfOutputDir: tempDir },
      },
      {},
    );
    const db = new ContractDatabase(':memory:');
    const whatsappClient = createMockWhatsAppClient();
    const failingPdf = {
      async generateContractPdf() {
        throw new Error('Simulated Chromium crash');
      },
      async close() {},
    };
    const app = createApp({
      config,
      logger: createLogger('silent'),
      db,
      pdfStorage: null,
      whatsappClient,
      pdfGenerator: failingPdf,
    });

    try {
      const payload = JSON.stringify(
        buildWebhookPayload({
          id: 'wamid.fail.1',
          from: '919876543210',
          timestamp: '1700000099',
          type: 'interactive',
          interactive: {
            type: 'nfm_reply',
            nfm_reply: {
              name: 'flow',
              body: 'Sent',
              response_json: JSON.stringify({
                flow_token: 'flow_tok_fail_1',
                submission_stage: 'Final',
                work_type: 'Civil',
                contract_type: 'Labour Only',
                measurement_type: 'Lumpsum',
                substructure_rate: '200000',
                owner_name: 'Aarav',
                owner_phone: '919876543210',
                owner_address: 'Pune',
                contractor_name: 'Ramesh',
                contractor_phone: '919811112222',
                contractor_address: 'Pune',
              }),
            },
          },
        }),
      );

      const res = await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(payload), appSecret))
        .send(payload);
      assert.equal(res.status, 200);
      await app.locals.flushWebhookTasks();

      assert.equal(whatsappClient.calls.texts.length, 1);
      assert.match(whatsappClient.calls.texts[0].body, /temporary issue/i);
      const evt = db.getWebhookEvent('wamid.fail.1');
      assert.equal(evt.status, 'failed');
    } finally {
      await app.locals.shutdown();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('processes Electrification, Plumbing, and Painting Lumpsum Flow submissions end-to-end', async () => {
    const { app, appSecret, db, whatsappClient, pdfGenerator } = setupTestApp();

    const submissions = [
      {
        id: 'wamid.trade.elec',
        flow_token: 'flow_tok_elec_1',
        work_type: 'Electrification',
        rate: '85000',
        contractor_license: 'EL-991',
        trade_s1: 'Concealed Conduit',
        trade_s2: 'Wiring Work',
      },
      {
        id: 'wamid.trade.plumb',
        flow_token: 'flow_tok_plumb_1',
        work_type: 'Plumbing',
        rate: '68000',
        trade_s1: 'Water Supply',
        trade_s2: 'Sanitary Fittings',
      },
      {
        id: 'wamid.trade.paint',
        flow_token: 'flow_tok_paint_1',
        work_type: 'Painting',
        rate: '92000',
        trade_s1: 'Surface Prep & Putty',
        trade_s2: 'Interior Wall Painting',
      },
    ];

    for (const [idx, sub] of submissions.entries()) {
      const flowResponse = {
        flow_token: sub.flow_token,
        submission_stage: 'Final',
        work_type: sub.work_type,
        contract_type: 'Labour Only',
        measurement_type: 'Lumpsum',
        superstructure_floors: 'G+1',
        rate: sub.rate,
        rate_unit: 'Lumpsum',
        contractor_license: sub.contractor_license || '',
        trade_s1: sub.trade_s1,
        trade_s2: sub.trade_s2,
        owner_name: 'Aarav Sharma',
        owner_phone: '919876543210',
        owner_address: '12 MG Road, Pune',
        contractor_name: 'Ramesh Verma',
        contractor_phone: '919811112222',
        contractor_address: '45 Civil Lines, Pune',
      };

      const raw = JSON.stringify(
        buildWebhookPayload({
          id: sub.id,
          from: '919876543210',
          timestamp: String(1700000200 + idx),
          type: 'interactive',
          interactive: {
            type: 'nfm_reply',
            nfm_reply: {
              name: 'flow',
              body: 'Sent',
              response_json: JSON.stringify(flowResponse),
            },
          },
        }),
      );

      const res = await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(raw), appSecret))
        .send(raw);
      assert.equal(res.status, 200);
    }

    await app.locals.flushWebhookTasks();

    assert.equal(pdfGenerator.getCount(), 3);
    assert.equal(whatsappClient.calls.documents.length, 3);
    assert.match(whatsappClient.calls.documents[0].caption, /Electrification \(Labour Only – Lump Sum\)/);
    assert.match(whatsappClient.calls.documents[0].caption, /Concealed Conduit, Wiring Work/);
    assert.match(whatsappClient.calls.documents[1].caption, /Plumbing \(Labour Only – Lump Sum\)/);
    assert.match(whatsappClient.calls.documents[2].caption, /Painting \(Labour Only – Lump Sum\)/);

    const contracts = db.listContracts();
    assert.equal(contracts.length, 3);
    assert.deepEqual(
      contracts.map((c) => c.work_type).sort(),
      ['Electrification', 'Painting', 'Plumbing'],
    );
  });

  it('processes Tiling, POP, Furniture, and Waterproofing Flow submissions end-to-end', async () => {
    const { app, appSecret, db, whatsappClient, pdfGenerator } = setupTestApp();

    const submissions = [
      {
        id: 'wamid.trade.tiling',
        flow_token: 'flow_tok_tiling_1',
        work_type: 'Tiling',
        contract_type: 'Labour Only',
        measurement_type: 'Per Unit',
        unit_rate: '35',
        rate_unit: 'Per Sq. Ft.',
        trade_s1: 'Floor Tiles',
        trade_s6: 'Kitchen Platform Granite',
      },
      {
        id: 'wamid.trade.pop',
        flow_token: 'flow_tok_pop_1',
        work_type: 'POP',
        contract_type: 'Labour + Material',
        measurement_type: 'Per Unit',
        unit_rate: '95',
        rate_unit: 'Per Sq. Ft.',
        trade_s1: 'Plain POP Ceiling',
        trade_s11: 'PVC Ceiling Panels',
      },
      {
        id: 'wamid.trade.furniture',
        flow_token: 'flow_tok_furn_1',
        work_type: 'Furniture',
        contract_type: 'Labour Only',
        measurement_type: 'Percentage',
        percentage_rate: '20',
        rate_unit: '%',
        contractor_license: 'FURN-77',
        trade_s1: 'Modular Kitchen',
        trade_s2: 'Wardrobe',
      },
      {
        id: 'wamid.trade.wp',
        flow_token: 'flow_tok_wp_1',
        work_type: 'Waterproofing',
        contract_type: 'Labour Only',
        measurement_type: 'Per Unit',
        unit_rate: '42',
        rate_unit: 'Per Sq. Metre',
        contractor_license: 'WP-88',
        trade_s1: 'Terrace Waterproofing',
        trade_s7: 'Sunken Slab Waterproofing',
      },
    ];

    for (const [idx, sub] of submissions.entries()) {
      const flowResponse = {
        flow_token: sub.flow_token,
        submission_stage: 'Final',
        work_type: sub.work_type,
        contract_type: sub.contract_type,
        measurement_type: sub.measurement_type,
        rate: '',
        unit_rate: sub.unit_rate || '',
        percentage_rate: sub.percentage_rate || '',
        rate_unit: sub.rate_unit,
        contractor_license: sub.contractor_license || '',
        trade_s1: sub.trade_s1 || '',
        trade_s2: sub.trade_s2 || '',
        trade_s6: sub.trade_s6 || '',
        trade_s7: sub.trade_s7 || '',
        trade_s11: sub.trade_s11 || '',
        owner_name: 'Aarav Sharma',
        owner_phone: '919876543210',
        owner_address: '12 MG Road, Pune',
        contractor_name: 'Ramesh Verma',
        contractor_phone: '919811112222',
        contractor_address: '45 Civil Lines, Pune',
      };

      const raw = JSON.stringify(
        buildWebhookPayload({
          id: sub.id,
          from: '919876543210',
          timestamp: String(1700000300 + idx),
          type: 'interactive',
          interactive: {
            type: 'nfm_reply',
            nfm_reply: {
              name: 'flow',
              body: 'Sent',
              response_json: JSON.stringify(flowResponse),
            },
          },
        }),
      );

      const res = await request(app)
        .post('/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', computeSignature(Buffer.from(raw), appSecret))
        .send(raw);
      assert.equal(res.status, 200);
    }

    await app.locals.flushWebhookTasks();

    assert.equal(pdfGenerator.getCount(), 4);
    assert.equal(whatsappClient.calls.documents.length, 4);
    assert.match(whatsappClient.calls.documents[0].caption, /Tiling \(Labour Only – Per Unit\)/);
    assert.match(whatsappClient.calls.documents[0].caption, /Agreed Rate:\* ₹ 35 \(Per Sq\. Ft\.\)/);
    assert.match(whatsappClient.calls.documents[1].caption, /POP \(Labour \+ Material – Per Unit\)/);
    assert.match(whatsappClient.calls.documents[1].caption, /Agreed Rate:\* ₹ 95 \(Per Sq\. Ft\.\)/);
    assert.match(whatsappClient.calls.documents[2].caption, /Furniture \(Labour Only – Percentage Basis\)/);
    assert.match(whatsappClient.calls.documents[2].caption, /Agreed Labour %:\* 20%/);
    assert.doesNotMatch(whatsappClient.calls.documents[2].caption, /Agreed Labour %:\* ₹/);
    assert.match(whatsappClient.calls.documents[3].caption, /Waterproofing \(Labour Only – Per Unit\)/);
    assert.match(whatsappClient.calls.documents[3].caption, /Agreed Rate:\* ₹ 42 \(Per Sq\. Metre\)/);

    const contracts = db.listContracts();
    assert.equal(contracts.length, 4);
    assert.deepEqual(
      contracts.map((c) => c.work_type).sort(),
      ['Furniture', 'POP', 'Tiling', 'Waterproofing'],
    );
  });
});
