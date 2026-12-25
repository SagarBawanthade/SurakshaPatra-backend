import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export class ContractDatabase {
  constructor(dbPath) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS webhook_events (
        event_id TEXT PRIMARY KEY,
        sender_phone TEXT,
        event_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'processing',
        payload_json TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_webhook_events_status
        ON webhook_events(status);

      CREATE TABLE IF NOT EXISTS contracts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_number TEXT UNIQUE NOT NULL,
        idempotency_key TEXT UNIQUE NOT NULL,
        webhook_event_id TEXT NOT NULL,
        flow_token TEXT,
        customer_phone TEXT NOT NULL,
        work_type TEXT NOT NULL,
        contract_type TEXT,
        measurement_type TEXT,
        rate TEXT NOT NULL,
        rate_unit TEXT,
        owner_details_json TEXT NOT NULL,
        contractor_details_json TEXT NOT NULL,
        project_details_json TEXT,
        raw_response_json TEXT NOT NULL,
        submission_stage TEXT NOT NULL DEFAULT 'FINAL',
        pdf_path TEXT,
        whatsapp_media_id TEXT,
        delivery_status TEXT NOT NULL DEFAULT 'pending',
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_contracts_customer_phone
        ON contracts(customer_phone);

      CREATE INDEX IF NOT EXISTS idx_contracts_flow_token
        ON contracts(flow_token);

      CREATE TABLE IF NOT EXISTS workflow_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        flow_token TEXT UNIQUE,
        webhook_event_id TEXT,
        customer_phone TEXT NOT NULL,
        customer_profile_name TEXT,
        stage TEXT NOT NULL,
        trigger_json TEXT,
        submission_json TEXT,
        contract_number TEXT,
        statuses_json TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_workflow_sessions_phone
        ON workflow_sessions(customer_phone);
    `);
  }

  init() {
    return this;
  }

  /**
   * Atomically claim an incoming webhook event ID so duplicate deliveries
   * from Meta are ignored without duplicate processing.
   * Returns true if claimed by this call, false if already processed/in-flight.
   */
  tryClaimWebhookEvent({ eventId, senderPhone = null, eventType, payloadJson = null }) {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO webhook_events (
        event_id, sender_phone, event_type, status, payload_json, created_at, updated_at
      ) VALUES (?, ?, ?, 'processing', ?, ?, ?)
      ON CONFLICT(event_id) DO NOTHING
    `);

    const info = stmt.run(eventId, senderPhone, eventType, payloadJson, now, now);
    return info.changes > 0;
  }

  markWebhookEventProcessed(eventId) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE webhook_events
      SET status = 'processed', error_message = NULL, updated_at = ?
      WHERE event_id = ?
    `).run(now, eventId);
  }

  markWebhookEventFailed(eventId, errorMessage) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE webhook_events
      SET status = 'failed', error_message = ?, updated_at = ?
      WHERE event_id = ?
    `).run(errorMessage, now, eventId);
  }

  getWebhookEvent(eventId) {
    return this.db.prepare('SELECT * FROM webhook_events WHERE event_id = ?').get(eventId) || null;
  }

  getContractByIdempotencyKey(idempotencyKey) {
    return this.db.prepare('SELECT * FROM contracts WHERE idempotency_key = ?').get(idempotencyKey) || null;
  }

  getContractByNumber(contractNumber) {
    return this.db.prepare('SELECT * FROM contracts WHERE contract_number = ?').get(contractNumber) || null;
  }

  /**
   * Atomically reserve a contract row using its idempotency_key.
   * Returns { created: true, contract } if inserted, or { created: false, contract }
   * if an entry already exists for the idempotency key.
   */
  createContractIfAbsent({
    contractNumber,
    idempotencyKey,
    webhookEventId,
    flowToken = null,
    customerPhone,
    workType,
    contractType = null,
    measurementType = null,
    rate,
    rateUnit = null,
    ownerDetails,
    contractorDetails,
    projectDetails = null,
    rawResponseJson,
    submissionStage = 'FINAL',
  }) {
    const now = new Date().toISOString();

    const insertTx = this.db.transaction(() => {
      const existing = this.getContractByIdempotencyKey(idempotencyKey);
      if (existing) {
        return { created: false, contract: existing };
      }

      this.db.prepare(`
        INSERT INTO contracts (
          contract_number,
          idempotency_key,
          webhook_event_id,
          flow_token,
          customer_phone,
          work_type,
          contract_type,
          measurement_type,
          rate,
          rate_unit,
          owner_details_json,
          contractor_details_json,
          project_details_json,
          raw_response_json,
          submission_stage,
          delivery_status,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      `).run(
        contractNumber,
        idempotencyKey,
        webhookEventId,
        flowToken,
        customerPhone,
        workType,
        contractType,
        measurementType,
        String(rate),
        rateUnit,
        JSON.stringify(ownerDetails),
        JSON.stringify(contractorDetails),
        projectDetails ? JSON.stringify(projectDetails) : null,
        typeof rawResponseJson === 'string' ? rawResponseJson : JSON.stringify(rawResponseJson),
        submissionStage,
        now,
        now,
      );

      return {
        created: true,
        contract: this.getContractByIdempotencyKey(idempotencyKey),
      };
    });

    return insertTx();
  }

  updateContractPdf(contractId, pdfInput) {
    const now = new Date().toISOString();
    const pdfPath = typeof pdfInput === 'string' ? pdfInput : pdfInput?.filePath || null;
    this.db.prepare(`
      UPDATE contracts
      SET pdf_path = ?, delivery_status = 'pdf_generated', updated_at = ?
      WHERE id = ?
    `).run(pdfPath, now, contractId);
  }

  getContractPdfBuffer(contract) {
    if (contract?.pdf_path && fs.existsSync(contract.pdf_path)) {
      return fs.readFileSync(contract.pdf_path);
    }
    return null;
  }

  updateContractMediaUploaded(contractId, mediaId) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE contracts
      SET whatsapp_media_id = ?, delivery_status = 'media_uploaded', updated_at = ?
      WHERE id = ?
    `).run(mediaId, now, contractId);
  }

  markContractSent(contractId, _documentMessageId = null) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE contracts
      SET delivery_status = 'sent', error_message = NULL, updated_at = ?
      WHERE id = ?
    `).run(now, contractId);
  }

  markContractFailed(contractId, errorMessage) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE contracts
      SET delivery_status = 'failed', error_message = ?, updated_at = ?
      WHERE id = ?
    `).run(errorMessage, now, contractId);
  }

  recordFlowLaunch({
    flowToken,
    customerPhone,
    customerProfileName = null,
    triggerWebhookEventId = null,
    triggerMessageText = null,
    welcomeMessageId = null,
    flowMessageId = null,
    flowId = null,
    flowName = null,
  }) {
    const now = new Date().toISOString();
    const triggerJson = JSON.stringify({
      webhookEventId: triggerWebhookEventId,
      messageText: triggerMessageText,
      welcomeMessageId,
      flowMessageId,
      flowId,
      flowName,
    });
    this.db.prepare(`
      INSERT INTO workflow_sessions (
        flow_token, webhook_event_id, customer_phone, customer_profile_name,
        stage, trigger_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'flow_launched', ?, ?, ?)
      ON CONFLICT(flow_token) DO UPDATE SET
        customer_phone = excluded.customer_phone,
        customer_profile_name = COALESCE(excluded.customer_profile_name, workflow_sessions.customer_profile_name),
        stage = 'flow_launched',
        trigger_json = excluded.trigger_json,
        updated_at = excluded.updated_at
    `).run(flowToken, triggerWebhookEventId, customerPhone, customerProfileName, triggerJson, now, now);
  }

  recordNonTriggerMessage({
    webhookEventId,
    customerPhone,
    customerProfileName = null,
    messageText = '',
    replyMessageId = null,
  }) {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO workflow_sessions (
        webhook_event_id, customer_phone, customer_profile_name,
        stage, trigger_json, created_at, updated_at
      ) VALUES (?, ?, ?, 'prompted_to_start', ?, ?, ?)
    `).run(
      webhookEventId,
      customerPhone,
      customerProfileName,
      JSON.stringify({ webhookEventId, messageText, replyMessageId }),
      now,
      now,
    );
  }

  recordFlowSubmission({
    flowToken = null,
    webhookEventId,
    customerPhone,
    customerProfileName = null,
    rawFlowResponse = null,
    parsedResponse = null,
  }) {
    const now = new Date().toISOString();
    const submissionJson = JSON.stringify(
      parsedResponse || (typeof rawFlowResponse === 'string' ? { rawResponseJson: rawFlowResponse } : rawFlowResponse),
    );

    if (flowToken) {
      this.db.prepare(`
        INSERT INTO workflow_sessions (
          flow_token, webhook_event_id, customer_phone, customer_profile_name,
          stage, submission_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'submission_received', ?, ?, ?)
        ON CONFLICT(flow_token) DO UPDATE SET
          webhook_event_id = excluded.webhook_event_id,
          customer_phone = excluded.customer_phone,
          customer_profile_name = COALESCE(excluded.customer_profile_name, workflow_sessions.customer_profile_name),
          stage = 'submission_received',
          submission_json = excluded.submission_json,
          updated_at = excluded.updated_at
      `).run(flowToken, webhookEventId, customerPhone, customerProfileName, submissionJson, now, now);
      return;
    }

    this.db.prepare(`
      INSERT INTO workflow_sessions (
        webhook_event_id, customer_phone, customer_profile_name,
        stage, submission_json, created_at, updated_at
      ) VALUES (?, ?, ?, 'submission_received', ?, ?, ?)
    `).run(webhookEventId, customerPhone, customerProfileName, submissionJson, now, now);
  }

  markWorkflowValidationFailed({ flowToken = null, webhookEventId, errorMessage }) {
    const now = new Date().toISOString();
    const stage = /draft/i.test(String(errorMessage || '')) ? 'draft_rejected' : 'validation_failed';
    if (flowToken) {
      this.db.prepare(`
        UPDATE workflow_sessions
        SET stage = ?, error_message = ?, updated_at = ?
        WHERE flow_token = ?
      `).run(stage, errorMessage, now, flowToken);
      return;
    }
    this.db.prepare(`
      UPDATE workflow_sessions
      SET stage = ?, error_message = ?, updated_at = ?
      WHERE webhook_event_id = ?
    `).run(stage, errorMessage, now, webhookEventId);
  }

  recordMessageStatusUpdate({ messageId, status, recipientId = null, timestamp = null, errorCode = null, errorTitle = null }) {
    if (!messageId) return;
    const now = new Date().toISOString();
    const rows = this.db.prepare(`
      SELECT id, statuses_json, trigger_json FROM workflow_sessions
      WHERE trigger_json LIKE ?
    `).all(`%${messageId}%`);

    for (const row of rows) {
      let existingStatuses = [];
      try {
        existingStatuses = row.statuses_json ? JSON.parse(row.statuses_json) : [];
      } catch {
        existingStatuses = [];
      }
      existingStatuses.push({ messageId, status, recipientId, timestamp, errorCode, errorTitle, updatedAt: now });
      this.db.prepare(`
        UPDATE workflow_sessions SET statuses_json = ?, updated_at = ? WHERE id = ?
      `).run(JSON.stringify(existingStatuses), now, row.id);
    }
  }

  getWorkflowSessionByFlowToken(flowToken) {
    return this.db.prepare('SELECT * FROM workflow_sessions WHERE flow_token = ?').get(flowToken) || null;
  }

  listWorkflowSessions(limit = 50) {
    return this.db.prepare('SELECT * FROM workflow_sessions ORDER BY id DESC LIMIT ?').all(limit);
  }

  listContracts(limit = 50) {
    return this.db.prepare('SELECT * FROM contracts ORDER BY id DESC LIMIT ?').all(limit);
  }

  close() {
    this.db.close();
  }
}
