import { Body, Controller, Get, HttpCode, Module, Post, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsDate } from 'class-validator';
import { CurrentUser } from '../auth/auth.decorators.js';
import { MembersOnly } from '../auth/members-only.guard.js';
import type { UserView } from '../users/user.view.js';
import { NotificationsService } from './notifications.service.js';

export class ReadDto {
  /** When the newest notification shown was created. */
  @Type(() => Date)
  @IsDate()
  upTo: Date;
}

@UseGuards(MembersOnly)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: UserView) {
    return this.notifications.list(user.id);
  }

  @Post('read')
  @HttpCode(200)
  read(@CurrentUser() user: UserView, @Body() { upTo }: ReadDto) {
    return this.notifications.markRead(user.id, upTo);
  }
}

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
