import crypto from 'node:crypto';
import { SignatureVerificationError } from '../utils/errors.js';

export function computeSignature(rawBody, appSecret) {
  const hmac = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return `sha256=${hmac}`;
}

export function verifySignatureHeader(rawBody, headerValue, appSecret) {
  if (!rawBody || !Buffer.isBuffer(rawBody)) {
    return false;
  }
  if (!headerValue || typeof headerValue !== 'string' || !appSecret) {
    return false;
  }

  const prefix = 'sha256=';
  if (!headerValue.startsWith(prefix)) {
    return false;
  }

  const receivedHex = headerValue.slice(prefix.length).trim();
  if (!/^[a-fA-F0-9]{64}$/.test(receivedHex)) {
    return false;
  }

  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(receivedHex.toLowerCase(), 'hex');

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export function createSignatureMiddleware({ config, logger }) {
  return function verifyWebhookSignature(req, _res, next) {
    if (!config.whatsapp.validateSignature) {
      logger?.debug('Skipping webhook signature verification (VALIDATE_WEBHOOK_SIGNATURE=false)');
      return next();
    }

    const signatureHeader = req.get('x-hub-signature-256');
    const isValid = verifySignatureHeader(req.rawBody, signatureHeader, config.whatsapp.appSecret);

    if (!isValid) {
      logger?.warn('Webhook signature validation failed', {
        hasHeader: Boolean(signatureHeader),
        path: req.originalUrl,
      });
      return next(new SignatureVerificationError('Invalid or missing X-Hub-Signature-256 header'));
    }

    return next();
  };
}
