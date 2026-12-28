import { BrevoClient } from '@getbrevo/brevo';
import { type EmailMessage, EmailSender } from './email-sender.js';

export interface BrevoOptions {
  apiKey: string;
  from: { email: string; name: string };
  /** Only overridden by tests, to point at a local stub. */
  baseUrl?: string;
  timeoutInSeconds?: number;
}

export class BrevoEmailSender extends EmailSender {
  private readonly client: BrevoClient;

  constructor(private readonly options: BrevoOptions) {
    super();
    this.client = new BrevoClient({
      apiKey: options.apiKey,
      baseUrl: options.baseUrl,
      timeoutInSeconds: options.timeoutInSeconds ?? 10,
      // A retry after a timeout could deliver twice; the admin can resend.
      maxRetries: 0,
    });
  }

  async send({ to, subject, html, text }: EmailMessage): Promise<void> {
    await this.client.transactionalEmails.sendTransacEmail({
      sender: this.options.from,
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text,
    });
  }
}
