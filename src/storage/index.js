import { resolveDatabaseProvider } from '../db/index.js';
import { R2PdfStorage } from './r2Storage.js';

export function hasR2Config(config) {
  const r2 = config?.storage?.r2 || {};
  return Boolean((r2.endpoint || r2.accountId) && r2.bucket && r2.accessKeyId && r2.secretAccessKey);
}

export function resolvePdfStorageProvider(config) {
  const configured = (config?.storage?.pdfStorageProvider || 'auto').toLowerCase();
  if (configured === 'r2') return 'r2';
  if (configured === 'gridfs') return 'gridfs';
  if (configured === 'local') return 'local';

  if (hasR2Config(config)) return 'r2';
  return resolveDatabaseProvider(config) === 'mongodb' ? 'gridfs' : 'local';
}

export function createPdfStorage({ config, logger = null } = {}) {
  const provider = resolvePdfStorageProvider(config);
  if (provider !== 'r2') {
    return null;
  }

  const r2 = config.storage.r2;
  return new R2PdfStorage({
    accountId: r2.accountId,
    endpoint: r2.endpoint,
    bucket: r2.bucket,
    accessKeyId: r2.accessKeyId,
    secretAccessKey: r2.secretAccessKey,
    keyPrefix: r2.keyPrefix,
    publicBaseUrl: r2.publicBaseUrl,
    signedUrlTtlSeconds: r2.signedUrlTtlSeconds,
    logger,
  });
}

export { R2PdfStorage };
