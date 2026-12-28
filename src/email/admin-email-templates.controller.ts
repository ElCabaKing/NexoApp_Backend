import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { AdminOnly, CurrentUser } from '../auth/auth.decorators.js';
import { Clock } from '../clock/clock.js';
import { AppConfig } from '../config/env.js';
import { INVITATION_TTL_MS } from '../invitations/invitation-ttl.js';
import type { UserView } from '../users/user.view.js';
import { TemplateDraftDto, TemplateDto } from './email-templates.dto.js';
import { EmailTemplatesService } from './email-templates.service.js';
import { formatExpiry } from './template-definitions.js';

@AdminOnly()
@Controller('admin/email-templates')
export class AdminEmailTemplatesController {
  constructor(
    private readonly templates: EmailTemplatesService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  @Get()
  list() {
    return this.templates.list();
  }

  @Get(':key')
  get(@Param('key') key: string) {
    return this.templates.get(key);
  }

  @Put(':key')
  save(@Param('key') key: string, @Body() body: TemplateDto, @CurrentUser() admin: UserView) {
    return this.templates.save(key, body, admin.id);
  }

  @Post(':key/preview')
  @HttpCode(200)
  preview(
    @Param('key') key: string,
    @Body() draft: TemplateDraftDto,
    @CurrentUser() admin: UserView,
  ) {
    return this.templates.preview(key, draft, this.sampleValues(admin));
  }

  @Post(':key/test')
  @HttpCode(200)
  async test(@Param('key') key: string, @CurrentUser() admin: UserView) {
    const values = this.sampleValues(admin);
    const { delivery } = await this.templates.deliver(key, admin.email, values);
    return { to: admin.email, delivery };
  }

  private sampleValues(admin: UserView) {
    return {
      inviteUrl: `${this.config.frontendUrl}/invite#token=sample-token`,
      appUrl: this.config.frontendUrl,
      appName: this.config.appName,
      inviterName: admin.displayName,
      expiresAt: formatExpiry(new Date(this.clock.now().getTime() + INVITATION_TTL_MS)),
    };
  }
}
