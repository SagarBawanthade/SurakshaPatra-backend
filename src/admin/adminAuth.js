import crypto from 'node:crypto';
import { AppError } from '../utils/errors.js';

const COOKIE_NAME = 'sp_admin_session';
const MAX_FAILED_ATTEMPTS = 10;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url').toString('utf8');
}

function timingSafeEqualsText(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function createAdminAuth({ config }) {
  const failedAttempts = new Map();

  function getClientKey(req) {
    const forwarded = req.get('x-forwarded-for');
    if (forwarded) return forwarded.split(',')[0].trim();
    return req.ip || req.socket?.remoteAddress || 'unknown';
  }

  function assertConfigured() {
    const password = config?.admin?.password || '';
    const secret = config?.admin?.sessionSecret || '';
    if (!password || !secret) {
      throw new AppError(
        'Admin dashboard is disabled until ADMIN_PASSWORD is configured in .env',
        { statusCode: 503, code: 'ADMIN_NOT_CONFIGURED' },
      );
    }
  }

  function signToken(username) {
    assertConfigured();
    const ttlHours = Math.max(1, config?.admin?.sessionTtlHours || 24);
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + ttlHours * 3600;
    const payload = base64UrlEncode(JSON.stringify({ sub: username, iat: nowSec, exp: expSec }));
    const sig = crypto
      .createHmac('sha256', config.admin.sessionSecret)
      .update(payload)
      .digest('base64url');
    return {
      token: `${payload}.${sig}`,
      expiresAt: new Date(expSec * 1000).toISOString(),
      maxAgeSec: ttlHours * 3600,
    };
  }

  function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    assertConfigured();
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, receivedSig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', config.admin.sessionSecret)
      .update(payloadB64)
      .digest('base64url');

    if (!timingSafeEqualsText(receivedSig, expectedSig)) {
      return null;
    }

    try {
      const parsed = JSON.parse(base64UrlDecode(payloadB64));
      if (!parsed?.sub || !parsed?.exp) return null;
      if (Math.floor(Date.now() / 1000) >= parsed.exp) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function extractTokenFromRequest(req) {
    const authHeader = req.get('authorization');
    if (authHeader && /^Bearer\s+/i.test(authHeader)) {
      return authHeader.replace(/^Bearer\s+/i, '').trim();
    }
    const cookies = parseCookies(req.get('cookie'));
    return cookies[COOKIE_NAME] || null;
  }

  function isRateLimited(clientKey) {
    const entry = failedAttempts.get(clientKey);
    if (!entry) return false;
    if (Date.now() - entry.firstAttemptAt > LOCKOUT_WINDOW_MS) {
      failedAttempts.delete(clientKey);
      return false;
    }
    return entry.count >= MAX_FAILED_ATTEMPTS;
  }

  function recordFailedAttempt(clientKey) {
    const now = Date.now();
    const entry = failedAttempts.get(clientKey);
    if (!entry || now - entry.firstAttemptAt > LOCKOUT_WINDOW_MS) {
      failedAttempts.set(clientKey, { count: 1, firstAttemptAt: now });
    } else {
      entry.count += 1;
    }
  }

  function login(req, res) {
    assertConfigured();
    const clientKey = getClientKey(req);
    if (isRateLimited(clientKey)) {
      throw new AppError('Too many failed login attempts. Please try again in 15 minutes.', {
        statusCode: 429,
        code: 'RATE_LIMITED',
      });
    }

    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    const expectedUser = config.admin.username || 'admin';
    const expectedPass = config.admin.password || '';

    const validUser = timingSafeEqualsText(username, expectedUser);
    const validPass = timingSafeEqualsText(password, expectedPass);

    if (!validUser || !validPass) {
      recordFailedAttempt(clientKey);
      throw new AppError('Invalid admin username or password', {
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
      });
    }

    failedAttempts.delete(clientKey);
    const { token, expiresAt, maxAgeSec } = signToken(expectedUser);
    const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';

    const cookieFlags = [
      `${COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      `Max-Age=${maxAgeSec}`,
      'HttpOnly',
      'SameSite=Strict',
      ...(isHttps ? ['Secure'] : []),
    ];
    res.setHeader('Set-Cookie', cookieFlags.join('; '));

    return res.status(200).json({
      authenticated: true,
      user: { username: expectedUser },
      token,
      expiresAt,
    });
  }

  function logout(req, res) {
    const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
    const cookieFlags = [
      `${COOKIE_NAME}=`,
      'Path=/',
      'Max-Age=0',
      'HttpOnly',
      'SameSite=Strict',
      ...(isHttps ? ['Secure'] : []),
    ];
    res.setHeader('Set-Cookie', cookieFlags.join('; '));
    return res.status(200).json({ authenticated: false });
  }

  function requireAdmin(req, _res, next) {
    try {
      assertConfigured();
      const token = extractTokenFromRequest(req);
      const session = verifyToken(token);
      if (!session) {
        return next(
          new AppError('Admin authentication required', {
            statusCode: 401,
            code: 'UNAUTHORIZED',
          }),
        );
      }
      req.adminUser = { username: session.sub, expiresAt: new Date(session.exp * 1000).toISOString() };
      return next();
    } catch (err) {
      return next(err);
    }
  }

  return {
    COOKIE_NAME,
    login,
    logout,
    requireAdmin,
    signToken,
    verifyToken,
  };
}
