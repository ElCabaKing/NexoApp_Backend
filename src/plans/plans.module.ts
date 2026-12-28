import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import { MembersOnly } from '../auth/members-only.guard.js';
import { UuidParam } from '../common/uuid-param.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import type { UserView } from '../users/user.view.js';
import { AttendanceDto, CreateEventDto, CreatePollDto, VoteDto } from './plans.dto.js';
import { PlansService } from './plans.service.js';

@UseGuards(MembersOnly)
@Controller()
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get('plans')
  view(@CurrentUser() user: UserView) {
    return this.plans.view(user.id);
  }

  @Post('events')
  createEvent(@CurrentUser() user: UserView, @Body() body: CreateEventDto) {
    return this.plans.createEvent(user.id, body);
  }

  @Put('events/:id/attendance')
  answer(
    @CurrentUser() user: UserView,
    @UuidParam('id') id: string,
    @Body() { going }: AttendanceDto,
  ) {
    return this.plans.answer(user.id, id, going);
  }

  @Delete('events/:id')
  cancelEvent(@CurrentUser() user: UserView, @UuidParam('id') id: string) {
    return this.plans.cancelEvent(user.id, id);
  }

  @Post('polls')
  createPoll(@CurrentUser() user: UserView, @Body() body: CreatePollDto) {
    return this.plans.createPoll(user.id, body);
  }

  @Put('polls/:id/vote')
  vote(@CurrentUser() user: UserView, @UuidParam('id') id: string, @Body() { optionId }: VoteDto) {
    return this.plans.vote(user.id, id, optionId);
  }

  @Post('polls/:id/close')
  @HttpCode(200)
  closePoll(@CurrentUser() user: UserView, @UuidParam('id') id: string) {
    return this.plans.closePoll(user.id, id);
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [PlansController],
  providers: [PlansService],
})
export class PlansModule {}
