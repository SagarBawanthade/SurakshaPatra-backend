import crypto from 'node:crypto';
import { TRIGGER_KEYWORDS } from '../config/flowMapping.js';
import { ValidationError } from '../utils/errors.js';

export function isContractTriggerMessage(rawBody) {
  const normalized = String(rawBody || '')
    .trim()
    .toUpperCase()
    // Preserve Unicode combining marks (e.g. Devanagari matras) while stripping punctuation/emojis
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return false;
  if (TRIGGER_KEYWORDS.includes(normalized)) return true;

  // Allow common natural phrases like "hi there", "hello surakshapatra", "start contract",
  // "hiii", or Marathi greetings like "नमस्कार सुरक्षापत्र"
  if (/^H+I+$/.test(normalized)) return true;

  const words = normalized.split(' ');
  if (words.length <= 6) {
    const firstWord = words[0];
    if (
      ['HI', 'HELLO', 'HEY', 'NAMASTE', 'NAMASKAR', 'START', 'BEGIN', 'नमस्कार', 'हाय', 'हॅलो', 'सुरू'].includes(
        firstWord,
      )
    ) {
      return true;
    }
    if (
      normalized.includes('CONTRACT') ||
      normalized.includes('SURAKSHAPATRA') ||
      normalized.includes('SURAKSHA PATRA') ||
      normalized.includes('करार') ||
      normalized.includes('सुरक्षापत्र')
    ) {
      return true;
    }
  }

  return false;
}

function normalizePhone(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim().replace(/^\+/, '');
}

export function isSampleWebhookMessage(message) {
  const from = normalizePhone(message?.from);
  return (
    message?.id === 'ABGGFlA5Fpa' &&
    from === '16315551181'
  );
}

export function extractSenderDetails(message, contacts = []) {
  const rawFrom = normalizePhone(message?.from);
  const matchingContact =
    contacts.find((c) => normalizePhone(c?.wa_id) === rawFrom) || contacts[0] || null;
  const contactWaId = normalizePhone(matchingContact?.wa_id);
  const contactProfileName = matchingContact?.profile?.name
    ? String(matchingContact.profile.name).trim()
    : null;

  return {
    senderPhone: rawFrom || contactWaId,
    contactWaId: contactWaId || null,
    contactProfileName: contactProfileName || null,
  };
}

function tryExtractFlowToken(responseJson) {
  try {
    const parsed =
      typeof responseJson === 'string' ? JSON.parse(responseJson) : responseJson;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { parsedResponse: null, flowToken: null };
    }
    const token = parsed.flow_token || parsed.flowToken || null;
    return {
      parsedResponse: parsed,
      flowToken: token ? String(token).trim() : null,
    };
  } catch {
    return { parsedResponse: null, flowToken: null };
  }
}

export class ConversationHandler {
  constructor({ config = null, db, whatsappClient, contractService, logger }) {
    this.config = config;
    this.db = db;
    this.whatsappClient = whatsappClient;
    this.contractService = contractService;
    this.logger = logger;
  }

  async handleWebhookPayload(payload) {
    if (!payload || payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
      this.logger?.info('Ignoring non-WhatsApp webhook payload', {
        object: payload?.object || null,
      });
      return { processed: 0, duplicates: 0, ignored: 1 };
    }

    let processed = 0;
    let duplicates = 0;
    let ignored = 0;

    for (const entry of payload.entry) {
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        if (!value) continue;

        const metadataPhoneNumberId = value.metadata?.phone_number_id || null;
        const configuredPhoneNumberId = this.config?.whatsapp?.phoneNumberId || null;
        if (
          metadataPhoneNumberId &&
          configuredPhoneNumberId &&
          metadataPhoneNumberId !== configuredPhoneNumberId
        ) {
          this.logger?.warn('Incoming webhook phone_number_id does not match configured WHATSAPP_PHONE_NUMBER_ID', {
            incomingPhoneNumberId: metadataPhoneNumberId,
            configuredPhoneNumberId,
          });
        }

        if (Array.isArray(value.statuses) && value.statuses.length > 0) {
          this.logger?.info('Received WhatsApp message status update', {
            count: value.statuses.length,
            statuses: value.statuses.map((s) => ({
              id: s.id,
              status: s.status,
              recipientId: s.recipient_id,
              errorCode: s.errors?.[0]?.code || null,
              errorTitle: s.errors?.[0]?.title || null,
            })),
          });

          for (const s of value.statuses) {
            try {
              await this.db.recordMessageStatusUpdate?.({
                messageId: s.id,
                status: s.status,
                recipientId: s.recipient_id || null,
                timestamp: s.timestamp || null,
                errorCode: s.errors?.[0]?.code || null,
                errorTitle: s.errors?.[0]?.title || null,
                rawStatus: s,
              });
            } catch (statusErr) {
              this.logger?.warn('Failed to persist WhatsApp status update', {
                messageId: s.id,
                err: statusErr,
              });
            }
          }
        }

        const contacts = Array.isArray(value.contacts) ? value.contacts : [];
        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const message of messages) {
          const outcome = await this.handleSingleMessage(entry.id, message, {
            contacts,
            metadata: value.metadata || null,
          });
          if (outcome === 'processed') processed += 1;
          else if (outcome === 'duplicate') duplicates += 1;
          else ignored += 1;
        }
      }
    }

    return { processed, duplicates, ignored };
  }

  async handleSingleMessage(entryId, message, context = {}) {
    const { senderPhone, contactWaId, contactProfileName } = extractSenderDetails(
      message,
      context.contacts,
    );
    if (!senderPhone) {
      this.logger?.warn('Skipping message without sender phone', { entryId });
      return 'ignored';
    }

    const eventId = message.id || `${entryId || 'entry'}:${senderPhone}:${message.timestamp || Date.now()}`;
    const eventType = this.classifyMessageType(message);
    const phoneNumberId = context.metadata?.phone_number_id || null;

    if (isSampleWebhookMessage(message)) {
      this.logger?.info(
        'Received Meta sample webhook test payload (not a real customer message); skipping outbound WhatsApp API send',
        {
          eventId,
          senderPhone,
          eventType,
          isSampleEvent: true,
          metadataPhoneNumberId: phoneNumberId,
        },
      );
      return 'ignored';
    }

    this.logger?.info('Processing incoming WhatsApp customer message', {
      eventId,
      senderPhone,
      contactWaId,
      contactProfileName,
      eventType,
      isSampleEvent: false,
      metadataPhoneNumberId: phoneNumberId,
    });

    const claimed = await this.db.tryClaimWebhookEvent({
      eventId,
      senderPhone,
      contactWaId,
      contactProfileName,
      phoneNumberId,
      eventType,
      payloadJson: JSON.stringify(message),
      rawPayload: message,
    });

    if (!claimed) {
      const existing = await this.db.getWebhookEvent(eventId);
      this.logger?.info('Duplicate webhook event ignored', {
        eventId,
        senderPhone,
        eventType,
        existingStatus: existing?.status || null,
        previousError: existing?.error_message || null,
      });
      return 'duplicate';
    }

    let extractedFlowToken = null;
    try {
      if (eventType === 'text') {
        await this.handleTextMessage(senderPhone, message.text?.body || '', {
          eventId,
          contactWaId,
          customerProfileName: contactProfileName,
          phoneNumberId,
        });
      } else if (eventType === 'nfm_reply') {
        const responseJson = message.interactive?.nfm_reply?.response_json;
        const { parsedResponse, flowToken } = tryExtractFlowToken(responseJson);
        extractedFlowToken = flowToken;

        await this.db.recordFlowSubmission?.({
          flowToken,
          webhookEventId: eventId,
          customerPhone: senderPhone,
          contactWaId,
          customerProfileName: contactProfileName,
          phoneNumberId,
          rawFlowResponse: responseJson,
          parsedResponse,
        });

        await this.contractService.processFlowSubmission({
          webhookEventId: eventId,
          customerPhone: senderPhone,
          contactWaId,
          customerProfileName: contactProfileName,
          responseJson,
        });
      } else {
        this.logger?.info('Ignoring unsupported message type', {
          eventId,
          senderPhone,
          messageType: message.type,
        });
      }

      await this.db.markWebhookEventProcessed(eventId);
      return 'processed';
    } catch (error) {
      await this.db.markWebhookEventFailed(eventId, error.message);
      this.logger?.error('Failed to process incoming WhatsApp message', {
        eventId,
        senderPhone,
        eventType,
        err: error,
      });

      if (error instanceof ValidationError) {
        if (eventType === 'nfm_reply') {
          await this.db.markWorkflowValidationFailed?.({
            flowToken: extractedFlowToken,
            webhookEventId: eventId,
            errorMessage: error.message,
            validationErrors: error.details?.errors || null,
          });
        }
        await this.safelyNotifyValidationFailure(senderPhone, error.message);
      } else if (eventType === 'nfm_reply') {
        await this.safelyNotifyProcessingFailure(senderPhone);
      }

      throw error;
    }
  }

  classifyMessageType(message) {
    if (message?.type === 'text') return 'text';
    if (message?.type === 'interactive' && message?.interactive?.type === 'nfm_reply') {
      return 'nfm_reply';
    }
    return message?.type || 'unknown';
  }

  async handleTextMessage(senderPhone, rawBody, meta = {}) {
    if (isContractTriggerMessage(rawBody)) {
      const welcomeRes = await this.whatsappClient.sendTextMessage({
        to: senderPhone,
        body: [
          '🏗️ सुरक्षापत्र (SurakshaPatra) मध्ये आपले स्वागत आहे!',
          '',
          'आपल्या बांधकाम कामाचा स्पष्ट व व्यवस्थित करारनामा आता काही सोप्या स्टेप्समध्ये तयार करा.',
          '',
          'सुरुवात करण्यासाठी Create Contract वर क्लिक करा आणि कामाचा प्रकार, व्याप्ती व ठरलेले दर निवडा.',
          '',
          '🤝 करार करा सोपा, काम करा निर्धास्त!',
        ].join('\n'),
      });

      const flowToken = `sp_${senderPhone}_${crypto.randomUUID()}`;
      const flowRes = await this.whatsappClient.sendFlowMessage({
        to: senderPhone,
        headerText: 'सुरक्षापत्र – बांधकाम करारनामा',
        bodyText: [
          'खालील फॉर्ममध्ये कामाची व्याप्ती, ठरलेले दर आणि मालक व कंत्राटदाराची माहिती भरा.',
          '',
          'आपला तयार करारनामा PDF थेट याच WhatsApp चॅटवर पाठवला जाईल.',
        ].join('\n'),
        footerText: 'SurakshaPatra • स्टॅम्प पेपरवर छापण्यासाठी योग्य करारनामे',
        flowToken,
      });

      await this.db.recordFlowLaunch?.({
        flowToken,
        customerPhone: senderPhone,
        contactWaId: meta.contactWaId || null,
        customerProfileName: meta.customerProfileName || null,
        phoneNumberId: meta.phoneNumberId || null,
        triggerWebhookEventId: meta.eventId || null,
        triggerMessageText: rawBody,
        welcomeMessageId: welcomeRes?.messages?.[0]?.id || null,
        flowMessageId: flowRes?.messages?.[0]?.id || null,
        flowId: this.config?.flow?.id || null,
        flowName: this.config?.flow?.name || null,
        flowMode: this.config?.flow?.mode || null,
        initialScreen: this.config?.flow?.initialScreen || null,
      });
      return;
    }

    const replyRes = await this.whatsappClient.sendTextMessage({
      to: senderPhone,
      body: [
        '🏗️ सुरक्षापत्र (SurakshaPatra) मध्ये आपले स्वागत आहे!',
        '',
        'करारनामा तयार करण्यासाठी कृपया *HI*, *START* किंवा *नमस्कार* पाठवा.',
        '',
        '🤝 करार करा सोपा, काम करा निर्धास्त!',
      ].join('\n'),
    });

    await this.db.recordNonTriggerMessage?.({
      webhookEventId: meta.eventId || null,
      customerPhone: senderPhone,
      contactWaId: meta.contactWaId || null,
      customerProfileName: meta.customerProfileName || null,
      phoneNumberId: meta.phoneNumberId || null,
      messageText: rawBody,
      replyMessageId: replyRes?.messages?.[0]?.id || null,
    });
  }

  async safelyNotifyValidationFailure(senderPhone, reason) {
    try {
      await this.whatsappClient.sendTextMessage({
        to: senderPhone,
        body: `We could not generate your contract: ${reason}. Please send HI or START to submit again.`,
      });
    } catch (notifyErr) {
      this.logger?.warn('Failed to send validation error notification to customer', {
        senderPhone,
        err: notifyErr,
      });
    }
  }

  async safelyNotifyProcessingFailure(senderPhone) {
    try {
      await this.whatsappClient.sendTextMessage({
        to: senderPhone,
        body: 'Sorry, we ran into a temporary issue while generating your contract PDF. Please send HI or START to try again.',
      });
    } catch (notifyErr) {
      this.logger?.warn('Failed to send processing failure notification to customer', {
        senderPhone,
        err: notifyErr,
      });
    }
  }
}
