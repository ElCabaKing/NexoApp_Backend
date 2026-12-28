import { Body, Controller, HttpCode, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { LimitPerIp, Public } from '../auth/auth.decorators.js';
import { SessionCookie } from '../auth/session-cookie.js';
import { SessionsService } from '../auth/sessions.service.js';
import { AcceptInvitationDto, InvitationTokenDto } from './invitations.dto.js';
import { InvitationsService } from './invitations.service.js';

/** The two routes an invited, still anonymous, person uses. */
@Public()
@Controller('auth')
export class InvitationAcceptanceController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly sessions: SessionsService,
    private readonly cookie: SessionCookie,
  ) {}

  // POST so the token travels in the body, not in a logged URL.
  @LimitPerIp(10)
  @Post('invitation-info')
  @HttpCode(200)
  info(@Body() body: InvitationTokenDto) {
    return this.invitations.info(body.token);
  }

  @LimitPerIp(10)
  @Post('accept-invitation')
  @HttpCode(200)
  async accept(@Body() body: AcceptInvitationDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.invitations.accept(body);
    return this.cookie.send(res, await this.sessions.start(user));
  }
}
