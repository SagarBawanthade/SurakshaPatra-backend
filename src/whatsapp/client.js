import fs from 'node:fs';
import path from 'node:path';
import axios from 'axios';
import FormData from 'form-data';
import { WhatsAppApiError } from '../utils/errors.js';
import { retryWithBackoff } from '../utils/retry.js';

export class WhatsAppClient {
  constructor({ config, logger, httpClient = null, graphHttpClient = null }) {
    this.config = config;
    this.logger = logger;
    this.baseUrl = `https://graph.facebook.com/${config.whatsapp.apiVersion}/${config.whatsapp.phoneNumberId}`;
    this.graphBaseUrl = `https://graph.facebook.com/${config.whatsapp.apiVersion}`;
    this.http =
      httpClient ||
      axios.create({
        baseURL: this.baseUrl,
        timeout: config.whatsapp.timeoutMs,
      });
    this.graphHttp =
      graphHttpClient ||
      axios.create({
        baseURL: this.graphBaseUrl,
        timeout: config.whatsapp.timeoutMs,
      });
  }

  getAuthHeaders(extraHeaders = {}) {
    return {
      Authorization: `Bearer ${this.config.whatsapp.accessToken}`,
      ...extraHeaders,
    };
  }

  normalizeAxiosError(error, operation) {
    if (error instanceof WhatsAppApiError) return error;

    const status = error.response?.status;
    const responseData = error.response?.data;
    const errorDetails = responseData?.error?.error_data?.details;
    const apiMessage = [responseData?.error?.message || error.message, errorDetails]
      .filter(Boolean)
      .join(' - ');
    const apiCode = responseData?.error?.code || error.code || null;

    const netCodes = new Set(['ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN']);
    const retryable = status === 429 || (status >= 500 && status < 600) || (!status && netCodes.has(error.code));

    return new WhatsAppApiError(`WhatsApp API ${operation} failed: ${apiMessage}`, {
      statusCode: status || 502,
      apiCode,
      retryable,
      responseData,
    });
  }

  async executeWithRetry(operation, fn) {
    return retryWithBackoff(
      async () => {
        try {
          return await fn();
        } catch (err) {
          throw this.normalizeAxiosError(err, operation);
        }
      },
      {
        maxRetries: this.config.whatsapp.maxRetries,
        baseDelayMs: this.config.whatsapp.retryBaseMs,
        onRetry: ({ attempt, maxRetries, delayMs, error }) => {
          this.logger?.warn('Retrying WhatsApp API call', {
            operation,
            attempt,
            maxRetries,
            delayMs,
            statusCode: error.statusCode,
            apiCode: error.apiCode,
          });
        },
      },
    );
  }

  async sendTextMessage({ to, body }) {
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: {
        preview_url: false,
        body,
      },
    };

    return this.executeWithRetry('sendTextMessage', async () => {
      const response = await this.http.post('/messages', payload, {
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      });
      this.logger?.info('Sent WhatsApp text message', {
        to,
        messageId: response.data?.messages?.[0]?.id,
      });
      return response.data;
    });
  }

  async sendFlowMessage({
    to,
    headerText = 'Suraksha Patra Contract Generator',
    bodyText,
    footerText = 'Powered by Suraksha Patra',
    flowId = this.config.flow.id,
    flowName = this.config.flow.name,
    flowCta = this.config.flow.cta,
    flowToken,
    initialScreen = this.config.flow.initialScreen,
    flowMode = this.config.flow.mode,
    flowData = null,
  }) {
    const parameters = {
      flow_message_version: '3',
      flow_token: flowToken,
      flow_cta: flowCta,
      flow_action: 'navigate',
      flow_action_payload: {
        screen: initialScreen,
        ...(flowData ? { data: flowData } : {}),
      },
    };

    if (flowId) {
      parameters.flow_id = flowId;
    } else {
      parameters.flow_name = flowName;
    }

    if (flowMode) {
      parameters.mode = flowMode;
    }

    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive: {
        type: 'flow',
        ...(headerText ? { header: { type: 'text', text: headerText } } : {}),
        body: { text: bodyText },
        ...(footerText ? { footer: { text: footerText } } : {}),
        action: {
          name: 'flow',
          parameters,
        },
      },
    };

    return this.executeWithRetry('sendFlowMessage', async () => {
      const response = await this.http.post('/messages', payload, {
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      });
      this.logger?.info('Launched WhatsApp Flow', {
        to,
        flowName: flowId || flowName,
        flowToken,
        messageId: response.data?.messages?.[0]?.id,
      });
      return response.data;
    });
  }

  async uploadMedia({ filePath, buffer, filename, mimeType = 'application/pdf' }) {
    const fileBuffer = buffer || fs.readFileSync(filePath);
    const resolvedFilename = filename || (filePath ? path.basename(filePath) : 'contract.pdf');

    return this.executeWithRetry('uploadMedia', async () => {
      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('type', mimeType);
      form.append('file', fileBuffer, {
        filename: resolvedFilename,
        contentType: mimeType,
      });

      const response = await this.http.post('/media', form, {
        headers: this.getAuthHeaders(form.getHeaders()),
      });

      this.logger?.info('Uploaded media to WhatsApp Cloud API', {
        filename: resolvedFilename,
        mediaId: response.data?.id,
      });
      return response.data;
    });
  }

  async sendDocumentMessage({ to, mediaId, filename, caption }) {
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'document',
      document: {
        id: mediaId,
        filename,
        ...(caption ? { caption } : {}),
      },
    };

    return this.executeWithRetry('sendDocumentMessage', async () => {
      const response = await this.http.post('/messages', payload, {
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      });
      this.logger?.info('Sent WhatsApp document message', {
        to,
        mediaId,
        filename,
        messageId: response.data?.messages?.[0]?.id,
      });
      return response.data;
    });
  }

  async sendTemplateMessage({ to, templateName, languageCode = 'en', components = [] }) {
    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: {
          code: languageCode,
        },
        ...(Array.isArray(components) && components.length > 0 ? { components } : {}),
      },
    };

    return this.executeWithRetry('sendTemplateMessage', async () => {
      const response = await this.http.post('/messages', payload, {
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      });
      this.logger?.info('Sent WhatsApp template message', {
        to,
        templateName,
        languageCode,
        messageId: response.data?.messages?.[0]?.id,
      });
      return response.data;
    });
  }

  async listMessageTemplates({ limit = 100, status = null } = {}) {
    const wabaId = this.config.whatsapp.businessAccountId;
    if (!wabaId) {
      throw new WhatsAppApiError(
        'WHATSAPP_BUSINESS_ACCOUNT_ID is required to fetch message templates from Meta',
        { statusCode: 400, retryable: false },
      );
    }

    return this.executeWithRetry('listMessageTemplates', async () => {
      const response = await this.graphHttp.get(`/${wabaId}/message_templates`, {
        headers: this.getAuthHeaders(),
        params: {
          limit,
          ...(status ? { status } : {}),
        },
      });
      return response.data?.data || [];
    });
  }
}
