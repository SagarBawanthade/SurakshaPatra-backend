import fs from 'node:fs';
import path from 'node:path';
import { CATEGORY_CONFIGS, WORK_TYPES } from '../config/flowMapping.js';
import { buildDocumentCaption } from '../contract/contractService.js';
import { AppError, ValidationError } from '../utils/errors.js';

function cleanStr(val) {
  return val === undefined || val === null ? '' : String(val).trim();
}

function normalizePhoneDigits(raw) {
  return String(raw || '').replace(/[^\d]/g, '');
}

function validatePositiveNumeric(val, label) {
  const cleaned = cleanStr(val).replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned) || Number(cleaned) <= 0) {
    throw new ValidationError(`${label} must be a positive number`);
  }
  return cleaned;
}

export class AdminService {
  constructor({
    config,
    db,
    pdfGenerator,
    pdfStorage = null,
    whatsappClient,
    googleSheetsService,
    logger = null,
  }) {
    this.config = config;
    this.db = db;
    this.pdfGenerator = pdfGenerator;
    this.pdfStorage = pdfStorage;
    this.whatsappClient = whatsappClient;
    this.googleSheetsService = googleSheetsService;
    this.logger = logger;
  }

  async listContracts(filters = {}) {
    return this.db.queryContracts(filters);
  }

  async getContractDetails(contractNumber) {
    const details = await this.db.getContractDetails(contractNumber);
    if (!details) {
      throw new AppError(`Contract ${contractNumber} not found`, {
        statusCode: 404,
        code: 'CONTRACT_NOT_FOUND',
      });
    }
    return details;
  }

  validatePatchAgainstExisting(patch = {}, existing) {
    const nextWorkType = patch.workType !== undefined ? cleanStr(patch.workType) : existing.workType;
    if (!WORK_TYPES.includes(nextWorkType)) {
      throw new ValidationError(`Unsupported workType: ${nextWorkType}`);
    }

    const nextMeasurementType =
      patch.measurementType !== undefined ? cleanStr(patch.measurementType) : existing.measurementType;
    const categoryCfg = CATEGORY_CONFIGS[nextWorkType];
    if (
      categoryCfg?.enabled &&
      nextMeasurementType &&
      !categoryCfg.measurementTypes.includes(nextMeasurementType)
    ) {
      throw new ValidationError(
        `${nextWorkType} only supports measurementType: ${categoryCfg.measurementTypes.join(', ')}`,
      );
    }

    const mergedOwner = { ...(existing.ownerDetails || {}), ...(patch.ownerDetails || {}) };
    if (!cleanStr(mergedOwner.name) || !cleanStr(mergedOwner.phone) || !cleanStr(mergedOwner.address)) {
      throw new ValidationError('Owner name, phone, and address are required');
    }
    if (cleanStr(mergedOwner.age)) {
      const ageNum = Number(mergedOwner.age);
      if (!Number.isInteger(ageNum) || ageNum < 18 || ageNum > 120) {
        throw new ValidationError('Owner age must be an integer between 18 and 120');
      }
      mergedOwner.age = String(ageNum);
    }

    const mergedContractor = {
      ...(existing.contractorDetails || {}),
      ...(patch.contractorDetails || {}),
    };
    if (
      !cleanStr(mergedContractor.name) ||
      !cleanStr(mergedContractor.phone) ||
      !cleanStr(mergedContractor.address)
    ) {
      throw new ValidationError('Contractor name, phone, and address are required');
    }
    if (cleanStr(mergedContractor.age)) {
      const ageNum = Number(mergedContractor.age);
      if (!Number.isInteger(ageNum) || ageNum < 18 || ageNum > 120) {
        throw new ValidationError('Contractor age must be an integer between 18 and 120');
      }
      mergedContractor.age = String(ageNum);
    }

    const updates = {};
    if (patch.workType !== undefined) updates.workType = nextWorkType;
    if (patch.contractType !== undefined) updates.contractType = cleanStr(patch.contractType) || null;
    if (patch.measurementType !== undefined) updates.measurementType = nextMeasurementType || null;

    if (patch.rate !== undefined) {
      const rawRate = cleanStr(patch.rate);
      if (nextMeasurementType === 'Lumpsum') {
        updates.rate = validatePositiveNumeric(rawRate, 'Contract amount');
      } else if (nextMeasurementType === 'Per Unit') {
        updates.rate = validatePositiveNumeric(rawRate, 'Per-unit rate');
      } else if (nextMeasurementType === 'Percentage') {
        const cleanedPct = rawRate.replace(/%+/g, '').trim();
        const pctNum = Number(cleanedPct);
        if (!cleanedPct || Number.isNaN(pctNum) || !Number.isFinite(pctNum) || pctNum <= 0 || pctNum > 100) {
          throw new ValidationError('Labour percentage must be a number between 0 and 100');
        }
        updates.rate = cleanedPct;
      } else if (!rawRate) {
        throw new ValidationError('Rate cannot be empty');
      } else {
        updates.rate = rawRate;
      }
    }

    if (patch.rateUnit !== undefined) {
      updates.rateUnit = cleanStr(patch.rateUnit) || (nextMeasurementType === 'Percentage' ? '%' : null);
    } else if (nextMeasurementType === 'Percentage' && !existing.rateUnit) {
      updates.rateUnit = '%';
    }
    if (patch.ownerDetails !== undefined) updates.ownerDetails = mergedOwner;
    if (patch.contractorDetails !== undefined) updates.contractorDetails = mergedContractor;
    if (patch.projectDetails !== undefined) {
      updates.projectDetails = {
        ...(existing.projectDetails || {}),
        ...patch.projectDetails,
      };
    }
    if (patch.subcategoryDetails !== undefined) updates.subcategoryDetails = patch.subcategoryDetails;
    if (patch.categoryDetails !== undefined) updates.categoryDetails = patch.categoryDetails;
    if (patch.adminNotes !== undefined) updates.adminNotes = String(patch.adminNotes);
    if (patch.marketingOptOut !== undefined) updates.marketingOptOut = Boolean(patch.marketingOptOut);
    if (patch.editNote !== undefined) updates.editNote = cleanStr(patch.editNote);

    return updates;
  }

  async resolveContractPdfBuffer(contract) {
    if (!contract) return null;
    if (contract.pdf_path && fs.existsSync(contract.pdf_path)) {
      return fs.readFileSync(contract.pdf_path);
    }
    if (this.pdfStorage && contract.pdf?.storage === 'r2' && contract.pdf?.key) {
      return this.pdfStorage.downloadPdfBuffer(contract.pdf.key);
    }
    return (await this.db.getContractPdfBuffer?.(contract)) || null;
  }

  async regeneratePdfForContract(contract) {
    const subcategoryDetails =
      contract.subcategoryDetails || contract.projectDetails?.subcategoryDetails || null;
    const categoryDetails =
      contract.categoryDetails || contract.projectDetails?.categoryDetails || null;

    const pdfResult = await this.pdfGenerator.generateContractPdf({
      contractNumber: contract.contractNumber || contract.contract_number,
      customerPhone: contract.customerPhone || contract.customer_phone,
      submissionStage: contract.submissionStage || contract.submission_stage || 'FINAL',
      workType: contract.workType || contract.work_type,
      isTurnkey: (contract.workType || contract.work_type) === 'Turnkey',
      contractType: contract.contractType || contract.contract_type,
      measurementType: contract.measurementType || contract.measurement_type,
      rate: contract.rate,
      rateUnit: contract.rateUnit || contract.rate_unit,
      ownerDetails: contract.ownerDetails,
      contractorDetails: contract.contractorDetails,
      projectDetails: contract.projectDetails,
      subcategoryDetails,
      categoryDetails,
    });

    let remotePdf = null;
    if (this.pdfStorage) {
      remotePdf = await this.pdfStorage.uploadPdf({
        fileName: pdfResult.fileName,
        buffer: pdfResult.buffer,
        contractNumber: contract.contractNumber || contract.contract_number,
        flowToken: contract.flowToken || contract.flow_token || null,
        customerPhone: contract.customerPhone || contract.customer_phone,
        workType: contract.workType || contract.work_type,
        contractType: contract.contractType || contract.contract_type,
        measurementType: contract.measurementType || contract.measurement_type,
        rate: contract.rate,
        ownerName: contract.ownerDetails?.name || null,
        contractorName: contract.contractorDetails?.name || null,
      });
    }

    await this.db.updateContractPdf(contract.id, {
      ...pdfResult,
      remotePdf,
      forceReplace: true,
      contractNumber: contract.contractNumber || contract.contract_number,
      flowToken: contract.flowToken || contract.flow_token || null,
      customerPhone: contract.customerPhone || contract.customer_phone,
      customerProfileName: contract.customerProfileName || contract.customer_profile_name || null,
      workType: contract.workType || contract.work_type,
      contractType: contract.contractType || contract.contract_type,
      measurementType: contract.measurementType || contract.measurement_type,
      rate: contract.rate,
      ownerDetails: contract.ownerDetails,
      contractorDetails: contract.contractorDetails,
    });

    const details = await this.getContractDetails(contract.contractNumber || contract.contract_number);
    return { pdfResult, contract: details.contract };
  }

  async sendContractPdfOnWhatsApp(contract, bufferOverride = null) {
    const buffer = bufferOverride || (await this.resolveContractPdfBuffer(contract));
    if (!buffer) {
      throw new AppError('Contract PDF buffer is unavailable; please regenerate PDF first.', {
        statusCode: 404,
        code: 'PDF_NOT_FOUND',
      });
    }

    const fileName =
      contract.pdf_file_name ||
      contract.pdf?.fileName ||
      (contract.pdf_path ? path.basename(contract.pdf_path) : `${contract.contractNumber}.pdf`);

    const uploadRes = await this.whatsappClient.uploadMedia({
      filePath: contract.pdf_path,
      buffer,
      filename: fileName,
      mimeType: 'application/pdf',
    });
    const mediaId = uploadRes.id;
    await this.db.updateContractMediaUploaded(contract.id, mediaId);

    const validatedLike = {
      workType: contract.workType || contract.work_type,
      contractType: contract.contractType || contract.contract_type,
      measurementType: contract.measurementType || contract.measurement_type,
      rate: contract.rate,
      rateUnit: contract.rateUnit || contract.rate_unit,
      ownerDetails: contract.ownerDetails,
      contractorDetails: contract.contractorDetails,
      subcategoryDetails:
        contract.subcategoryDetails || contract.projectDetails?.subcategoryDetails || null,
      categoryDetails:
        contract.categoryDetails || contract.projectDetails?.categoryDetails || null,
    };

    const sendRes = await this.whatsappClient.sendDocumentMessage({
      to: contract.customerPhone || contract.customer_phone,
      mediaId,
      filename: fileName,
      caption: buildDocumentCaption(contract.contractNumber || contract.contract_number, validatedLike),
    });
    const documentMessageId = sendRes?.messages?.[0]?.id || null;
    await this.db.markContractSent(contract.id, documentMessageId);

    const updated = await this.getContractDetails(contract.contractNumber || contract.contract_number);
    return updated.contract;
  }

  async updateContract(contractNumber, body = {}, editor = 'admin') {
    const { contract: existing } = await this.getContractDetails(contractNumber);
    const { regeneratePdf = false, resendOnWhatsapp = false, ...patch } = body;

    const updates = this.validatePatchAgainstExisting(patch, existing);
    let updated = await this.db.updateContractByNumber(contractNumber, updates, editor);

    let regeneratedBuffer = null;
    if (regeneratePdf) {
      const regen = await this.regeneratePdfForContract(updated);
      updated = regen.contract;
      regeneratedBuffer = regen.pdfResult.buffer;
    }

    if (resendOnWhatsapp) {
      updated = await this.sendContractPdfOnWhatsApp(updated, regeneratedBuffer);
    }

    return this.getContractDetails(contractNumber);
  }

  async deleteContract(contractNumber) {
    const deleted = await this.db.deleteContractByNumber(contractNumber);
    if (!deleted) {
      throw new AppError(`Contract ${contractNumber} not found`, {
        statusCode: 404,
        code: 'CONTRACT_NOT_FOUND',
      });
    }
    return { deleted: true, contractNumber };
  }

  async getPdfDownloadPayload(contractNumber) {
    const { contract } = await this.getContractDetails(contractNumber);
    const buffer = await this.resolveContractPdfBuffer(contract);
    if (!buffer) {
      throw new AppError(`PDF for contract ${contractNumber} not found`, {
        statusCode: 404,
        code: 'PDF_NOT_FOUND',
      });
    }
    const fileName =
      contract.pdf_file_name ||
      contract.pdf?.fileName ||
      `${contract.contractNumber || contractNumber}.pdf`;
    return { buffer, fileName, contentType: 'application/pdf' };
  }

  async listWorkflows(filters = {}) {
    return this.db.queryWorkflowSessions(filters);
  }

  async listMarketingContacts(filters = {}) {
    return this.db.listMarketingContacts(filters);
  }

  async listTemplates() {
    return this.whatsappClient.listMessageTemplates({ limit: 100 });
  }

  async listMarketingCampaigns(limit = 50) {
    return this.db.listMarketingCampaigns(limit);
  }

  async launchMarketingCampaign(payload = {}, createdBy = 'admin') {
    const name = cleanStr(payload.name);
    if (!name) {
      throw new ValidationError('Campaign name is required');
    }

    const messageType = cleanStr(payload.messageType || 'template').toLowerCase();
    if (!['template', 'text'].includes(messageType)) {
      throw new ValidationError('messageType must be "template" or "text"');
    }

    const templateName = cleanStr(payload.templateName);
    const languageCode = cleanStr(payload.languageCode || 'en');
    const textBody = cleanStr(payload.textBody);
    const bodyParams = Array.isArray(payload.bodyParams)
      ? payload.bodyParams.map((p) => cleanStr(p))
      : [];
    const components = Array.isArray(payload.components) ? payload.components : [];

    if (messageType === 'template' && !templateName) {
      throw new ValidationError('templateName is required for template campaigns');
    }
    if (messageType === 'text' && !textBody) {
      throw new ValidationError('textBody is required for text campaigns');
    }

    let recipientList = [];
    if (Array.isArray(payload.recipients) && payload.recipients.length > 0) {
      recipientList = payload.recipients;
    } else if (payload.useAudienceFromDb) {
      const contacts = await this.db.listMarketingContacts({
        workType: payload.workTypeFilter || '',
      });
      recipientList = contacts.filter((c) => !c.marketingOptOut);
    }

    const deduped = new Map();
    for (const item of recipientList) {
      const rawPhone = typeof item === 'string' ? item : item?.phone;
      const phone = normalizePhoneDigits(rawPhone);
      if (!phone || phone.length < 10) continue;
      if (!deduped.has(phone)) {
        deduped.set(phone, {
          phone,
          name: (typeof item === 'object' && item?.name) || phone,
          status: 'pending',
          messageId: null,
          errorCode: null,
          errorTitle: null,
        });
      }
    }

    const recipients = Array.from(deduped.values());
    if (recipients.length === 0) {
      throw new ValidationError('At least one valid recipient phone number is required');
    }

    const effectiveComponents = [...components];
    if (messageType === 'template' && effectiveComponents.length === 0 && bodyParams.length > 0) {
      effectiveComponents.push({
        type: 'body',
        parameters: bodyParams.map((text) => ({ type: 'text', text: text || '-' })),
      });
    }

    const campaign = await this.db.createMarketingCampaign({
      name,
      messageType,
      templateName: messageType === 'template' ? templateName : null,
      languageCode,
      components: effectiveComponents,
      textBody: messageType === 'text' ? textBody : null,
      status: 'sending',
      recipients,
      createdBy,
    });

    const delayMs = Number.isFinite(payload.delayMs) ? Math.max(0, payload.delayMs) : 100;
    const results = [];
    let sent = 0;
    let failed = 0;

    for (const recipient of recipients) {
      try {
        const personalisedComponents = effectiveComponents.map((comp) => {
          if (comp.type !== 'body' || !Array.isArray(comp.parameters)) return comp;
          return {
            ...comp,
            parameters: comp.parameters.map((param) =>
              param.type === 'text'
                ? { ...param, text: String(param.text || '').replace(/\{\{name\}\}/gi, recipient.name) }
                : param,
            ),
          };
        });

        const res =
          messageType === 'template'
            ? await this.whatsappClient.sendTemplateMessage({
                to: recipient.phone,
                templateName,
                languageCode,
                components: personalisedComponents,
              })
            : await this.whatsappClient.sendTextMessage({
                to: recipient.phone,
                body: textBody.replace(/\{\{name\}\}/gi, recipient.name),
              });

        const messageId = res?.messages?.[0]?.id || null;
        sent += 1;
        results.push({
          ...recipient,
          status: 'sent',
          messageId,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        failed += 1;
        results.push({
          ...recipient,
          status: 'failed',
          errorCode: err.apiCode || err.code || null,
          errorTitle: err.message,
          updatedAt: new Date().toISOString(),
        });
      }

      if (delayMs > 0 && recipients.length > 1) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    const finalStatus =
      failed === 0 ? 'completed' : sent > 0 ? 'completed_with_errors' : 'failed';

    return this.db.updateMarketingCampaign(campaign.campaignId, {
      status: finalStatus,
      recipients: results,
      stats: {
        total: results.length,
        sent,
        delivered: 0,
        read: 0,
        failed,
      },
    });
  }
}
