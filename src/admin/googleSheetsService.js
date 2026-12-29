import crypto from 'node:crypto';
import { CONTRACT_EXPORT_COLUMNS, flattenContractForExport } from './exportService.js';
import { AppError } from '../utils/errors.js';

function base64Url(input) {
  return Buffer.from(input).toString('base64url');
}

function buildRowsMatrix(contracts) {
  const headers = CONTRACT_EXPORT_COLUMNS.map((c) => c.header);
  const rows = contracts.map((c) => {
    const flat = flattenContractForExport(c);
    return CONTRACT_EXPORT_COLUMNS.map((col) => String(flat[col.key] ?? ''));
  });
  return { headers, rows };
}

export class GoogleSheetsService {
  constructor({ config, db, logger = null, fetchImpl = null }) {
    this.config = config;
    this.db = db;
    this.logger = logger;
    this.fetch = fetchImpl || globalThis.fetch;
  }

  async resolveSettings() {
    const saved = (await this.db.getAdminSettings?.()) || {};
    const envCfg = this.config?.googleSheets || {};
    return {
      webhookUrl: (saved.googleSheetsWebhookUrl ?? envCfg.webhookUrl ?? '').trim(),
      spreadsheetId: (saved.googleSpreadsheetId ?? envCfg.spreadsheetId ?? '').trim(),
      tabName: (saved.googleSheetTabName ?? envCfg.tabName ?? 'Contracts').trim() || 'Contracts',
      clientEmail: envCfg.clientEmail || '',
      privateKey: envCfg.privateKey || '',
      lastSyncedAt: saved.googleSheetsLastSyncedAt || null,
    };
  }

  async getStatus() {
    const settings = await this.resolveSettings();
    const hasServiceAccount = Boolean(
      settings.spreadsheetId && settings.clientEmail && settings.privateKey,
    );
    const hasWebhook = Boolean(settings.webhookUrl);
    return {
      configured: hasWebhook || hasServiceAccount,
      mode: hasServiceAccount ? 'service_account' : hasWebhook ? 'apps_script_webhook' : 'none',
      webhookUrl: settings.webhookUrl,
      spreadsheetId: settings.spreadsheetId,
      tabName: settings.tabName,
      hasServiceAccountCredentials: Boolean(settings.clientEmail && settings.privateKey),
      lastSyncedAt: settings.lastSyncedAt,
    };
  }

  async saveSettings({ webhookUrl, spreadsheetId, tabName }) {
    const updates = {};
    if (webhookUrl !== undefined) updates.googleSheetsWebhookUrl = String(webhookUrl).trim();
    if (spreadsheetId !== undefined) updates.googleSpreadsheetId = String(spreadsheetId).trim();
    if (tabName !== undefined) updates.googleSheetTabName = String(tabName).trim() || 'Contracts';
    await this.db.saveAdminSettings?.(updates);
    return this.getStatus();
  }

  async getServiceAccountAccessToken(clientEmail, privateKey) {
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64Url(
      JSON.stringify({
        iss: clientEmail,
        scope: 'https://www.googleapis.com/auth/spreadsheets',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      }),
    );
    const unsigned = `${header}.${claims}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const signature = signer.sign(privateKey, 'base64url');
    const assertion = `${unsigned}.${signature}`;

    const tokenRes = await this.fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });

    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson?.access_token) {
      throw new AppError(
        `Google OAuth failed: ${tokenJson?.error_description || tokenJson?.error || tokenRes.status}`,
        { statusCode: 502, code: 'GOOGLE_SHEETS_AUTH_ERROR' },
      );
    }
    return tokenJson.access_token;
  }

  async syncContracts(contracts = []) {
    const settings = await this.resolveSettings();
    const { headers, rows } = buildRowsMatrix(contracts);
    const values = [headers, ...rows];

    if (settings.spreadsheetId && settings.clientEmail && settings.privateKey) {
      const accessToken = await this.getServiceAccountAccessToken(
        settings.clientEmail,
        settings.privateKey,
      );
      const encodedRange = encodeURIComponent(`${settings.tabName}!A1`);
      const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        settings.spreadsheetId,
      )}/values/${encodeURIComponent(settings.tabName)}:clear`;

      await this.fetch(clearUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        settings.spreadsheetId,
      )}/values/${encodedRange}?valueInputOption=USER_ENTERED`;

      const updateRes = await this.fetch(updateUrl, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ range: `${settings.tabName}!A1`, majorDimension: 'ROWS', values }),
      });

      if (!updateRes.ok) {
        const errBody = await updateRes.text();
        throw new AppError(`Google Sheets API sync failed: ${errBody}`, {
          statusCode: 502,
          code: 'GOOGLE_SHEETS_SYNC_FAILED',
        });
      }

      const syncedAt = new Date().toISOString();
      await this.db.saveAdminSettings?.({ googleSheetsLastSyncedAt: syncedAt });
      return {
        synced: true,
        mode: 'service_account',
        rowCount: rows.length,
        tabName: settings.tabName,
        syncedAt,
      };
    }

    if (settings.webhookUrl) {
      const res = await this.fetch(settings.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync_contracts',
          tabName: settings.tabName,
          headers,
          rows,
          syncedAt: new Date().toISOString(),
        }),
      });
      if (!res.ok) {
        const bodyText = await res.text();
        throw new AppError(`Google Sheets webhook failed (${res.status}): ${bodyText}`, {
          statusCode: 502,
          code: 'GOOGLE_SHEETS_WEBHOOK_FAILED',
        });
      }

      const syncedAt = new Date().toISOString();
      await this.db.saveAdminSettings?.({ googleSheetsLastSyncedAt: syncedAt });
      return {
        synced: true,
        mode: 'apps_script_webhook',
        rowCount: rows.length,
        tabName: settings.tabName,
        syncedAt,
      };
    }

    throw new AppError(
      'Google Sheets is not configured. Save a Google Apps Script Webhook URL in Settings or configure Service Account credentials in .env.',
      { statusCode: 400, code: 'GOOGLE_SHEETS_NOT_CONFIGURED' },
    );
  }
}
