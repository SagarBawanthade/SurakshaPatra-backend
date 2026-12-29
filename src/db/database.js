import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

function parseJsonSafe(raw, fallback = null) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function hydrateSqliteContractRow(row) {
  if (!row) return null;
  const pdfMeta = parseJsonSafe(row.pdf_meta_json, null);
  const ownerDetails = parseJsonSafe(row.owner_details_json, {});
  const contractorDetails = parseJsonSafe(row.contractor_details_json, {});
  const projectDetails = parseJsonSafe(row.project_details_json, null);
  const rawFlowSubmission = parseJsonSafe(row.raw_response_json, null);
  const editHistory = parseJsonSafe(row.edit_history_json, []);

  return {
    ...row,
    contractNumber: row.contract_number,
    idempotencyKey: row.idempotency_key,
    webhookEventId: row.webhook_event_id,
    flowToken: row.flow_token || null,
    customerPhone: row.customer_phone,
    customerProfileName: row.customer_profile_name || null,
    workType: row.work_type,
    contractType: row.contract_type || null,
    measurementType: row.measurement_type || null,
    rateUnit: row.rate_unit || null,
    ownerDetails,
    contractorDetails,
    projectDetails,
    subcategoryDetails: projectDetails?.subcategoryDetails || null,
    categoryDetails: projectDetails?.categoryDetails || null,
    rawFlowSubmission,
    submissionStage: row.submission_stage || 'FINAL',
    pdf: pdfMeta || (row.pdf_path ? { storage: 'local', localPath: row.pdf_path, fileName: path.basename(row.pdf_path) } : null),
    pdfUrl: row.pdf_url || pdfMeta?.url || pdfMeta?.publicUrl || null,
    pdf_url: row.pdf_url || pdfMeta?.url || pdfMeta?.publicUrl || null,
    pdf_public_url: row.pdf_url || pdfMeta?.publicUrl || pdfMeta?.url || null,
    pdf_storage: pdfMeta?.storage || (row.pdf_path ? 'local' : null),
    pdf_bucket: pdfMeta?.bucket || null,
    pdf_key: pdfMeta?.key || null,
    pdf_file_name: pdfMeta?.fileName || (row.pdf_path ? path.basename(row.pdf_path) : null),
    pdf_size_bytes: pdfMeta?.sizeBytes ?? null,
    whatsappMediaId: row.whatsapp_media_id || null,
    whatsappDocumentMessageId: row.whatsapp_document_message_id || null,
    deliveryStatus: row.delivery_status || 'pending',
    adminNotes: row.admin_notes || '',
    admin_notes: row.admin_notes || '',
    marketingOptOut: Boolean(row.marketing_opt_out),
    marketing_opt_out: Boolean(row.marketing_opt_out),
    editHistory,
    edit_history: editHistory,
    errorMessage: row.error_message || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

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

      CREATE TABLE IF NOT EXISTS marketing_campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        message_type TEXT NOT NULL DEFAULT 'template',
        template_name TEXT,
        language_code TEXT DEFAULT 'en',
        components_json TEXT,
        text_body TEXT,
        status TEXT NOT NULL DEFAULT 'sending',
        recipients_json TEXT NOT NULL,
        stats_json TEXT NOT NULL,
        created_by TEXT DEFAULT 'admin',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const existingCols = new Set(
      this.db.prepare('PRAGMA table_info(contracts)').all().map((c) => c.name),
    );
    const additions = [
      ['customer_profile_name', 'TEXT'],
      ['pdf_meta_json', 'TEXT'],
      ['pdf_url', 'TEXT'],
      ['whatsapp_document_message_id', 'TEXT'],
      ['admin_notes', 'TEXT'],
      ['marketing_opt_out', 'INTEGER DEFAULT 0'],
      ['edit_history_json', 'TEXT'],
    ];
    for (const [colName, colType] of additions) {
      if (!existingCols.has(colName)) {
        this.db.exec(`ALTER TABLE contracts ADD COLUMN ${colName} ${colType}`);
      }
    }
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
    const pdfMeta =
      typeof pdfInput === 'object' && pdfInput?.remotePdf
        ? { ...pdfInput.remotePdf, localPath: pdfPath }
        : typeof pdfInput === 'object' && pdfInput?.fileName
          ? {
              storage: 'local',
              localPath: pdfPath,
              fileName: pdfInput.fileName,
              sizeBytes: pdfInput.buffer ? pdfInput.buffer.length : null,
              generatedAt: now,
            }
          : null;
    const pdfUrl = pdfMeta?.url || pdfMeta?.publicUrl || null;

    this.db.prepare(`
      UPDATE contracts
      SET pdf_path = ?, pdf_meta_json = COALESCE(?, pdf_meta_json), pdf_url = COALESCE(?, pdf_url), delivery_status = 'pdf_generated', updated_at = ?
      WHERE id = ?
    `).run(pdfPath, pdfMeta ? JSON.stringify(pdfMeta) : null, pdfUrl, now, contractId);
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

  markContractSent(contractId, documentMessageId = null) {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE contracts
      SET delivery_status = 'sent', whatsapp_document_message_id = COALESCE(?, whatsapp_document_message_id), error_message = NULL, updated_at = ?
      WHERE id = ?
    `).run(documentMessageId, now, contractId);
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

  queryContracts({ search = '', workType = '', deliveryStatus = '', limit = 100, skip = 0 } = {}) {
    const rows = this.db.prepare('SELECT * FROM contracts ORDER BY id DESC').all();
    const hydrated = rows.map(hydrateSqliteContractRow);

    const byWorkType = {};
    let sentCount = 0;
    let failedCount = 0;
    let pendingCount = 0;
    let totalValue = 0;
    for (const c of hydrated) {
      const w = c.workType || 'Unknown';
      byWorkType[w] = (byWorkType[w] || 0) + 1;
      if (c.deliveryStatus === 'sent') sentCount += 1;
      else if (c.deliveryStatus === 'failed') failedCount += 1;
      else pendingCount += 1;
      if (c.measurementType === 'Lumpsum') {
        const cleaned = String(c.rate || '').replace(/,/g, '').trim();
        if (/^\d+(\.\d+)?$/.test(cleaned)) totalValue += Number.parseFloat(cleaned);
      }
    }

    const q = String(search || '').trim().toLowerCase();
    const wt = String(workType || '').trim().toLowerCase();
    const ds = String(deliveryStatus || '').trim().toLowerCase();
    const filtered = hydrated.filter((doc) => {
      if (wt && (doc.workType || '').toLowerCase() !== wt) return false;
      if (ds && (doc.deliveryStatus || '').toLowerCase() !== ds) return false;
      if (!q) return true;
      return [
        doc.contractNumber,
        doc.customerPhone,
        doc.workType,
        doc.ownerDetails?.name,
        doc.ownerDetails?.phone,
        doc.contractorDetails?.name,
        doc.projectDetails?.siteAddress,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });

    return {
      items: filtered.slice(skip, skip + limit),
      total: filtered.length,
      stats: {
        totalContracts: hydrated.length,
        sentCount,
        failedCount,
        pendingCount,
        totalValue: Math.round(totalValue * 100) / 100,
        byWorkType,
      },
    };
  }

  getContractDetails(contractNumber) {
    const row = this.getContractByNumber(contractNumber);
    if (!row) return null;
    const contract = hydrateSqliteContractRow(row);
    const sessionRow = contract.flowToken
      ? this.getWorkflowSessionByFlowToken(contract.flowToken)
      : this.db
          .prepare('SELECT * FROM workflow_sessions WHERE webhook_event_id = ?')
          .get(contract.webhookEventId) || null;
    return {
      contract,
      workflowSession: sessionRow
        ? {
            ...sessionRow,
            flowToken: sessionRow.flow_token,
            customerPhone: sessionRow.customer_phone,
            customerProfileName: sessionRow.customer_profile_name,
            trigger: parseJsonSafe(sessionRow.trigger_json, null),
            submission: { parsedPayload: parseJsonSafe(sessionRow.submission_json, null) },
            messageStatuses: parseJsonSafe(sessionRow.statuses_json, []),
            createdAt: sessionRow.created_at,
            updatedAt: sessionRow.updated_at,
          }
        : null,
    };
  }

  updateContractByNumber(contractNumber, updates = {}, editor = 'admin') {
    const existingRow = this.getContractByNumber(contractNumber);
    if (!existingRow) return null;
    const existing = hydrateSqliteContractRow(existingRow);
    const now = new Date().toISOString();
    const changedFields = [];

    const nextOwner = updates.ownerDetails
      ? { ...(existing.ownerDetails || {}), ...updates.ownerDetails }
      : existing.ownerDetails;
    if (updates.ownerDetails) changedFields.push('ownerDetails');

    const nextContractor = updates.contractorDetails
      ? { ...(existing.contractorDetails || {}), ...updates.contractorDetails }
      : existing.contractorDetails;
    if (updates.contractorDetails) changedFields.push('contractorDetails');

    let nextProject = existing.projectDetails || {};
    if (updates.projectDetails) {
      nextProject = { ...nextProject, ...updates.projectDetails };
      changedFields.push('projectDetails');
    }
    if (updates.subcategoryDetails !== undefined) {
      nextProject = { ...nextProject, subcategoryDetails: updates.subcategoryDetails };
      changedFields.push('subcategoryDetails');
    }
    if (updates.categoryDetails !== undefined) {
      nextProject = { ...nextProject, categoryDetails: updates.categoryDetails };
      changedFields.push('categoryDetails');
    }

    const workType = updates.workType !== undefined ? updates.workType : existing.workType;
    const contractType =
      updates.contractType !== undefined ? updates.contractType : existing.contractType;
    const measurementType =
      updates.measurementType !== undefined ? updates.measurementType : existing.measurementType;
    const rate = updates.rate !== undefined ? String(updates.rate) : String(existing.rate);
    const rateUnit = updates.rateUnit !== undefined ? updates.rateUnit : existing.rateUnit;
    const adminNotes =
      updates.adminNotes !== undefined ? String(updates.adminNotes) : existing.adminNotes || '';
    const marketingOptOut =
      updates.marketingOptOut !== undefined
        ? (updates.marketingOptOut ? 1 : 0)
        : (existing.marketingOptOut ? 1 : 0);

    for (const k of ['workType', 'contractType', 'measurementType', 'rate', 'rateUnit', 'adminNotes', 'marketingOptOut']) {
      if (updates[k] !== undefined) changedFields.push(k);
    }

    const editHistory = [
      ...(existing.editHistory || []),
      { editedBy: editor, editedAt: now, changedFields, note: updates.editNote || null },
    ];

    this.db.prepare(`
      UPDATE contracts
      SET work_type = ?, contract_type = ?, measurement_type = ?, rate = ?, rate_unit = ?,
          owner_details_json = ?, contractor_details_json = ?, project_details_json = ?,
          admin_notes = ?, marketing_opt_out = ?, edit_history_json = ?, updated_at = ?
      WHERE contract_number = ?
    `).run(
      workType,
      contractType,
      measurementType,
      rate,
      rateUnit,
      JSON.stringify(nextOwner),
      JSON.stringify(nextContractor),
      Object.keys(nextProject).length > 0 ? JSON.stringify(nextProject) : null,
      adminNotes,
      marketingOptOut,
      JSON.stringify(editHistory),
      now,
      contractNumber,
    );

    return hydrateSqliteContractRow(this.getContractByNumber(contractNumber));
  }

  deleteContractByNumber(contractNumber) {
    const existingRow = this.getContractByNumber(contractNumber);
    if (!existingRow) return null;
    this.db.prepare('DELETE FROM contracts WHERE contract_number = ?').run(contractNumber);
    return hydrateSqliteContractRow(existingRow);
  }

  queryWorkflowSessions({ search = '', stage = '', limit = 100, skip = 0 } = {}) {
    const rows = this.db.prepare('SELECT * FROM workflow_sessions ORDER BY id DESC').all();
    const stageCounts = {};
    const hydrated = rows.map((row) => {
      const st = row.stage || 'unknown';
      stageCounts[st] = (stageCounts[st] || 0) + 1;
      return {
        ...row,
        flowToken: row.flow_token,
        customerPhone: row.customer_phone,
        customerProfileName: row.customer_profile_name,
        trigger: parseJsonSafe(row.trigger_json, null),
        submission: { parsedPayload: parseJsonSafe(row.submission_json, null) },
        messageStatuses: parseJsonSafe(row.statuses_json, []),
        errorMessage: row.error_message || null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });

    const q = String(search || '').trim().toLowerCase();
    const stFilter = String(stage || '').trim().toLowerCase();
    const filtered = hydrated.filter((s) => {
      if (stFilter && (s.stage || '').toLowerCase() !== stFilter) return false;
      if (!q) return true;
      return [s.flowToken, s.customerPhone, s.customerProfileName, s.contract_number, s.trigger?.messageText]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });

    return {
      items: filtered.slice(skip, skip + limit),
      total: filtered.length,
      stageCounts,
    };
  }

  listMarketingContacts({ workType = '', search = '' } = {}) {
    const rows = this.db.prepare('SELECT * FROM contracts ORDER BY id DESC').all().map(hydrateSqliteContractRow);
    const byPhone = new Map();
    for (const c of rows) {
      const phone = String(c.customerPhone || '').trim();
      if (!phone) continue;
      const entry = byPhone.get(phone) || {
        phone,
        name: c.ownerDetails?.name || c.customerProfileName || phone,
        profileName: c.customerProfileName || null,
        workTypes: new Set(),
        contractCount: 0,
        lastContractNumber: c.contractNumber,
        lastActiveAt: c.createdAt,
        marketingOptOut: false,
      };
      if (c.workType) entry.workTypes.add(c.workType);
      entry.contractCount += 1;
      if (c.marketingOptOut) entry.marketingOptOut = true;
      byPhone.set(phone, entry);
    }
    const wt = String(workType || '').trim().toLowerCase();
    const q = String(search || '').trim().toLowerCase();
    return Array.from(byPhone.values())
      .map((item) => ({ ...item, workTypes: Array.from(item.workTypes) }))
      .filter((item) => {
        if (wt && !item.workTypes.some((w) => w.toLowerCase() === wt)) return false;
        if (!q) return true;
        return `${item.phone} ${item.name} ${item.lastContractNumber || ''}`.toLowerCase().includes(q);
      });
  }

  createMarketingCampaign(campaign) {
    const now = new Date().toISOString();
    const campaignId =
      campaign.campaignId ||
      `CMP-${now.slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const stats = campaign.stats || {
      total: (campaign.recipients || []).length,
      sent: 0,
      delivered: 0,
      read: 0,
      failed: 0,
    };
    this.db.prepare(`
      INSERT INTO marketing_campaigns (
        campaign_id, name, message_type, template_name, language_code,
        components_json, text_body, status, recipients_json, stats_json, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      campaignId,
      campaign.name,
      campaign.messageType || 'template',
      campaign.templateName || null,
      campaign.languageCode || 'en',
      JSON.stringify(campaign.components || []),
      campaign.textBody || null,
      campaign.status || 'sending',
      JSON.stringify(campaign.recipients || []),
      JSON.stringify(stats),
      campaign.createdBy || 'admin',
      now,
      now,
    );
    return this.getMarketingCampaignById(campaignId);
  }

  updateMarketingCampaign(campaignId, updates = {}) {
    const existing = this.getMarketingCampaignById(campaignId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const status = updates.status !== undefined ? updates.status : existing.status;
    const recipients = updates.recipients !== undefined ? updates.recipients : existing.recipients;
    const stats = updates.stats !== undefined ? updates.stats : existing.stats;
    this.db.prepare(`
      UPDATE marketing_campaigns
      SET status = ?, recipients_json = ?, stats_json = ?, updated_at = ?
      WHERE campaign_id = ?
    `).run(status, JSON.stringify(recipients), JSON.stringify(stats), now, campaignId);
    return this.getMarketingCampaignById(campaignId);
  }

  listMarketingCampaigns(limit = 50) {
    return this.db
      .prepare('SELECT * FROM marketing_campaigns ORDER BY id DESC LIMIT ?')
      .all(limit)
      .map((row) => ({
        ...row,
        campaignId: row.campaign_id,
        messageType: row.message_type,
        templateName: row.template_name,
        languageCode: row.language_code,
        components: parseJsonSafe(row.components_json, []),
        textBody: row.text_body,
        recipients: parseJsonSafe(row.recipients_json, []),
        stats: parseJsonSafe(row.stats_json, {}),
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  getMarketingCampaignById(campaignId) {
    const row = this.db
      .prepare('SELECT * FROM marketing_campaigns WHERE campaign_id = ?')
      .get(campaignId);
    if (!row) return null;
    return {
      ...row,
      campaignId: row.campaign_id,
      messageType: row.message_type,
      templateName: row.template_name,
      languageCode: row.language_code,
      components: parseJsonSafe(row.components_json, []),
      textBody: row.text_body,
      recipients: parseJsonSafe(row.recipients_json, []),
      stats: parseJsonSafe(row.stats_json, {}),
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  getAdminSettings() {
    const row = this.db.prepare('SELECT value_json FROM admin_settings WHERE key = ?').get('integrations');
    return row ? parseJsonSafe(row.value_json, {}) : {};
  }

  saveAdminSettings(partial = {}) {
    const now = new Date().toISOString();
    const merged = { ...this.getAdminSettings(), ...partial, updatedAt: now };
    this.db.prepare(`
      INSERT INTO admin_settings (key, value_json, updated_at)
      VALUES ('integrations', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(JSON.stringify(merged), now);
    return merged;
  }

  close() {
    this.db.close();
  }
}
