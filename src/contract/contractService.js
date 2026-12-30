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
  const isPercentage = validated.measurementType === 'Percentage';
  const pricingLabel =
    validated.measurementType === 'Lumpsum'
      ? 'Lump Sum'
      : isPercentage
        ? 'Percentage Basis'
        : validated.measurementType || 'Standard';
  const categoryLine = validated.contractType
    ? `${validated.workType} (${validated.contractType} – ${pricingLabel})`
    : validated.workType;

  const rateLabel =
    validated.measurementType === 'Lumpsum'
      ? 'Total Contract Value'
      : isPercentage
        ? 'Agreed Labour %'
        : 'Agreed Rate';
  const formattedRate = isPercentage
    ? `${String(validated.rate || '').replace(/%+/g, '').trim()}%`
    : `₹ ${formatInrValue(validated.rate)}`;
  const unitSuffix =
    !isPercentage && validated.rateUnit && validated.measurementType !== 'Lumpsum'
      ? ` (${validated.rateUnit})`
      : '';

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
    `• *${rateLabel}:* ${formattedRate}${unitSuffix}`,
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
  constructor({ db, pdfGenerator, pdfStorage = null, whatsappClient, logger }) {
    this.db = db;
    this.pdfGenerator = pdfGenerator;
    this.pdfStorage = pdfStorage;
    this.whatsappClient = whatsappClient;
    this.logger = logger;
  }

  async processFlowSubmission({
    webhookEventId,
    customerPhone,
    contactWaId = null,
    customerProfileName = null,
    responseJson,
  }) {
    const validated = validateFlowSubmission(responseJson);
    const idempotencyKey = validated.flowToken
      ? `flow:${validated.flowToken}`
      : `event:${webhookEventId}`;

    const contractNumber = generateContractNumber();

    const { created, contract } = await this.db.createContractIfAbsent({
      contractNumber,
      idempotencyKey,
      webhookEventId,
      flowToken: validated.flowToken,
      customerPhone,
      customerProfileName,
      contactWaId,
      workType: validated.workType,
      contractType: validated.contractType,
      measurementType: validated.measurementType,
      rate: validated.rate,
      rateUnit: validated.rateUnit,
      ownerDetails: validated.ownerDetails,
      contractorDetails: validated.contractorDetails,
      projectDetails: validated.projectDetails,
      subcategoryDetails: validated.subcategoryDetails,
      categoryDetails: validated.categoryDetails,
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
      let existingBuffer = null;
      if (activeContract.pdf_path && fs.existsSync(activeContract.pdf_path)) {
        existingBuffer = fs.readFileSync(activeContract.pdf_path);
      } else if (this.pdfStorage && activeContract.pdf?.storage === 'r2' && activeContract.pdf?.key) {
        existingBuffer = await this.pdfStorage.downloadPdfBuffer(activeContract.pdf.key);
      } else {
        existingBuffer = await this.db.getContractPdfBuffer?.(activeContract);
      }

      if (existingBuffer) {
        pdfResult = {
          filePath: activeContract.pdf_path,
          fileName:
            activeContract.pdf_file_name ||
            (activeContract.pdf_path
              ? path.basename(activeContract.pdf_path)
              : `${activeContract.contract_number}.pdf`),
          buffer: existingBuffer,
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

        let remotePdf = null;
        if (this.pdfStorage) {
          remotePdf = await this.pdfStorage.uploadPdf({
            fileName: pdfResult.fileName,
            buffer: pdfResult.buffer,
            contractNumber: activeContract.contract_number,
            flowToken: validated.flowToken,
            customerPhone,
            workType: validated.workType,
            contractType: validated.contractType,
            measurementType: validated.measurementType,
            rate: validated.rate,
            ownerName: validated.ownerDetails?.name || null,
            contractorName: validated.contractorDetails?.name || null,
          });
        }

        await this.db.updateContractPdf(activeContract.id, {
          ...pdfResult,
          remotePdf,
          contractNumber: activeContract.contract_number,
          flowToken: validated.flowToken,
          customerPhone,
          customerProfileName,
          workType: validated.workType,
          contractType: validated.contractType,
          measurementType: validated.measurementType,
          rate: validated.rate,
          ownerDetails: validated.ownerDetails,
          contractorDetails: validated.contractorDetails,
        });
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
        await this.db.updateContractMediaUploaded(activeContract.id, mediaId);
      }

      const sendResult = await this.whatsappClient.sendDocumentMessage({
        to: customerPhone,
        mediaId,
        filename: pdfResult.fileName,
        caption: buildDocumentCaption(activeContract.contract_number, validated),
      });

      const documentMessageId = sendResult?.messages?.[0]?.id || null;
      await this.db.markContractSent(activeContract.id, documentMessageId);

      const updatedContract = await this.db.getContractByNumber(activeContract.contract_number);
      return {
        contract: updatedContract,
        duplicate: !created,
        skipped: false,
      };
    } catch (error) {
      await this.db.markContractFailed(activeContract.id, error.message);
      throw error;
    }
  }
}
