import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppClient } from '../src/whatsapp/client.js';
import { loadConfig } from '../src/config/index.js';
import { WhatsAppApiError } from '../src/utils/errors.js';

function makeTestConfig() {
  return loadConfig(
    {
      whatsapp: {
        apiVersion: 'v21.0',
        phoneNumberId: '1234567890',
        accessToken: 'test-token',
        verifyToken: 'verify-me',
        appSecret: 'app-secret',
        maxRetries: 2,
        retryBaseMs: 5,
      },
      flow: {
        name: 'SurakshaPatra',
        id: '',
        cta: 'Create Contract',
        mode: 'published',
        initialScreen: 'WORK_TYPE_SELECTION',
      },
    },
    {},
  );
}

describe('WhatsAppClient', () => {
  it('sends flow message with SurakshaPatra parameters', async () => {
    const calls = [];
    const mockHttp = {
      post: async (url, body, options) => {
        calls.push({ url, body, options });
        return { data: { messages: [{ id: 'wamid.out.1' }] } };
      },
    };

    const client = new WhatsAppClient({ config: makeTestConfig(), httpClient: mockHttp });
    await client.sendFlowMessage({
      to: '919876543210',
      flowToken: 'tok_abc',
      bodyText: 'Tap to create contract',
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/messages');
    assert.equal(calls[0].options.headers.Authorization, 'Bearer test-token');
    assert.equal(calls[0].body.interactive.type, 'flow');
    assert.deepEqual(calls[0].body.interactive.header, { type: 'text', text: 'Suraksha Patra Contract Generator' });
    assert.deepEqual(calls[0].body.interactive.body, { text: 'Tap to create contract' });
    assert.deepEqual(calls[0].body.interactive.footer, { text: 'Powered by Suraksha Patra' });
    assert.equal(calls[0].body.interactive.action.parameters.flow_name, 'SurakshaPatra');
    assert.equal(calls[0].body.interactive.action.parameters.flow_token, 'tok_abc');
    assert.equal(calls[0].body.interactive.action.parameters.flow_action, 'navigate');
  });

  it('retries transient 500 errors and succeeds', async () => {
    let attempts = 0;
    const mockHttp = {
      post: async () => {
        attempts += 1;
        if (attempts < 2) {
          const err = new Error('Server error');
          err.response = { status: 500, data: { error: { message: 'Temporary failure' } } };
          throw err;
        }
        return { data: { messages: [{ id: 'wamid.retry.ok' }] } };
      },
    };

    const client = new WhatsAppClient({ config: makeTestConfig(), httpClient: mockHttp });
    const res = await client.sendTextMessage({ to: '919876543210', body: 'Hello' });

    assert.equal(attempts, 2);
    assert.equal(res.messages[0].id, 'wamid.retry.ok');
  });

  it('does not retry non-retryable 400 API errors', async () => {
    let attempts = 0;
    const mockHttp = {
      post: async () => {
        attempts += 1;
        const err = new Error('Bad request');
        err.response = { status: 400, data: { error: { message: 'Invalid phone number', code: 100 } } };
        throw err;
      },
    };

    const client = new WhatsAppClient({ config: makeTestConfig(), httpClient: mockHttp });

    await assert.rejects(
      () => client.sendTextMessage({ to: 'bad', body: 'Hello' }),
      (err) => err instanceof WhatsAppApiError && err.apiCode === 100,
    );
    assert.equal(attempts, 1);
  });

  it('does not retry Meta #131030 recipient allowlist error (HTTP 400)', async () => {
    let attempts = 0;
    const mockHttp = {
      post: async () => {
        attempts += 1;
        const err = new Error('Request failed with status code 400');
        err.response = {
          status: 400,
          data: {
            error: {
              message: '(#131030) Recipient phone number not in allowed list',
              code: 131030,
            },
          },
        };
        throw err;
      },
    };

    const client = new WhatsAppClient({ config: makeTestConfig(), httpClient: mockHttp });

    await assert.rejects(
      () => client.sendTextMessage({ to: '16315551181', body: 'Hello' }),
      (err) => err instanceof WhatsAppApiError && err.apiCode === 131030 && err.retryable === false,
    );
    assert.equal(attempts, 1);
  });
});
