import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EmailModule } from '../email/email.module.js';
import { AdminInvitationsController } from './admin-invitations.controller.js';
import { InvitationAcceptanceController } from './invitation-acceptance.controller.js';
import { InvitationsService } from './invitations.service.js';

@Module({
  imports: [AuthModule, EmailModule],
  controllers: [AdminInvitationsController, InvitationAcceptanceController],
  providers: [InvitationsService],
})
export class InvitationsModule {}
