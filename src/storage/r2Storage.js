import crypto from 'node:crypto';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

function sanitizeHeaderValue(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[^\x20-\x7E]+/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 256);
}

function sanitizeFilename(fileName) {
  const base = path.basename(String(fileName || 'contract.pdf')).trim();
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '_');
  return cleaned.endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

async function bodyToBuffer(body) {
  if (!body) {
    throw new Error('Empty response body received from Cloudflare R2');
  }
  if (Buffer.isBuffer(body)) return body;
  if (typeof body.transformToByteArray === 'function') {
    return Buffer.from(await body.transformToByteArray());
  }
  const chunks = [];
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Cloudflare R2 (S3-compatible) PDF storage client.
 * Uploads generated contract PDFs under `<keyPrefix>/<YYYY>/<MM>/<filename>`,
 * retrieves buffers on retry, and generates temporary presigned URLs.
 */
export class R2PdfStorage {
  constructor({
    accountId = '',
    endpoint = '',
    bucket,
    accessKeyId,
    secretAccessKey,
    keyPrefix = 'contracts',
    publicBaseUrl = '',
    signedUrlTtlSeconds = 900,
    logger = null,
    s3Client = null,
    presigner = null,
  }) {
    const resolvedEndpoint =
      endpoint || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');

    if (!s3Client) {
      if (!resolvedEndpoint) throw new Error('R2_ACCOUNT_ID or R2_ENDPOINT is required');
      if (!bucket) throw new Error('R2_BUCKET is required');
      if (!accessKeyId || !secretAccessKey) {
        throw new Error('R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are required');
      }
    }

    this.endpoint = resolvedEndpoint;
    this.bucket = bucket;
    this.keyPrefix = String(keyPrefix || '').replace(/^\/+|\/+$/g, '');
    const rawPublic = String(publicBaseUrl || '').trim().replace(/\/+$/g, '');
    this.publicBaseUrl =
      rawPublic && !/^https?:\/\//i.test(rawPublic) ? `https://${rawPublic}` : rawPublic;
    this.signedUrlTtlSeconds = signedUrlTtlSeconds;
    this.logger = logger;
    this.presigner = presigner || getSignedUrl;

    if (!this.publicBaseUrl) {
      this.logger?.warn('R2_PUBLIC_BASE_URL is not configured; PDF public URL will be null');
    }

    this.s3 =
      s3Client ||
      new S3Client({
        region: 'auto',
        endpoint: resolvedEndpoint,
        credentials: {
          accessKeyId,
          secretAccessKey,
        },
      });
  }

  buildObjectKey(fileName, date = new Date()) {
    const safeName = sanitizeFilename(fileName);
    const iso = (date instanceof Date ? date : new Date(date)).toISOString();
    const year = iso.slice(0, 4);
    const month = iso.slice(5, 7);
    return [this.keyPrefix, year, month, safeName].filter(Boolean).join('/');
  }

  async uploadPdf({
    fileName,
    buffer,
    contractNumber = null,
    flowToken = null,
    customerPhone = null,
    workType = null,
    contractType = null,
    measurementType = null,
    rate = null,
    ownerName = null,
    contractorName = null,
    generatedAt = new Date(),
  }) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new Error('Cannot upload empty PDF buffer to Cloudflare R2');
    }

    const safeName = sanitizeFilename(fileName);
    const key = this.buildObjectKey(safeName, generatedAt);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    const rawMeta = {
      'contract-number': contractNumber,
      'flow-token': flowToken,
      'customer-phone': customerPhone,
      'work-type': workType,
      'contract-type': contractType,
      'measurement-type': measurementType,
      rate,
      'owner-name': ownerName,
      'contractor-name': contractorName,
      sha256,
    };

    const metadata = {};
    for (const [metaKey, metaVal] of Object.entries(rawMeta)) {
      const cleaned = sanitizeHeaderValue(metaVal);
      if (cleaned) metadata[metaKey] = cleaned;
    }

    const result = await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: 'application/pdf',
        ContentDisposition: `inline; filename="${safeName}"`,
        Metadata: metadata,
      }),
    );

    const objectUrl = this.publicBaseUrl ? `${this.publicBaseUrl}/${key}` : null;

    const record = {
      storage: 'r2',
      bucket: this.bucket,
      key,
      url: objectUrl,
      publicUrl: objectUrl,
      fileName: safeName,
      contentType: 'application/pdf',
      sizeBytes: buffer.length,
      sha256,
      etag: result?.ETag || null,
      generatedAt,
    };

    this.logger?.info('Uploaded contract PDF to Cloudflare R2', {
      contractNumber,
      bucket: this.bucket,
      key,
      url: objectUrl,
      bytes: buffer.length,
    });

    return record;
  }

  async downloadPdfBuffer(key) {
    if (!key) return null;
    const result = await this.s3.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
    return bodyToBuffer(result?.Body);
  }

  async getSignedDownloadUrl(key, expiresInSeconds = this.signedUrlTtlSeconds) {
    if (!key) return null;
    return this.presigner(
      this.s3,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
      { expiresIn: expiresInSeconds },
    );
  }
}
