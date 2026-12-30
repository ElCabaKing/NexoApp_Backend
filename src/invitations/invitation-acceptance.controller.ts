import { Body, Controller, HttpCode, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { LimitPerIp, Public } from '../auth/auth.decorators.js';
import { SessionCookie } from '../auth/session-cookie.js';
import { SiteService } from '../site/site.service.js';
import { AcceptInvitationDto, InvitationTokenDto } from './invitations.dto.js';
import { InvitationsService } from './invitations.service.js';

/** The two routes an invited, still anonymous, person uses. */
@Public()
@Controller('auth')
export class InvitationAcceptanceController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly cookie: SessionCookie,
    private readonly site: SiteService,
  ) {}

  // POST so the token travels in the body, not in a logged URL.
  @LimitPerIp(10)
  @Post('invitation-info')
  @HttpCode(200)
  async info(@Body() body: InvitationTokenDto) {
    await this.site.assertOpenFor();
    return this.invitations.info(body.token);
  }

  @LimitPerIp(10)
  @Post('accept-invitation')
  @HttpCode(200)
  async accept(@Body() body: AcceptInvitationDto, @Res({ passthrough: true }) res: Response) {
    await this.site.assertOpenFor();
    return this.cookie.send(res, await this.invitations.accept(body));
  }
}
