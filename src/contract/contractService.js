import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validateFlowSubmission } from './contractValidator.js';

function formatInrValue(rawRate) {
  const str = String(rawRate || '').trim();
  if (!str) return '';
  const cleaned = str.replace(/,/g, '');
  if (/^\d+(\.\d+)?$/.test(cleaned)) {
    return Number(cleaned).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }
  return str;
}

export function buildDocumentCaption(contractNumber, validated) {
  const pricingLabel =
    validated.measurementType === 'Lumpsum' ? 'Lump Sum' : validated.measurementType || 'Standard';
  const categoryLine = validated.contractType
    ? `${validated.workType} (${validated.contractType} – ${pricingLabel})`
    : validated.workType;

  const rateLabel =
    validated.measurementType === 'Lumpsum' ? 'Total Contract Value' : 'Agreed Rate';
  const formattedRate = formatInrValue(validated.rate);
  const unitSuffix =
    validated.rateUnit && validated.measurementType !== 'Lumpsum' ? ` (${validated.rateUnit})` : '';

  const lines = [
    '✅ *Suraksha Patra Construction Contract Ready*',
    '',
    `• *Contract No:* ${contractNumber}`,
    `• *Category:* ${categoryLine}`,
  ];

  const scopeText =
    validated.subcategoryDetails?.selectedText || validated.categoryDetails?.selectedText;
  if (scopeText) {
    lines.push(`• *Scope:* ${scopeText}`);
  }

  lines.push(
    `• *Owner:* ${validated.ownerDetails?.name || '—'}`,
    `• *Contractor:* ${validated.contractorDetails?.name || '—'}`,
    `• *${rateLabel}:* ₹ ${formattedRate}${unitSuffix}`,
    '',
    '📄 Print-ready A4 PDF formatted for Indian non-judicial stamp paper (Page 1 margin) with a dedicated final signature page.',
  );

  return lines.join('\n');
}

export function generateContractNumber() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `SP-${datePart}-${randomPart}`;
}

export class ContractService {
  constructor({ db, pdfGenerator, whatsappClient, logger }) {
    this.db = db;
    this.pdfGenerator = pdfGenerator;
    this.whatsappClient = whatsappClient;
    this.logger = logger;
  }

  async processFlowSubmission({ webhookEventId, customerPhone, responseJson }) {
    const validated = validateFlowSubmission(responseJson);
    const idempotencyKey = validated.flowToken
      ? `flow:${validated.flowToken}`
      : `event:${webhookEventId}`;

    const contractNumber = generateContractNumber();

    const { created, contract } = this.db.createContractIfAbsent({
      contractNumber,
      idempotencyKey,
      webhookEventId,
      flowToken: validated.flowToken,
      customerPhone,
      workType: validated.workType,
      contractType: validated.contractType,
      measurementType: validated.measurementType,
      rate: validated.rate,
      rateUnit: validated.rateUnit,
      ownerDetails: validated.ownerDetails,
      contractorDetails: validated.contractorDetails,
      projectDetails: validated.projectDetails,
      rawResponseJson: validated.rawPayload,
      submissionStage: validated.submissionStage,
    });

    if (!created && contract.delivery_status === 'sent') {
      this.logger?.info('Skipping duplicate contract submission already sent', {
        contractNumber: contract.contract_number,
        idempotencyKey,
      });
      return {
        contract,
        duplicate: true,
        skipped: true,
      };
    }

    const activeContract = contract;

    try {
      let pdfResult;
      if (activeContract.pdf_path && fs.existsSync(activeContract.pdf_path)) {
        pdfResult = {
          filePath: activeContract.pdf_path,
          fileName: path.basename(activeContract.pdf_path),
          buffer: fs.readFileSync(activeContract.pdf_path),
        };
      } else {
        pdfResult = await this.pdfGenerator.generateContractPdf({
          contractNumber: activeContract.contract_number,
          customerPhone,
          submissionStage: validated.submissionStage,
          workType: validated.workType,
          isTurnkey: validated.isTurnkey,
          contractType: validated.contractType,
          measurementType: validated.measurementType,
          rate: validated.rate,
          rateUnit: validated.rateUnit,
          ownerDetails: validated.ownerDetails,
          contractorDetails: validated.contractorDetails,
          projectDetails: validated.projectDetails,
          subcategoryDetails: validated.subcategoryDetails,
          categoryDetails: validated.categoryDetails,
        });
        this.db.updateContractPdf(activeContract.id, pdfResult.filePath);
      }

      let mediaId = activeContract.whatsapp_media_id;
      if (!mediaId) {
        const uploadResponse = await this.whatsappClient.uploadMedia({
          filePath: pdfResult.filePath,
          buffer: pdfResult.buffer,
          filename: pdfResult.fileName,
          mimeType: 'application/pdf',
        });
        mediaId = uploadResponse.id;
        this.db.updateContractMediaUploaded(activeContract.id, mediaId);
      }

      await this.whatsappClient.sendDocumentMessage({
        to: customerPhone,
        mediaId,
        filename: pdfResult.fileName,
        caption: buildDocumentCaption(activeContract.contract_number, validated),
      });

      this.db.markContractSent(activeContract.id);

      const updatedContract = this.db.getContractByNumber(activeContract.contract_number);
      return {
        contract: updatedContract,
        duplicate: !created,
        skipped: false,
      };
    } catch (error) {
      this.db.markContractFailed(activeContract.id, error.message);
      throw error;
    }
  }
}
