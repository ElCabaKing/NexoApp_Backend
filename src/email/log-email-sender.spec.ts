import { Logger } from '@nestjs/common';
import { LogEmailSender } from './log-email-sender.js';

describe('LogEmailSender', () => {
  it('prints the plain text body, which carries the invite link, for local development', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    await new LogEmailSender().send({
      to: 'a@example.com',
      subject: 'S',
      html: '<p/>',
      text: 'http://localhost/invite#token=abc',
    });
    expect(log.mock.calls.join()).toContain('invite#token=abc');
    log.mockRestore();
  });
});
