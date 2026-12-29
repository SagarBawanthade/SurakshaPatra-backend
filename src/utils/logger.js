const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

const SENSITIVE_KEYS = new Set([
  'accesstoken',
  'access_token',
  'authorization',
  'appsecret',
  'app_secret',
  'verifytoken',
  'verify_token',
  'password',
  'secret',
  'mongodburi',
  'mongodb_uri',
  'accesskeyid',
  'access_key_id',
  'secretaccesskey',
  'secret_access_key',
  'adminpassword',
  'admin_password',
  'adminsessionsecret',
  'admin_session_secret',
  'privatekey',
  'private_key',
  'googleserviceaccountprivatekey',
  'google_service_account_private_key',
]);

export function redact(value, depth = 0) {
  if (depth > 5 || value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else if (val instanceof Error) {
      out[key] = { name: val.name, message: val.message, code: val.code, stack: val.stack };
    } else {
      out[key] = redact(val, depth + 1);
    }
  }
  return out;
}

export function createLogger(level = 'info') {
  const threshold = LEVELS[level] ?? LEVELS.info;

  function log(lvl, message, meta) {
    if ((LEVELS[lvl] ?? LEVELS.info) < threshold) return;

    const entry = {
      timestamp: new Date().toISOString(),
      level: lvl,
      message,
      ...(meta ? { meta: redact(meta) } : {}),
    };

    const line = JSON.stringify(entry);
    if (lvl === 'error') {
      console.error(line);
    } else if (lvl === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  return {
    debug: (message, meta) => log('debug', message, meta),
    info: (message, meta) => log('info', message, meta),
    warn: (message, meta) => log('warn', message, meta),
    error: (message, meta) => log('error', message, meta),
  };
}
