export function createWebhookController({ config, conversationHandler, logger, pendingTasks }) {
  function verifyWebhook(req, res) {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token && token === config.whatsapp.verifyToken) {
      logger?.info('Meta webhook verification succeeded');
      return res.status(200).send(String(challenge || ''));
    }

    logger?.warn('Meta webhook verification failed', {
      mode,
      hasToken: Boolean(token),
    });
    return res.status(403).json({
      error: 'VERIFICATION_FAILED',
      message: 'Invalid webhook verify token or mode',
    });
  }

  function receiveWebhook(req, res) {
    const payload = req.body;
    const firstEntry = Array.isArray(payload?.entry) ? payload.entry[0] : null;
    const firstChange = Array.isArray(firstEntry?.changes) ? firstEntry.changes[0] : null;
    const firstValue = firstChange?.value || null;

    logger?.info('Webhook POST received', {
      object: payload?.object || null,
      entryCount: Array.isArray(payload?.entry) ? payload.entry.length : 0,
      field: firstChange?.field || null,
      metadataPhoneNumberId: firstValue?.metadata?.phone_number_id || null,
      messageCount: Array.isArray(firstValue?.messages) ? firstValue.messages.length : 0,
      statusCount: Array.isArray(firstValue?.statuses) ? firstValue.statuses.length : 0,
    });

    // Acknowledge receipt immediately to stay well within Meta's webhook timeout.
    res.status(200).json({ status: 'EVENT_RECEIVED' });

    const task = Promise.resolve()
      .then(() => conversationHandler.handleWebhookPayload(payload))
      .catch((error) => {
        logger?.error('Background webhook processing failed', { err: error });
      })
      .finally(() => {
        pendingTasks.delete(task);
      });

    pendingTasks.add(task);
  }

  return {
    verifyWebhook,
    receiveWebhook,
  };
}
