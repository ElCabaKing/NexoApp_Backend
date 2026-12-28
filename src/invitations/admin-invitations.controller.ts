import { Body, Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { AdminOnly, CurrentUser } from '../auth/auth.decorators.js';
import { UuidParam } from '../common/uuid-param.js';
import type { UserView } from '../users/user.view.js';
import { CreateInvitationDto } from './invitations.dto.js';
import { InvitationsService } from './invitations.service.js';

@AdminOnly()
@Controller('admin/invitations')
export class AdminInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get()
  list() {
    return this.invitations.list();
  }

  @Post()
  create(@Body() body: CreateInvitationDto, @CurrentUser() admin: UserView) {
    return this.invitations.create(body.email, admin);
  }

  @Post(':id/resend')
  @HttpCode(200)
  resend(@UuidParam('id') id: string, @CurrentUser() admin: UserView) {
    return this.invitations.resend(id, admin);
  }

  @Delete(':id')
  @HttpCode(204)
  revoke(@UuidParam('id') id: string) {
    return this.invitations.revoke(id);
  }
}
