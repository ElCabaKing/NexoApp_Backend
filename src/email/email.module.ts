import { Module } from '@nestjs/common';
import { AppConfig } from '../config/env.js';
import { AdminEmailTemplatesController } from './admin-email-templates.controller.js';
import { BrevoEmailSender } from './brevo-email-sender.js';
import { EmailSender } from './email-sender.js';
import { EmailTemplatesService } from './email-templates.service.js';
import { LogEmailSender } from './log-email-sender.js';

@Module({
  controllers: [AdminEmailTemplatesController],
  providers: [
    {
      provide: EmailSender,
      inject: [AppConfig],
      useFactory: ({ email }: AppConfig): EmailSender =>
        email.provider === 'brevo' ? new BrevoEmailSender(email) : new LogEmailSender(),
    },
    EmailTemplatesService,
  ],
  exports: [EmailTemplatesService],
})
export class EmailModule {}
