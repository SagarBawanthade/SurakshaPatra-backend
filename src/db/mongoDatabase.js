import crypto from 'node:crypto';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { GridFSBucket, MongoClient, ObjectId } from 'mongodb';

function parseJsonSafe(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return { rawText: String(raw) };
  }
}

function toIdString(id) {
  if (!id) return null;
  return typeof id === 'string' ? id : id.toString();
}

function normalizeWebhookEventDoc(doc) {
  if (!doc) return null;
  return {
    ...doc,
    id: toIdString(doc._id),
    event_id: doc.eventId,
    sender_phone: doc.senderPhone || null,
    contact_wa_id: doc.contactWaId || null,
    contact_profile_name: doc.contactProfileName || null,
    event_type: doc.eventType,
    status: doc.status,
    error_message: doc.errorMessage || null,
    created_at: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
    updated_at: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : doc.updatedAt,
  };
}

function normalizeContractDoc(doc) {
  if (!doc) return null;
  return {
    ...doc,
    id: toIdString(doc._id),
    contract_number: doc.contractNumber,
    idempotency_key: doc.idempotencyKey,
    webhook_event_id: doc.webhookEventId,
    flow_token: doc.flowToken || null,
    customer_phone: doc.customerPhone,
    customer_profile_name: doc.customerProfileName || null,
    work_type: doc.workType,
    contract_type: doc.contractType || null,
    measurement_type: doc.measurementType || null,
    rate: doc.rate,
    rate_unit: doc.rateUnit || null,
    owner_details_json: doc.ownerDetails ? JSON.stringify(doc.ownerDetails) : null,
    contractor_details_json: doc.contractorDetails ? JSON.stringify(doc.contractorDetails) : null,
    project_details_json: doc.projectDetails ? JSON.stringify(doc.projectDetails) : null,
    raw_response_json: doc.rawFlowSubmission ? JSON.stringify(doc.rawFlowSubmission) : null,
    submission_stage: doc.submissionStage || 'FINAL',
    pdf_path: doc.pdf?.localPath || null,
    pdf_storage: doc.pdf?.storage || null,
    pdf_bucket: doc.pdf?.bucket || null,
    pdf_key: doc.pdf?.key || null,
    pdf_url: doc.pdf?.url || doc.pdf?.publicUrl || doc.pdfUrl || null,
    pdf_public_url: doc.pdf?.publicUrl || doc.pdf?.url || doc.pdfUrl || null,
    pdf_file_id: doc.pdf?.fileId ? toIdString(doc.pdf.fileId) : null,
    pdf_file_name: doc.pdf?.fileName || null,
    pdf_size_bytes: doc.pdf?.sizeBytes ?? null,
    whatsapp_media_id: doc.whatsappMediaId || null,
    whatsapp_document_message_id: doc.whatsappDocumentMessageId || null,
    delivery_status: doc.deliveryStatus || 'pending',
    error_message: doc.errorMessage || null,
    created_at: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
    updated_at: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : doc.updatedAt,
  };
}

function uploadBufferToGridFS(bucket, filename, buffer, metadata) {
  return new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(filename, { metadata });
    uploadStream.on('error', reject);
    uploadStream.on('finish', () => {
      resolve(uploadStream.id);
    });
    Readable.from(buffer).pipe(uploadStream);
  });
}

function downloadStreamToBuffer(downloadStream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    downloadStream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    downloadStream.on('error', reject);
    downloadStream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

/**
 * MongoDB Atlas persistence store with GridFS PDF binary storage and full
 * WhatsApp Flow workflow session tracking.
 */
export class MongoDatabase {
  constructor({
    uri,
    dbName = 'surakshapatra',
    pdfBucketName = 'contract_pdfs',
    connectTimeoutMs = 10000,
    logger = null,
    client = null,
    bucketFactory = null,
  }) {
    if (!uri && !client) {
      throw new Error('MONGODB_URI is required to initialize MongoDatabase');
    }

    this.uri = uri;
    this.dbName = dbName;
    this.pdfBucketName = pdfBucketName;
    this.connectTimeoutMs = connectTimeoutMs;
    this.logger = logger;
    this.client =
      client ||
      new MongoClient(uri, {
        serverSelectionTimeoutMS: connectTimeoutMs,
      });
    this.bucketFactory = bucketFactory;

    this.db = null;
    this.pdfBucket = null;
    this.connectPromise = null;
    this.collections = null;
  }

  async init() {
    return this.ensureConnected();
  }

  async ensureConnected() {
    if (this.collections) {
      return this.collections;
    }

    if (!this.connectPromise) {
      this.connectPromise = this.connectAndSetup().catch((err) => {
        this.connectPromise = null;
        throw err;
      });
    }

    return this.connectPromise;
  }

  async connectAndSetup() {
    await this.client.connect();
    this.db = this.client.db(this.dbName);
    await this.db.command({ ping: 1 });

    this.pdfBucket = this.bucketFactory
      ? this.bucketFactory(this.db, this.pdfBucketName)
      : new GridFSBucket(this.db, { bucketName: this.pdfBucketName });

    const webhookEvents = this.db.collection('webhook_events');
    const workflowSessions = this.db.collection('workflow_sessions');
    const contracts = this.db.collection('contracts');

    await Promise.all([
      webhookEvents.createIndex({ eventId: 1 }, { unique: true }),
      webhookEvents.createIndex({ status: 1 }),
      webhookEvents.createIndex({ senderPhone: 1, createdAt: -1 }),

      workflowSessions.createIndex(
        { flowToken: 1 },
        { unique: true, partialFilterExpression: { flowToken: { $type: 'string' } } },
      ),
      workflowSessions.createIndex({ customerPhone: 1, createdAt: -1 }),
      workflowSessions.createIndex(
        { 'submission.webhookEventId': 1 },
        { partialFilterExpression: { 'submission.webhookEventId': { $type: 'string' } } },
      ),
      workflowSessions.createIndex(
        { 'outboundFlow.welcomeMessageId': 1 },
        { partialFilterExpression: { 'outboundFlow.welcomeMessageId': { $type: 'string' } } },
      ),
      workflowSessions.createIndex(
        { 'outboundFlow.flowMessageId': 1 },
        { partialFilterExpression: { 'outboundFlow.flowMessageId': { $type: 'string' } } },
      ),
      workflowSessions.createIndex(
        { 'contract.documentMessageId': 1 },
        { partialFilterExpression: { 'contract.documentMessageId': { $type: 'string' } } },
      ),
      workflowSessions.createIndex({ stage: 1, updatedAt: -1 }),

      contracts.createIndex({ idempotencyKey: 1 }, { unique: true }),
      contracts.createIndex({ contractNumber: 1 }, { unique: true }),
      contracts.createIndex({ customerPhone: 1, createdAt: -1 }),
      contracts.createIndex(
        { flowToken: 1 },
        { partialFilterExpression: { flowToken: { $type: 'string' } } },
      ),
      contracts.createIndex(
        { 'pdf.key': 1 },
        { partialFilterExpression: { 'pdf.key': { $type: 'string' } } },
      ),
      contracts.createIndex({ deliveryStatus: 1, updatedAt: -1 }),
    ]);

    this.collections = { webhookEvents, workflowSessions, contracts };
    this.logger?.info('Connected to MongoDB Atlas', {
      dbName: this.dbName,
      pdfBucket: this.pdfBucketName,
    });
    return this.collections;
  }

  async tryClaimWebhookEvent({
    eventId,
    senderPhone = null,
    contactWaId = null,
    contactProfileName = null,
    phoneNumberId = null,
    eventType,
    payloadJson = null,
    rawPayload = null,
  }) {
    const { webhookEvents } = await this.ensureConnected();
    const now = new Date();
    const parsedPayload = rawPayload || parseJsonSafe(payloadJson);

    try {
      await webhookEvents.insertOne({
        eventId,
        senderPhone,
        contactWaId,
        contactProfileName,
        phoneNumberId,
        eventType,
        status: 'processing',
        payload: parsedPayload,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      });
      return true;
    } catch (err) {
      if (err?.code === 11000) {
        return false;
      }
      throw err;
    }
  }

  async markWebhookEventProcessed(eventId) {
    const { webhookEvents } = await this.ensureConnected();
    await webhookEvents.updateOne(
      { eventId },
      { $set: { status: 'processed', errorMessage: null, updatedAt: new Date() } },
    );
  }

  async markWebhookEventFailed(eventId, errorMessage) {
    const { webhookEvents } = await this.ensureConnected();
    await webhookEvents.updateOne(
      { eventId },
      { $set: { status: 'failed', errorMessage, updatedAt: new Date() } },
    );
  }

  async getWebhookEvent(eventId) {
    const { webhookEvents } = await this.ensureConnected();
    const doc = await webhookEvents.findOne({ eventId });
    return normalizeWebhookEventDoc(doc);
  }

  async recordFlowLaunch({
    flowToken,
    customerPhone,
    contactWaId = null,
    customerProfileName = null,
    phoneNumberId = null,
    triggerWebhookEventId = null,
    triggerMessageText = null,
    welcomeMessageId = null,
    flowMessageId = null,
    flowId = null,
    flowName = null,
    flowMode = null,
    initialScreen = null,
  }) {
    const { workflowSessions } = await this.ensureConnected();
    const now = new Date();

    await workflowSessions.updateOne(
      { flowToken },
      {
        $setOnInsert: {
          flowToken,
          messageStatuses: [],
          submission: null,
          contract: null,
          createdAt: now,
        },
        $set: {
          customerPhone,
          contactWaId,
          customerProfileName,
          phoneNumberId,
          stage: 'flow_launched',
          trigger: {
            webhookEventId: triggerWebhookEventId,
            messageText: triggerMessageText,
            receivedAt: now,
          },
          outboundFlow: {
            welcomeMessageId,
            flowMessageId,
            flowId,
            flowName,
            flowMode,
            initialScreen,
            sentAt: now,
          },
          updatedAt: now,
        },
      },
      { upsert: true },
    );
  }

  async recordNonTriggerMessage({
    webhookEventId,
    customerPhone,
    contactWaId = null,
    customerProfileName = null,
    phoneNumberId = null,
    messageText = '',
    replyMessageId = null,
  }) {
    const { workflowSessions } = await this.ensureConnected();
    const now = new Date();

    await workflowSessions.updateOne(
      { 'trigger.webhookEventId': webhookEventId },
      {
        $setOnInsert: {
          messageStatuses: [],
          submission: null,
          contract: null,
          createdAt: now,
        },
        $set: {
          customerPhone,
          contactWaId,
          customerProfileName,
          phoneNumberId,
          stage: 'prompted_to_start',
          trigger: {
            webhookEventId,
            messageText,
            receivedAt: now,
          },
          outboundPrompt: {
            replyMessageId,
            sentAt: now,
          },
          updatedAt: now,
        },
      },
      { upsert: true },
    );
  }

  async recordFlowSubmission({
    flowToken = null,
    webhookEventId,
    customerPhone,
    contactWaId = null,
    customerProfileName = null,
    phoneNumberId = null,
    rawFlowResponse = null,
    parsedResponse = null,
  }) {
    const { workflowSessions } = await this.ensureConnected();
    const now = new Date();
    const parsedPayload = parsedResponse || parseJsonSafe(rawFlowResponse);
    const rawResponseJson =
      typeof rawFlowResponse === 'string' ? rawFlowResponse : JSON.stringify(parsedPayload);

    const filter = flowToken ? { flowToken } : { 'submission.webhookEventId': webhookEventId };

    await workflowSessions.updateOne(
      filter,
      {
        $setOnInsert: {
          ...(flowToken ? { flowToken } : {}),
          messageStatuses: [],
          contract: null,
          createdAt: now,
        },
        $set: {
          customerPhone,
          ...(contactWaId ? { contactWaId } : {}),
          ...(customerProfileName ? { customerProfileName } : {}),
          ...(phoneNumberId ? { phoneNumberId } : {}),
          stage: 'submission_received',
          submission: {
            webhookEventId,
            receivedAt: now,
            rawResponseJson,
            parsedPayload,
          },
          updatedAt: now,
        },
      },
      { upsert: true },
    );
  }

  async markWorkflowValidationFailed({
    flowToken = null,
    webhookEventId,
    errorMessage,
    validationErrors = null,
  }) {
    const { workflowSessions } = await this.ensureConnected();
    const now = new Date();
    const filter = flowToken ? { flowToken } : { 'submission.webhookEventId': webhookEventId };
    const isDraft = /draft/i.test(String(errorMessage || ''));

    await workflowSessions.updateOne(filter, {
      $set: {
        stage: isDraft ? 'draft_rejected' : 'validation_failed',
        validationError: {
          message: errorMessage,
          errors: validationErrors,
          failedAt: now,
        },
        updatedAt: now,
      },
    });
  }

  async recordMessageStatusUpdate({
    messageId,
    status,
    recipientId = null,
    timestamp = null,
    errorCode = null,
    errorTitle = null,
    rawStatus = null,
  }) {
    if (!messageId) return;
    const { workflowSessions, contracts } = await this.ensureConnected();
    const now = new Date();
    const statusEntry = {
      messageId,
      status,
      recipientId,
      timestamp,
      errorCode,
      errorTitle,
      rawStatus,
      updatedAt: now,
    };

    await Promise.all([
      workflowSessions.updateMany(
        {
          $or: [
            { 'outboundFlow.welcomeMessageId': messageId },
            { 'outboundFlow.flowMessageId': messageId },
            { 'outboundPrompt.replyMessageId': messageId },
            { 'contract.documentMessageId': messageId },
          ],
        },
        {
          $push: { messageStatuses: statusEntry },
          $set: {
            lastMessageStatus: statusEntry,
            updatedAt: now,
          },
        },
      ),
      contracts.updateMany(
        { whatsappDocumentMessageId: messageId },
        {
          $push: { messageStatuses: statusEntry },
          $set: {
            lastWhatsAppStatus: status,
            lastWhatsAppStatusAt: now,
            updatedAt: now,
          },
        },
      ),
    ]);
  }

  async getContractByIdempotencyKey(idempotencyKey) {
    const { contracts } = await this.ensureConnected();
    const doc = await contracts.findOne({ idempotencyKey });
    return normalizeContractDoc(doc);
  }

  async getContractByNumber(contractNumber) {
    const { contracts } = await this.ensureConnected();
    const doc = await contracts.findOne({ contractNumber });
    return normalizeContractDoc(doc);
  }

  async createContractIfAbsent({
    contractNumber,
    idempotencyKey,
    webhookEventId,
    flowToken = null,
    customerPhone,
    customerProfileName = null,
    contactWaId = null,
    workType,
    contractType = null,
    measurementType = null,
    rate,
    rateUnit = null,
    ownerDetails,
    contractorDetails,
    projectDetails = null,
    subcategoryDetails = null,
    categoryDetails = null,
    rawResponseJson,
    submissionStage = 'FINAL',
  }) {
    const { contracts, workflowSessions } = await this.ensureConnected();
    const existing = await contracts.findOne({ idempotencyKey });
    if (existing) {
      return { created: false, contract: normalizeContractDoc(existing) };
    }

    const now = new Date();
    const rawFlowSubmission = parseJsonSafe(rawResponseJson);
    const doc = {
      _id: new ObjectId(),
      contractNumber,
      idempotencyKey,
      webhookEventId,
      ...(flowToken ? { flowToken } : {}),
      customerPhone,
      customerProfileName,
      contactWaId,
      workType,
      contractType,
      measurementType,
      rate: String(rate),
      rateUnit,
      ownerDetails,
      contractorDetails,
      projectDetails,
      subcategoryDetails,
      categoryDetails,
      rawFlowSubmission,
      submissionStage,
      pdf: null,
      pdfUrl: null,
      whatsappMediaId: null,
      whatsappDocumentMessageId: null,
      deliveryStatus: 'pending',
      errorMessage: null,
      messageStatuses: [],
      createdAt: now,
      updatedAt: now,
    };

    try {
      await contracts.insertOne(doc);
    } catch (err) {
      if (err?.code === 11000) {
        const dup = await contracts.findOne({ idempotencyKey });
        if (dup) {
          return { created: false, contract: normalizeContractDoc(dup) };
        }
      }
      throw err;
    }

    const sessionFilter = flowToken
      ? { flowToken }
      : { 'submission.webhookEventId': webhookEventId };
    await workflowSessions.updateOne(sessionFilter, {
      $set: {
        stage: 'contract_created',
        contract: {
          contractId: toIdString(doc._id),
          contractNumber,
          idempotencyKey,
          workType,
          contractType,
          measurementType,
          rate: String(rate),
          rateUnit,
          ownerDetails,
          contractorDetails,
          projectDetails,
          deliveryStatus: 'pending',
        },
        updatedAt: now,
      },
    });

    return { created: true, contract: normalizeContractDoc(doc) };
  }

  resolveContractObjectId(contractId) {
    if (contractId instanceof ObjectId) return contractId;
    if (typeof contractId === 'string' && ObjectId.isValid(contractId)) {
      return new ObjectId(contractId);
    }
    return contractId;
  }

  async updateContractPdf(contractId, pdfInput) {
    const { contracts, workflowSessions } = await this.ensureConnected();
    const resolvedId = this.resolveContractObjectId(contractId);
    const existing = await contracts.findOne({ _id: resolvedId });
    const now = new Date();

    const filePath = typeof pdfInput === 'string' ? pdfInput : pdfInput?.filePath || null;
    const fileName =
      (typeof pdfInput === 'object' && pdfInput?.fileName) ||
      (filePath ? filePath.split(/[/\\]/).pop() : 'contract.pdf');

    let buffer = typeof pdfInput === 'object' ? pdfInput?.buffer || null : null;
    if (!buffer && filePath && fs.existsSync(filePath)) {
      buffer = fs.readFileSync(filePath);
    }

    let pdfRecord = existing?.pdf || null;
    if (typeof pdfInput === 'object' && pdfInput?.remotePdf) {
      pdfRecord = {
        ...pdfInput.remotePdf,
        localPath: filePath,
      };
    } else if (!pdfRecord?.fileId && !pdfRecord?.key && buffer) {
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const metadata = {
        contentType: 'application/pdf',
        contractId: toIdString(resolvedId),
        contractNumber: existing?.contractNumber || pdfInput?.contractNumber || null,
        flowToken: existing?.flowToken || pdfInput?.flowToken || null,
        customerPhone: existing?.customerPhone || pdfInput?.customerPhone || null,
        customerProfileName:
          existing?.customerProfileName || pdfInput?.customerProfileName || null,
        workType: existing?.workType || pdfInput?.workType || null,
        contractType: existing?.contractType || pdfInput?.contractType || null,
        measurementType: existing?.measurementType || pdfInput?.measurementType || null,
        rate: existing?.rate || pdfInput?.rate || null,
        ownerName: existing?.ownerDetails?.name || pdfInput?.ownerDetails?.name || null,
        contractorName:
          existing?.contractorDetails?.name || pdfInput?.contractorDetails?.name || null,
        sha256,
        uploadedAt: now,
      };

      const fileId = await uploadBufferToGridFS(this.pdfBucket, fileName, buffer, metadata);
      pdfRecord = {
        storage: 'gridfs',
        bucket: this.pdfBucketName,
        fileId,
        fileName,
        localPath: filePath,
        contentType: 'application/pdf',
        sizeBytes: buffer.length,
        sha256,
        generatedAt: now,
      };
    } else if (!pdfRecord) {
      pdfRecord = {
        storage: 'local',
        bucket: null,
        fileId: null,
        fileName,
        localPath: filePath,
        contentType: 'application/pdf',
        sizeBytes: buffer ? buffer.length : null,
        sha256: null,
        generatedAt: now,
      };
    }

    const pdfUrl = pdfRecord?.url || pdfRecord?.publicUrl || null;

    await contracts.updateOne(
      { _id: resolvedId },
      {
        $set: {
          pdf: pdfRecord,
          pdfUrl,
          deliveryStatus: 'pdf_generated',
          updatedAt: now,
        },
      },
    );

    if (existing?.contractNumber) {
      await workflowSessions.updateOne(
        { 'contract.contractNumber': existing.contractNumber },
        {
          $set: {
            stage: 'pdf_generated',
            'contract.deliveryStatus': 'pdf_generated',
            'contract.pdf': pdfRecord,
            'contract.pdfUrl': pdfUrl,
            updatedAt: now,
          },
        },
      );
    }

    return pdfRecord;
  }

  async getContractPdfBuffer(contract) {
    if (!contract) return null;

    if (contract.pdf_path && fs.existsSync(contract.pdf_path)) {
      return fs.readFileSync(contract.pdf_path);
    }

    const rawFileId = contract.pdf?.fileId || contract.pdf_file_id;
    if (!rawFileId) return null;

    await this.ensureConnected();
    const fileId = this.resolveContractObjectId(rawFileId);
    const downloadStream = this.pdfBucket.openDownloadStream(fileId);
    return downloadStreamToBuffer(downloadStream);
  }

  async updateContractMediaUploaded(contractId, mediaId) {
    const { contracts, workflowSessions } = await this.ensureConnected();
    const resolvedId = this.resolveContractObjectId(contractId);
    const now = new Date();
    const existing = await contracts.findOne({ _id: resolvedId });

    await contracts.updateOne(
      { _id: resolvedId },
      {
        $set: {
          whatsappMediaId: mediaId,
          deliveryStatus: 'media_uploaded',
          updatedAt: now,
        },
      },
    );

    if (existing?.contractNumber) {
      await workflowSessions.updateOne(
        { 'contract.contractNumber': existing.contractNumber },
        {
          $set: {
            stage: 'media_uploaded',
            'contract.whatsappMediaId': mediaId,
            'contract.deliveryStatus': 'media_uploaded',
            updatedAt: now,
          },
        },
      );
    }
  }

  async markContractSent(contractId, documentMessageId = null) {
    const { contracts, workflowSessions } = await this.ensureConnected();
    const resolvedId = this.resolveContractObjectId(contractId);
    const now = new Date();
    const existing = await contracts.findOne({ _id: resolvedId });

    await contracts.updateOne(
      { _id: resolvedId },
      {
        $set: {
          deliveryStatus: 'sent',
          ...(documentMessageId ? { whatsappDocumentMessageId: documentMessageId } : {}),
          errorMessage: null,
          sentAt: now,
          updatedAt: now,
        },
      },
    );

    if (existing?.contractNumber) {
      await workflowSessions.updateOne(
        { 'contract.contractNumber': existing.contractNumber },
        {
          $set: {
            stage: 'sent',
            'contract.deliveryStatus': 'sent',
            ...(documentMessageId ? { 'contract.documentMessageId': documentMessageId } : {}),
            completedAt: now,
            updatedAt: now,
          },
        },
      );
    }
  }

  async markContractFailed(contractId, errorMessage) {
    const { contracts, workflowSessions } = await this.ensureConnected();
    const resolvedId = this.resolveContractObjectId(contractId);
    const now = new Date();
    const existing = await contracts.findOne({ _id: resolvedId });

    await contracts.updateOne(
      { _id: resolvedId },
      {
        $set: {
          deliveryStatus: 'failed',
          errorMessage,
          updatedAt: now,
        },
      },
    );

    if (existing?.contractNumber) {
      await workflowSessions.updateOne(
        { 'contract.contractNumber': existing.contractNumber },
        {
          $set: {
            stage: 'failed',
            'contract.deliveryStatus': 'failed',
            'contract.errorMessage': errorMessage,
            updatedAt: now,
          },
        },
      );
    }
  }

  async listContracts(limit = 50) {
    const { contracts } = await this.ensureConnected();
    const docs = await contracts.find({}).sort({ createdAt: -1 }).limit(limit).toArray();
    return docs.map(normalizeContractDoc);
  }

  async getWorkflowSessionByFlowToken(flowToken) {
    const { workflowSessions } = await this.ensureConnected();
    return workflowSessions.findOne({ flowToken });
  }

  async listWorkflowSessions(limit = 50) {
    const { workflowSessions } = await this.ensureConnected();
    return workflowSessions.find({}).sort({ updatedAt: -1 }).limit(limit).toArray();
  }

  async close() {
    if (this.client && typeof this.client.close === 'function') {
      await this.client.close();
    }
    this.collections = null;
    this.connectPromise = null;
  }
}
