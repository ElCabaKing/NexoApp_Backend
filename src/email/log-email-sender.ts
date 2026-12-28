import { Logger } from '@nestjs/common';
import { type EmailMessage, EmailSender } from './email-sender.js';

/**
 * Local development only: prints the message, including the invite link.
 * Configuration validation refuses this provider in production.
 */
export class LogEmailSender extends EmailSender {
  private readonly logger = new Logger(LogEmailSender.name);

  send({ to, subject, text }: EmailMessage): Promise<void> {
    this.logger.log(`Email to ${to}: ${subject}\n${text}`);
    return Promise.resolve();
  }
}
