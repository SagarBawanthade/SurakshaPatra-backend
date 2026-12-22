import express from 'express';

/**
 * JSON body parser middleware that retains the exact raw request bytes
 * on `req.rawBody` so Meta `X-Hub-Signature-256` HMAC validation is accurate.
 */
export function createRawJsonParser() {
  return express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  });
}
