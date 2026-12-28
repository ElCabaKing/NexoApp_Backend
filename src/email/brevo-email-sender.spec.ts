import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrevoEmailSender } from './brevo-email-sender.js';

const message = { to: 'to@example.com', subject: 'S', html: '<p>H</p>', text: 'T' };

describe('BrevoEmailSender (against a local stub)', () => {
  let server: Server;
  let baseUrl: string;
  let status: number | 'hang';
  let requests: { url?: string; apiKey?: unknown; body: unknown }[];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        requests.push({ url: req.url, apiKey: req.headers['api-key'], body: JSON.parse(body) });
        if (status === 'hang') return;
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(status < 300 ? { messageId: '1' } : { message: 'no' }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });
  beforeEach(() => {
    status = 201;
    requests = [];
  });

  const sender = (timeoutInSeconds = 5) =>
    new BrevoEmailSender({
      apiKey: 'stub-key',
      from: { email: 'from@example.com', name: 'Nexo' },
      baseUrl,
      timeoutInSeconds,
    });

  it('sends the message with the key and sender', async () => {
    await sender().send(message);
    expect(requests).toEqual([
      {
        url: '/smtp/email',
        apiKey: 'stub-key',
        body: {
          sender: { email: 'from@example.com', name: 'Nexo' },
          to: [{ email: 'to@example.com' }],
          subject: 'S',
          htmlContent: '<p>H</p>',
          textContent: 'T',
        },
      },
    ]);
  });

  it('fails on a provider error without retrying', async () => {
    status = 500;
    await expect(sender().send(message)).rejects.toThrow();
    expect(requests).toHaveLength(1);
  });

  it('gives up after the timeout', async () => {
    status = 'hang';
    await expect(sender(0.2).send(message)).rejects.toThrow();
  }, 3000);
});
