import { Body, Controller, Get, HttpCode, Module, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import { MembersOnly } from '../auth/members-only.guard.js';
import { UuidParam } from '../common/uuid-param.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import type { UserView } from '../users/user.view.js';
import { BoonDto, FinishDto, StartDto } from './tower.dto.js';
import { TowerService } from './tower.service.js';

@UseGuards(MembersOnly)
@Controller('tower')
export class TowerController {
  constructor(private readonly tower: TowerService) {}

  @Get()
  state(@CurrentUser() user: UserView) {
    return this.tower.state(user.id);
  }

  @Post('runs')
  @HttpCode(200)
  start(@CurrentUser() user: UserView, @Body() { team }: StartDto) {
    return this.tower.start(user.id, team);
  }

  @Post('runs/:id/finish')
  @HttpCode(200)
  finish(@CurrentUser() user: UserView, @UuidParam('id') id: string, @Body() played: FinishDto) {
    return this.tower.finish(user.id, id, played);
  }

  @Post('boons')
  @HttpCode(200)
  chooseBoon(@CurrentUser() user: UserView, @Body() choice: BoonDto) {
    return this.tower.chooseBoon(user.id, choice);
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [TowerController],
  providers: [TowerService],
})
export class TowerModule {}
