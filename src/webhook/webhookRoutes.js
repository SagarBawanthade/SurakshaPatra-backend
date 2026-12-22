import express from 'express';

export function createWebhookRouter({ controller, signatureMiddleware }) {
  const router = express.Router();

  router.get('/webhook', controller.verifyWebhook);
  router.post('/webhook', signatureMiddleware, controller.receiveWebhook);

  return router;
}
