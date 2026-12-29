import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

function parseBoolean(value, defaultValue) {
  if (value === undefined || value === '') return defaultValue;
  return String(value).toLowerCase() === 'true';
}

function parseIntOrDefault(value, defaultValue) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? defaultValue : parsed;
}

function parseCssLengthOrDefault(value, defaultValue) {
  const cleaned = String(value || '').trim();
  return /^\d+(\.\d+)?(mm|cm|in|px|pt)$/.test(cleaned) ? cleaned : defaultValue;
}

function normalizePublicBaseUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/g, '');
  if (!cleaned) return '';
  return /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
}

export function loadConfig(overrides = {}, env = process.env) {

  const base = {
    env: env.NODE_ENV || 'development',
    server: {
      port: parseIntOrDefault(env.PORT, 3000),
    },
    logging: {
      level: env.LOG_LEVEL || 'info',
    },
    whatsapp: {
      apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
      businessAccountId: (env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim(),
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
      accessToken: env.WHATSAPP_ACCESS_TOKEN || '',
      verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
      appSecret: env.WHATSAPP_APP_SECRET || '',
      validateSignature: parseBoolean(env.VALIDATE_WEBHOOK_SIGNATURE, true),
      timeoutMs: parseIntOrDefault(env.WHATSAPP_API_TIMEOUT_MS, 15000),
      maxRetries: parseIntOrDefault(env.WHATSAPP_API_MAX_RETRIES, 3),
      retryBaseMs: parseIntOrDefault(env.WHATSAPP_API_RETRY_BASE_MS, 500),
    },
    flow: {
      name: env.WHATSAPP_FLOW_NAME || 'SurakshaPatra',
      id: env.WHATSAPP_FLOW_ID || '',
      cta: env.WHATSAPP_FLOW_CTA || 'Create Contract',
      mode: env.WHATSAPP_FLOW_MODE || 'published',
      initialScreen: env.WHATSAPP_FLOW_INITIAL_SCREEN || 'WORK_TYPE_SELECTION',
    },
    storage: {
      dbPath: path.resolve(env.SQLITE_DB_PATH || './data/surakshapatra.db'),
      pdfOutputDir: path.resolve(env.PDF_OUTPUT_DIR || './generated/contracts'),
      pdfStorageProvider: (env.PDF_STORAGE_PROVIDER || 'auto').trim().toLowerCase(),
      r2: {
        accountId: (env.R2_ACCOUNT_ID || '').trim(),
        endpoint: (env.R2_ENDPOINT || '').trim(),
        bucket: (env.R2_BUCKET || '').trim(),
        accessKeyId: (env.R2_ACCESS_KEY_ID || '').trim(),
        secretAccessKey: (env.R2_SECRET_ACCESS_KEY || '').trim(),
        keyPrefix: (env.R2_KEY_PREFIX || 'contracts').trim().replace(/^\/+|\/+$/g, ''),
        publicBaseUrl: normalizePublicBaseUrl(
          env.R2_PUBLIC_BASE_URL || env.R2_PUBLIC_URL || env.R2_PUBLIC_DEV_URL,
        ),
        signedUrlTtlSeconds: parseIntOrDefault(env.R2_SIGNED_URL_TTL_SECONDS, 900),
      },
    },
    database: {
      provider: (env.DB_PROVIDER || 'auto').trim().toLowerCase(),
      mongodbUri: (env.MONGODB_URI || '').trim(),
      mongodbDbName: (env.MONGODB_DB_NAME || 'surakshapatra').trim(),
      mongodbPdfBucket: (env.MONGODB_PDF_BUCKET || 'contract_pdfs').trim(),
      mongodbConnectTimeoutMs: parseIntOrDefault(env.MONGODB_CONNECT_TIMEOUT_MS, 10000),
    },
    pdf: {
      firstPageTopMargin: parseCssLengthOrDefault(env.PDF_FIRST_PAGE_TOP_MARGIN, '90mm'),
    },
    admin: {
      username: (env.ADMIN_USERNAME || 'admin').trim(),
      password: (env.ADMIN_PASSWORD || '').trim(),
      sessionSecret: (
        env.ADMIN_SESSION_SECRET ||
        env.ADMIN_PASSWORD ||
        env.WHATSAPP_APP_SECRET ||
        ''
      ).trim(),
      sessionTtlHours: parseIntOrDefault(env.ADMIN_SESSION_TTL_HOURS, 24),
    },
    googleSheets: {
      webhookUrl: (env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim(),
      spreadsheetId: (env.GOOGLE_SHEETS_SPREADSHEET_ID || '').trim(),
      tabName: (env.GOOGLE_SHEETS_TAB_NAME || 'Contracts').trim(),
      clientEmail: (env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim(),
      privateKey: (env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim(),
    },
  };

  return {
    ...base,
    ...overrides,
    server: { ...base.server, ...(overrides.server || {}) },
    logging: { ...base.logging, ...(overrides.logging || {}) },
    whatsapp: { ...base.whatsapp, ...(overrides.whatsapp || {}) },
    flow: { ...base.flow, ...(overrides.flow || {}) },
    storage: {
      ...base.storage,
      ...(overrides.storage || {}),
      r2: { ...base.storage.r2, ...(overrides.storage?.r2 || {}) },
    },
    database: { ...base.database, ...(overrides.database || {}) },
    pdf: { ...base.pdf, ...(overrides.pdf || {}) },
    admin: { ...base.admin, ...(overrides.admin || {}) },
    googleSheets: { ...base.googleSheets, ...(overrides.googleSheets || {}) },
  };
}

export function validateConfig(config) {
  const missing = [];
  if (!config.whatsapp.verifyToken) missing.push('WHATSAPP_VERIFY_TOKEN');
  if (!config.whatsapp.accessToken) missing.push('WHATSAPP_ACCESS_TOKEN');
  if (!config.whatsapp.phoneNumberId) missing.push('WHATSAPP_PHONE_NUMBER_ID');
  if (config.whatsapp.validateSignature && !config.whatsapp.appSecret) {
    missing.push('WHATSAPP_APP_SECRET');
  }
  if (!config.flow.id && !config.flow.name) {
    missing.push('WHATSAPP_FLOW_NAME or WHATSAPP_FLOW_ID');
  }
  if (config.database?.provider === 'mongodb' && !config.database?.mongodbUri) {
    missing.push('MONGODB_URI');
  }
  if (config.storage?.pdfStorageProvider === 'r2') {
    const r2 = config.storage.r2 || {};
    if (!r2.endpoint && !r2.accountId) missing.push('R2_ACCOUNT_ID or R2_ENDPOINT');
    if (!r2.bucket) missing.push('R2_BUCKET');
    if (!r2.accessKeyId) missing.push('R2_ACCESS_KEY_ID');
    if (!r2.secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
  }
  return missing;
}
