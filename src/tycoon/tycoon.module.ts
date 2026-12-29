import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseEnumPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import { MembersOnly } from '../auth/members-only.guard.js';
import { UuidParam } from '../common/uuid-param.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import type { UserView } from '../users/user.view.js';
import { BAG_ITEMS, type BagItem, keysOf, type Upgrade, UPGRADES } from './catalog.js';
import { CryptoDice, Dice } from './dice.js';
import {
  ActionDto,
  AutoSellDto,
  BadgeDto,
  OpenBatchDto,
  OpenBoxDto,
  TapDto,
  UseItemDto,
} from './tycoon.dto.js';
import { TycoonService } from './tycoon.service.js';

const oneOf = <K extends string>(keys: readonly K[]) =>
  new ParseEnumPipe(Object.fromEntries(keys.map((key) => [key, key])));

/** Every action answers with the new state and what it produced. */
@UseGuards(MembersOnly)
@Controller('tycoon')
export class TycoonController {
  constructor(private readonly tycoon: TycoonService) {}

  @Get()
  state(@CurrentUser() user: UserView) {
    return this.tycoon.state(user.id);
  }

  @Get('leaderboard')
  leaderboard() {
    return this.tycoon.leaderboard();
  }

  @Get('badges')
  badges() {
    return this.tycoon.badges();
  }

  @Post('badge')
  @HttpCode(200)
  chooseBadge(@CurrentUser() user: UserView, @Body() { revision, badge }: BadgeDto) {
    return this.tycoon.chooseBadge(user.id, revision, badge);
  }

  @Post('collect')
  @HttpCode(200)
  collect(@CurrentUser() user: UserView, @Body() { revision }: ActionDto) {
    return this.tycoon.collect(user.id, revision);
  }

  @Post('taps')
  @HttpCode(200)
  tap(@CurrentUser() user: UserView, @Body() { revision, taps }: TapDto) {
    return this.tycoon.tap(user.id, revision, taps);
  }

  @Post('boxes')
  @HttpCode(200)
  openBox(@CurrentUser() user: UserView, @Body() { revision, payment }: OpenBoxDto) {
    return this.tycoon.openBox(user.id, revision, payment);
  }

  @Post('boxes/batch')
  @HttpCode(200)
  openBatch(@CurrentUser() user: UserView, @Body() { revision, count }: OpenBatchDto) {
    return this.tycoon.openBatch(user.id, revision, count);
  }

  @Post('units/:id/sell')
  @HttpCode(200)
  sell(
    @CurrentUser() user: UserView,
    @UuidParam('id') id: string,
    @Body() { revision }: ActionDto,
  ) {
    return this.tycoon.sell(user.id, revision, id);
  }

  @Post('auto-sell')
  @HttpCode(200)
  setAutoSell(@CurrentUser() user: UserView, @Body() { revision, mode, versions }: AutoSellDto) {
    return this.tycoon.setAutoSell(user.id, revision, mode, versions);
  }

  @Post('upgrades/:key')
  @HttpCode(200)
  upgrade(
    @CurrentUser() user: UserView,
    @Param('key', oneOf(keysOf(UPGRADES))) key: Upgrade,
    @Body() { revision }: ActionDto,
  ) {
    return this.tycoon.upgrade(user.id, revision, key);
  }

  @Post('items/:key/use')
  @HttpCode(200)
  useItem(
    @CurrentUser() user: UserView,
    @Param('key', oneOf(BAG_ITEMS)) key: BagItem,
    @Body() { revision, count }: UseItemDto,
  ) {
    return this.tycoon.useItem(user.id, revision, key, count);
  }
}

@Module({
  imports: [NotificationsModule],
  controllers: [TycoonController],
  providers: [TycoonService, { provide: Dice, useClass: CryptoDice }],
})
export class TycoonModule {}
