import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Clock } from '../clock/clock.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  type BagItem,
  DOUBLE_MS,
  HOURS_ITEM_SECONDS,
  PAID_BOX_PRICE,
  TAP_SKIP_MS,
  type Upgrade,
} from './catalog.js';
import { ACTIVE_MEMBER, PERSON } from '../users/person.js';
import { Dice } from './dice.js';
import {
  allowedTaps,
  type Copy,
  copyIncome,
  dropOdds,
  freeBoxWaitMs,
  pickWeighted,
  saleValue,
  tapIncome,
  tapsSpent,
  UNITS_PER_COIN,
  upgradePrice,
  variantOdds,
} from './rules.js';
import {
  accruedAt,
  asCopy,
  LEVEL_COLUMN,
  type Player,
  playerRate,
  type Reward,
  slotsOf,
  type StateView,
  toStateView,
} from './tycoon.view.js';

type Refusal =
  'STATE_CHANGED' | 'BOX_NOT_READY' | 'NOT_ENOUGH_COINS' | 'NO_FREE_SLOT' | 'MAX_LEVEL' | 'NO_ITEM';

const refuse = (code: Refusal, message: string) =>
  new ConflictException({ statusCode: 409, code, message });

const RELATIONS = {
  units: { orderBy: { createdAt: 'asc' } },
  discoveries: true,
} as const satisfies Prisma.TycoonPlayerInclude;

/** One action in progress. Changes to `player` are saved when it ends. */
interface Turn {
  tx: Prisma.TransactionClient;
  player: Player;
  now: Date;
}

@Injectable()
export class TycoonService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly dice: Dice,
  ) {}

  async state(userId: string): Promise<StateView> {
    await this.ensurePlayer(userId);
    const player = await this.prisma.tycoonPlayer.findUniqueOrThrow({
      where: { userId },
      include: RELATIONS,
    });
    return toStateView(player, this.clock.now());
  }

  /** Who earns the most, with their best character. Balances stay private. */
  async leaderboard() {
    const players = await this.prisma.tycoonPlayer.findMany({
      where: { user: ACTIVE_MEMBER },
      include: { ...RELATIONS, user: PERSON },
    });
    return players
      .map((player) => {
        const income = (copy: Copy) => copyIncome(copy, 0);
        const [best] = player.units.map(asCopy).sort((a, b) => income(b) - income(a));
        return {
          ...player.user,
          incomePerSecond: playerRate(player),
          discovered: player.discoveries.length,
          best: best ?? null,
        };
      })
      .sort(
        (a, b) =>
          b.incomePerSecond - a.incomePerSecond ||
          b.discovered - a.discovered ||
          a.displayName.localeCompare(b.displayName),
      );
  }

  collect(userId: string, revision: number) {
    return this.act(userId, revision, ({ player, now }) => {
      const collected = player.accrued / UNITS_PER_COIN;
      player.coins += collected;
      player.accrued %= UNITS_PER_COIN;
      player.collectedAt = now;
      return { collected: Number(collected) };
    });
  }

  /** Taps over the limit are left out, not refused: `taps` tells how many counted. */
  tap(userId: string, revision: number, requested: number) {
    return this.act(userId, revision, ({ player, now }) => {
      const time = now.getTime();
      const since = player.tapsSince?.getTime() ?? null;
      const taps = Math.min(requested, allowedTaps(since, time));
      player.tapsSince = new Date(tapsSpent(since, time, taps));
      if (now < player.freeBoxAt) {
        player.freeBoxAt = new Date(
          Math.max(time, player.freeBoxAt.getTime() - taps * TAP_SKIP_MS),
        );
      }
      const doubled = player.doubleUntil !== null && now < player.doubleUntil;
      const income = tapIncome(playerRate(player), taps, doubled);
      player.coins += income / UNITS_PER_COIN;
      // Less than a coin, kept for the next time income is collected.
      player.accrued += income % UNITS_PER_COIN;
      return { taps, earned: Number(income / UNITS_PER_COIN) };
    });
  }

  openBox(userId: string, revision: number, payment: 'free' | 'coins') {
    return this.act(userId, revision, async (turn) => {
      const { player, now } = turn;
      if (player.units.length >= slotsOf(player)) throw refuse('NO_FREE_SLOT', 'No free slot');
      if (payment === 'free') {
        if (now < player.freeBoxAt) throw refuse('BOX_NOT_READY', 'The free box is not ready');
        player.freeBoxAt = new Date(now.getTime() + freeBoxWaitMs(player.freeBoxLevel));
      } else {
        pay(player, PAID_BOX_PRICE);
      }
      return { reward: await this.draw(turn) };
    });
  }

  sell(userId: string, revision: number, unitId: string) {
    return this.act(userId, revision, async ({ tx, player }) => {
      const unit = player.units.find(({ id }) => id === unitId);
      if (!unit) throw new NotFoundException('Character not found');
      await tx.tycoonUnit.delete({ where: { id: unit.id } });
      const earned = saleValue(asCopy(unit));
      player.coins += BigInt(earned);
      return { earned };
    });
  }

  upgrade(userId: string, revision: number, upgrade: Upgrade) {
    return this.act(userId, revision, ({ player }) => {
      const column = LEVEL_COLUMN[upgrade];
      const price = upgradePrice(upgrade, player[column]);
      if (price === null) throw refuse('MAX_LEVEL', 'The upgrade is at its maximum');
      pay(player, price);
      player[column]++;
      return {};
    });
  }

  useItem(userId: string, revision: number, item: BagItem) {
    return this.act(userId, revision, ({ player, now }) => {
      const column = item === 'DOUBLE' ? 'doubleItems' : 'hoursItems';
      if (player[column] < 1) throw refuse('NO_ITEM', 'The item is not in the backpack');
      player[column]--;
      if (item === 'DOUBLE') {
        const from = Math.max(now.getTime(), player.doubleUntil?.getTime() ?? 0);
        player.doubleUntil = new Date(from + DOUBLE_MS);
        return {};
      }
      const earned = Math.round(playerRate(player) * HOURS_ITEM_SECONDS);
      player.coins += BigInt(earned);
      return { earned };
    });
  }

  /**
   * Runs one action alone on the player's locked row. `revision` is the state
   * the person was looking at: a repeated tap or a second device sends an old
   * one and is refused, so nothing is bought, opened or sold twice.
   */
  private async act<T extends object>(
    userId: string,
    revision: number,
    action: (turn: Turn) => T | Promise<T>,
  ): Promise<T & { state: StateView }> {
    await this.ensurePlayer(userId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "TycoonPlayer" WHERE "userId" = ${userId}::uuid FOR UPDATE`;
      const player = await tx.tycoonPlayer.findUniqueOrThrow({
        where: { userId },
        include: RELATIONS,
      });
      if (player.revision !== revision) {
        throw refuse('STATE_CHANGED', 'The game changed meanwhile. Load it again.');
      }
      const now = this.clock.now();
      // Settled first, so that a change only affects income from now on.
      player.accrued = accruedAt(player, now);
      player.settledAt = now;
      const result = await action({ tx, player, now });
      player.revision++;
      // The relations were already saved by the action itself.
      const data = { ...player, units: undefined, discoveries: undefined };
      const saved = await tx.tycoonPlayer.update({ where: { userId }, data, include: RELATIONS });
      return { ...result, state: toStateView(saved, now) };
    });
  }

  private async draw({ tx, player, now }: Turn): Promise<Reward> {
    const drop = pickWeighted(dropOdds(player.luckLevel, player.guaranteed), this.dice.roll());
    player.guaranteed = false;
    if (drop.kind === 'item') {
      if (drop.key === 'DOUBLE') player.doubleItems++;
      else if (drop.key === 'HOURS') player.hoursItems++;
      else player.guaranteed = true;
      return { kind: 'item', key: drop.key };
    }
    const variant = pickWeighted(variantOdds(player.luckLevel), this.dice.roll()).key;
    const copy = { character: drop.key, variant };
    const { userId } = player;
    const unit = await tx.tycoonUnit.create({ data: { userId, ...copy, createdAt: now } });
    const { count } = await tx.tycoonDiscovery.createMany({
      data: { userId, ...copy },
      skipDuplicates: true,
    });
    return {
      kind: 'character',
      key: drop.key,
      variant,
      isNew: count === 1,
      income: copyIncome(copy, player.incomeLevel),
      unitId: unit.id,
    };
  }

  /** Creates the player on the first visit, with a free box ready. */
  private async ensurePlayer(userId: string): Promise<void> {
    const now = this.clock.now();
    await this.prisma.tycoonPlayer.createMany({
      data: { userId, settledAt: now, collectedAt: now, freeBoxAt: now },
      skipDuplicates: true,
    });
  }
}

function pay(player: Player, price: number): void {
  if (player.coins < BigInt(price)) throw refuse('NOT_ENOUGH_COINS', 'Not enough coins');
  player.coins -= BigInt(price);
}
