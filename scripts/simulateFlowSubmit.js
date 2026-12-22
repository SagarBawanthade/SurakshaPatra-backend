import crypto from 'node:crypto';
import { loadConfig } from '../src/config/index.js';
import { computeSignature } from '../src/middleware/signatureVerification.js';

const customerPhone = process.argv[2];
const variant = (process.argv[3] || 'civil_unit').toLowerCase();

if (!customerPhone) {
  console.error(
    'Usage: node scripts/simulateFlowSubmit.js <customer_whatsapp_number> [civil_lumpsum|civil_unit|electrical_lumpsum|plumbing_lumpsum|painting_lumpsum]',
  );
  console.error('Example: node scripts/simulateFlowSubmit.js 919511733122 civil_lumpsum');
  process.exit(1);
}

const config = loadConfig();
const normalizedPhone = customerPhone.trim().replace(/^\+/, '');
const uniqueSuffix = crypto.randomBytes(4).toString('hex');

const baseFlowData = {
  flow_token: `w2r_sim_${normalizedPhone}_${uniqueSuffix}`,
  submission_stage: 'Final',
  owner_name: 'Aarav Sharma',
  owner_age: '38',
  owner_phone: normalizedPhone,
  owner_address: '12 MG Road, Pune, Maharashtra',
  owner_email: 'aarav.owner@example.com',
  owner_gst: '',
  contractor_name: 'Ramesh Verma',
  contractor_age: '44',
  contractor_phone: '919811112222',
  contractor_address: '45 Civil Lines, Pune, Maharashtra',
  contractor_company: 'Verma Constructions',
  contractor_gst: '27ABCDE1234F1Z5',
  contractor_license: 'LIC-MH-2026-101',
};

const PRESETS = {
  civil_lumpsum: {
    work_type: 'Civil',
    contract_type: 'Labour Only',
    measurement_type: 'Lumpsum',
    civil_subcategories: ['Substructure', 'Superstructure', 'Compound Wall'],
    superstructure_floors: 'G+2',
    rate: '',
    rate_unit: 'Lumpsum',
    substructure_rate: '220000',
    ground_floor_rate: '300000',
    floor_1_rate: '250000',
    floor_2_rate: '250000',
    compound_wall_rate: '130000',
    scope_notes: 'Foundation excavation & murum filling excluded.',
  },
  civil_unit: {
    work_type: 'Civil',
    contract_type: 'Labour Only',
    measurement_type: 'Per Unit',
    civil_subcategories: ['Substructure', 'Superstructure', 'Compound Wall'],
    superstructure_floors: 'G+2',
    rate: '',
    rate_unit: 'Per Sq. Ft.',
    substructure_rate: '320',
    ground_floor_rate: '350',
    floor_1_rate: '340',
    floor_2_rate: '330',
    compound_wall_rate: '280',
  },
  electrical_lumpsum: {
    work_type: 'Electrification',
    contract_type: 'Labour Only',
    measurement_type: 'Lumpsum',
    rate: '85000',
    rate_unit: 'Lumpsum',
    superstructure_floors: 'G+1',
    trade_s1: 'Concealed Conduit',
    trade_s2: 'Wiring Work',
    trade_s3: 'DB & Protection',
    trade_s4: 'Earthing & Safety',
    scope_notes: 'All points as per 2BHK G+1 electrical drawing.',
  },
  plumbing_lumpsum: {
    work_type: 'Plumbing',
    contract_type: 'Labour Only',
    measurement_type: 'Lumpsum',
    rate: '68000',
    rate_unit: 'Lumpsum',
    superstructure_floors: 'G+1',
    trade_s1: 'Water Supply',
    trade_s2: 'Drainage & Waste Water',
    trade_s3: 'Sanitary Fittings',
    trade_s4: 'Testing & Commissioning',
    scope_notes: 'CPVC concealed lines & 3 bathrooms fitting.',
  },
  painting_lumpsum: {
    work_type: 'Painting',
    contract_type: 'Labour Only',
    measurement_type: 'Lumpsum',
    rate: '92000',
    rate_unit: 'Lumpsum',
    superstructure_floors: 'G+1',
    trade_s1: 'Surface Prep & Putty',
    trade_s2: 'Interior Wall Painting',
    trade_s3: 'Exterior Wall Painting',
    trade_s5: 'Wood & Metal Enamel',
    scope_notes: '2 coats putty, 1 primer & 2 finish coats.',
  },
};

PRESETS.civil_labour = PRESETS.civil_unit;
PRESETS.marathi = PRESETS.civil_unit;
const selectedPreset = PRESETS[variant] || PRESETS.civil_unit;
const flowResponse = { ...baseFlowData, ...selectedPreset };

const webhookPayload = {
  object: 'whatsapp_business_account',
  entry: [
    {
      id: '1213768684655734',
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: {
              display_phone_number: '15556320833',
              phone_number_id: config.whatsapp.phoneNumberId,
            },
            contacts: [
              {
                profile: { name: 'Test Customer' },
                wa_id: normalizedPhone,
              },
            ],
            messages: [
              {
                from: normalizedPhone,
                id: `wamid.sim.${uniqueSuffix}`,
                timestamp: String(Math.floor(Date.now() / 1000)),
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
};

const rawBody = JSON.stringify(webhookPayload);
const headers = {
  'Content-Type': 'application/json',
};

if (config.whatsapp.validateSignature) {
  headers['X-Hub-Signature-256'] = computeSignature(Buffer.from(rawBody), config.whatsapp.appSecret);
}

const url = `http://127.0.0.1:${config.server.port}/webhook`;
const response = await fetch(url, {
  method: 'POST',
  headers,
  body: rawBody,
});

const bodyText = await response.text();
console.log(`POST ${url} -> HTTP ${response.status}: ${bodyText}`);
console.log(`Simulated ${variant} Flow submission for ${normalizedPhone} (flow_token=${flowResponse.flow_token}).`);
console.log('Watch your npm run dev terminal for PDF generation, media upload, and WhatsApp document delivery logs.');
