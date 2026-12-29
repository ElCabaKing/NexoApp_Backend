import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Clock } from '../clock/clock.js';
import { Prisma } from '../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type BadgeKey, earnedBadges, unlockedBy } from './badges.js';
import {
  type AutoSellMode,
  type BagItem,
  type BoxBatch,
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
  badgeOf,
  LEVEL_COLUMN,
  type Player,
  playerRate,
  type Reward,
  slotsOf,
  type StateView,
  toStateView,
  versionOf,
} from './tycoon.view.js';

type Refusal =
  | 'STATE_CHANGED'
  | 'BOX_NOT_READY'
  | 'NOT_ENOUGH_COINS'
  | 'NO_FREE_SLOT'
  | 'MAX_LEVEL'
  | 'NO_ITEM'
  | 'NOT_DISCOVERED'
  | 'NOT_EARNED';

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
    private readonly notifications: NotificationsService,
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

  /** What each member shows, and who completed the collection, in order of arrival. */
  async badges() {
    const [players, hall] = await Promise.all([
      this.prisma.tycoonPlayer.findMany({
        where: { user: ACTIVE_MEMBER },
        select: { userId: true, badge: true, discoveries: true },
      }),
      this.prisma.tycoonPlayer.findMany({
        where: { completedAt: { not: null } },
        select: { completedAt: true, user: PERSON },
        orderBy: { completedAt: 'asc' },
      }),
    ]);
    return {
      badges: players.flatMap((player) => {
        const badge = badgeOf(player);
        return badge ? [{ userId: player.userId, ...badge }] : [];
      }),
      hall: hall.map(({ user, completedAt }) => ({ ...user, completedAt })),
    };
  }

  chooseBadge(userId: string, revision: number, badge: BadgeKey | 'NONE') {
    return this.act(userId, revision, ({ player }) => {
      const earned = earnedBadges(player.discoveries).some(({ key }) => key === badge);
      if (badge !== 'NONE' && !earned) throw refuse('NOT_EARNED', 'The badge is not earned yet');
      player.badge = badge;
      return {};
    });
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
      const [reward] = await this.openAll(turn, 1);
      return { reward };
    });
  }

  /** Needs the coins for all of them, but charges only those that fit in the lair. */
  openBatch(userId: string, revision: number, count: BoxBatch) {
    return this.act(userId, revision, async (turn) => {
      const { player } = turn;
      if (player.units.length >= slotsOf(player)) throw refuse('NO_FREE_SLOT', 'No free slot');
      pay(player, count * PAID_BOX_PRICE);
      const rewards = await this.openAll(turn, count);
      player.coins += BigInt((count - rewards.length) * PAID_BOX_PRICE);
      return { rewards };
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

  /** Only affects what comes out of boxes from now on. */
  setAutoSell(userId: string, revision: number, mode: AutoSellMode, versions: string[]) {
    return this.act(userId, revision, async ({ tx, player }) => {
      const discovered = new Set(player.discoveries.map(versionOf));
      if (!versions.every((version) => discovered.has(version))) {
        throw refuse('NOT_DISCOVERED', 'Only versions obtained before can be chosen');
      }
      player.autoSell = mode;
      for (const { character, variant, autoSell } of player.discoveries) {
        const chosen = versions.includes(versionOf({ character, variant }));
        if (chosen === autoSell) continue;
        await tx.tycoonDiscovery.update({
          where: { userId_character_variant: { userId, character, variant } },
          data: { autoSell: chosen },
        });
      }
      return {};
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

  useItem(userId: string, revision: number, item: BagItem, count: number) {
    return this.act(userId, revision, ({ player, now }) => {
      const column = item === 'DOUBLE' ? 'doubleItems' : 'hoursItems';
      if (player[column] < count) throw refuse('NO_ITEM', 'Not that many in the backpack');
      player[column] -= count;
      if (item === 'DOUBLE') {
        const from = Math.max(now.getTime(), player.doubleUntil?.getTime() ?? 0);
        player.doubleUntil = new Date(from + count * DOUBLE_MS);
        return {};
      }
      const earned = Math.round(playerRate(player) * HOURS_ITEM_SECONDS * count);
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

  /** Opens boxes until there is no slot left, and saves what came out. */
  private async openAll({ tx, player, now }: Turn, count: number): Promise<Reward[]> {
    const units = player.units.length;
    const discoveries = player.discoveries.length;
    const rewards: Reward[] = [];
    while (rewards.length < count && player.units.length < slotsOf(player)) {
      rewards.push(this.draw(player, now));
    }
    await tx.tycoonUnit.createMany({ data: player.units.slice(units) });
    await tx.tycoonDiscovery.createMany({ data: player.discoveries.slice(discoveries) });
    if (rewards.some((reward) => reward.kind === 'character' && reward.unlocked === 'LEGEND')) {
      player.completedAt = now;
      await this.notifications.notify(tx, {
        kind: 'COLLECTION',
        actorId: player.userId,
        subject: '',
      });
    }
    return rewards;
  }

  /** Changes only `player`. */
  private draw(player: Player, now: Date): Reward {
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
    const income = copyIncome(copy, player.incomeLevel);
    const known = player.discoveries.find((found) => versionOf(found) === versionOf(copy));
    // Never the first copy of a version: neither mode applies to an unknown one.
    if (
      known &&
      (player.autoSell === 'REPEATED' || (player.autoSell === 'CHOSEN' && known.autoSell))
    ) {
      const sold = saleValue(copy);
      player.coins += BigInt(sold);
      return {
        kind: 'character',
        key: drop.key,
        variant,
        isNew: false,
        income,
        unitId: null,
        sold,
        unlocked: null,
      };
    }
    const id = randomUUID();
    player.units.push({ id, userId, ...copy, createdAt: now });
    if (!known) player.discoveries.push({ userId, ...copy, autoSell: false });
    return {
      kind: 'character',
      key: drop.key,
      variant,
      isNew: !known,
      income,
      unitId: id,
      sold: null,
      unlocked: known ? null : unlockedBy(player.discoveries, drop.key),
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
