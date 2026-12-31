import { Body, Controller, Get, HttpCode, Module, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import { MembersOnly } from '../auth/members-only.guard.js';
import { UuidParam } from '../common/uuid-param.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import type { UserView } from '../users/user.view.js';
import { AttackDto, TeamDto } from './assault.dto.js';
import { AssaultService } from './assault.service.js';

@UseGuards(MembersOnly)
@Controller('assault')
export class AssaultController {
  constructor(private readonly assault: AssaultService) {}

  @Get()
  state(@CurrentUser() user: UserView) {
    return this.assault.state(user.id);
  }

  @Put('defense')
  setDefense(@CurrentUser() user: UserView, @Body() { team }: TeamDto) {
    return this.assault.setDefense(user.id, team);
  }

  @Post('battles')
  @HttpCode(200)
  attack(@CurrentUser() user: UserView, @Body() attack: AttackDto) {
    return this.assault.attack(user.id, attack);
  }

  @Get('battles/:id')
  battle(@CurrentUser() user: UserView, @UuidParam('id') id: string) {
    return this.assault.battle(user.id, id);
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [AssaultController],
  providers: [AssaultService],
})
export class AssaultModule {}
