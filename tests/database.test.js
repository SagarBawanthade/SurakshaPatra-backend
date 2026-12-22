import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ContractDatabase } from '../src/db/database.js';

describe('ContractDatabase', () => {
  it('claims webhook events atomically and prevents duplicates', () => {
    const db = new ContractDatabase(':memory:');

    const first = db.tryClaimWebhookEvent({
      eventId: 'wamid.123',
      senderPhone: '919876543210',
      eventType: 'text',
      payloadJson: '{"id":"wamid.123"}',
    });
    const second = db.tryClaimWebhookEvent({
      eventId: 'wamid.123',
      senderPhone: '919876543210',
      eventType: 'text',
      payloadJson: '{"id":"wamid.123"}',
    });

    assert.equal(first, true);
    assert.equal(second, false);

    db.markWebhookEventProcessed('wamid.123');
    const row = db.getWebhookEvent('wamid.123');
    assert.equal(row.status, 'processed');

    db.close();
  });

  it('prevents duplicate contracts using idempotency_key', () => {
    const db = new ContractDatabase(':memory:');

    const first = db.createContractIfAbsent({
      contractNumber: 'W2R-20261208-AAA111',
      idempotencyKey: 'flow:tok_1',
      webhookEventId: 'wamid.flow.1',
      flowToken: 'tok_1',
      customerPhone: '919876543210',
      workType: 'Turnkey',
      contractType: null,
      measurementType: null,
      rate: '1850',
      ownerDetails: { name: 'Owner', phone: '111', address: 'Addr 1' },
      contractorDetails: { name: 'Contractor', phone: '222', address: 'Addr 2' },
      rawResponseJson: { work_type: 'Turnkey' },
    });

    const duplicate = db.createContractIfAbsent({
      contractNumber: 'W2R-20261208-BBB222',
      idempotencyKey: 'flow:tok_1',
      webhookEventId: 'wamid.flow.2',
      flowToken: 'tok_1',
      customerPhone: '919876543210',
      workType: 'Turnkey',
      contractType: null,
      measurementType: null,
      rate: '1850',
      ownerDetails: { name: 'Owner', phone: '111', address: 'Addr 1' },
      contractorDetails: { name: 'Contractor', phone: '222', address: 'Addr 2' },
      rawResponseJson: { work_type: 'Turnkey' },
    });

    assert.equal(first.created, true);
    assert.equal(duplicate.created, false);
    assert.equal(duplicate.contract.contract_number, 'W2R-20261208-AAA111');

    db.updateContractPdf(first.contract.id, '/tmp/contract.pdf');
    db.updateContractMediaUploaded(first.contract.id, 'media_999');
    db.markContractSent(first.contract.id);

    const saved = db.getContractByNumber('W2R-20261208-AAA111');
    assert.equal(saved.delivery_status, 'sent');
    assert.equal(saved.whatsapp_media_id, 'media_999');

    db.close();
  });
});
