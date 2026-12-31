import { randomInt } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { weekStart } from '../clock/calendar.js';
import { Clock } from '../clock/clock.js';
import { createOnce } from '../common/repeatable.js';
import type { Prisma, TowerBoon } from '../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Character } from '../tycoon/catalog.js';
import { FOUND, rosterOf } from '../tycoon/roster.js';
import { ACTIVE_MEMBER, PERSON } from '../users/person.js';
import { type BoonKey, RULES } from './engine/content.js';
import {
  boonOffer,
  IllegalAction,
  replay,
  scoreOf,
  seasonOf,
  seasonWeek,
  type Setup,
} from './engine/run.js';
import { seasonServed, weekOf, weeksThatMatter } from './season.js';
import type { BoonDto, FinishDto } from './tower.dto.js';

type Refusal = 'NOT_DISCOVERED' | 'OUTDATED_RULES' | 'NOT_OFFERED';
const refuse = (code: Refusal, message: string) =>
  new ConflictException({ statusCode: 409, code, message });

/** The upgrades used in the season that the one of `week` serves. */
const servingWith = (week: number, boons: TowerBoon[]): BoonKey[] =>
  boons
    .filter((boon) => seasonServed(boon.week) === seasonServed(week))
    .map(({ boon }) => boon as BoonKey);

/** Of the oldest boss beaten without having chosen yet. */
function pendingOffer(wins: { week: number }[], boons: TowerBoon[]) {
  const week = wins
    .map((win) => win.week)
    .sort((a, b) => a - b)
    .find((won) => !boons.some((boon) => boon.week === won));
  return week === undefined
    ? null
    : { week, boss: seasonWeek(week), boons: boonOffer(week, servingWith(week, boons)) };
}

function played(setup: Setup, decisions: string[]) {
  try {
    return replay(setup, decisions);
  } catch (error) {
    if (error instanceof IllegalAction) throw new BadRequestException('Impossible run');
    throw error;
  }
}

@Injectable()
export class TowerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  async state(userId: string) {
    const now = this.clock.now();
    const week = weekOf(now);
    const [discoveries, active, ranking, { wins, boons }] = await Promise.all([
      this.prisma.tycoonDiscovery.findMany({ where: { userId }, select: FOUND }),
      this.prisma.towerRun.findFirst({
        where: { userId, finishedAt: null, rules: RULES },
        orderBy: { startedAt: 'desc' },
      }),
      this.prisma.towerRun.findMany({
        where: { week, finishedAt: { not: null }, user: ACTIVE_MEMBER },
        select: { score: true, floor: true, won: true, user: PERSON },
        orderBy: [{ score: 'desc' }, { finishedAt: 'asc' }],
        distinct: ['userId'],
      }),
      this.progress(userId, week),
    ]);
    return {
      rules: RULES,
      week,
      endsAt: weekStart(now, -1),
      roster: [...rosterOf(userId, discoveries).values()],
      run: active && { id: active.id, setup: active.setup as unknown as Setup },
      /** Bosses beaten this season, from 0 to 3. */
      beaten: wins
        .filter((win) => seasonOf(win.week) === seasonOf(week))
        .map((win) => seasonWeek(win.week))
        .sort(),
      boons: boons
        .filter((boon) => seasonServed(boon.week) === seasonOf(week))
        .map(({ boon }) => boon),
      offer: pendingOffer(wins, boons),
      ranking: ranking.map(({ user, ...result }) => ({ ...user, ...result })),
    };
  }

  /** Whoever starts again gives up the run in progress. */
  async start(userId: string, team: Character[]) {
    const now = this.clock.now();
    const week = weekOf(now);
    const [discoveries, { boons }] = await Promise.all([
      this.prisma.tycoonDiscovery.findMany({ where: { userId }, select: FOUND }),
      this.progress(userId, week),
    ]);
    const roster = rosterOf(userId, discoveries);
    const setup: Setup = {
      week,
      seed: randomInt(2 ** 31),
      team: team.map((character) => {
        const hero = roster.get(character);
        if (!hero) throw refuse('NOT_DISCOVERED', 'Only characters obtained before can climb');
        return hero;
      }),
      boons: boons
        .filter((boon) => seasonServed(boon.week) === seasonOf(week))
        .map(({ boon }) => boon as BoonKey),
    };
    const [, run] = await this.prisma.$transaction([
      this.prisma.towerRun.deleteMany({ where: { userId, finishedAt: null } }),
      this.prisma.towerRun.create({
        data: {
          userId,
          week,
          rules: RULES,
          setup: setup as unknown as Prisma.InputJsonValue,
          startedAt: now,
        },
      }),
    ]);
    return { id: run.id, setup };
  }

  /** Plays the decisions again: nothing the client says about the result is trusted. */
  async finish(userId: string, id: string, { rules, decisions }: FinishDto) {
    const run = await this.prisma.towerRun.findFirst({ where: { id, userId } });
    if (!run) throw new NotFoundException('Run not found');
    let { won, floor, score } = run;
    // Otherwise the answer to this same request was lost.
    if (!run.finishedAt) {
      if (rules !== RULES || run.rules !== RULES) {
        throw refuse('OUTDATED_RULES', 'The rules changed during the run');
      }
      const result = played(run.setup as unknown as Setup, decisions);
      won = result.phase === 'WON';
      floor = result.floor;
      score = scoreOf(result);
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.towerRun.updateMany({
          where: { id, finishedAt: null },
          data: { won, floor, score, finishedAt: this.clock.now() },
        });
        if (count === 0 || !won) return;
        const before = await tx.towerRun.count({
          where: { userId, week: run.week, won: true, NOT: { id } },
        });
        if (before > 0) return;
        await this.notifications.notify(tx, {
          kind: 'TOWER',
          actorId: userId,
          subject: String(seasonWeek(run.week) + 1),
        });
      });
    }
    return { result: { won, floor, score }, state: await this.state(userId) };
  }

  async chooseBoon(userId: string, { week, boon }: BoonDto) {
    const { wins, boons } = await this.progress(userId, weekOf(this.clock.now()));
    const chosen = boons.find((one) => one.week === week);
    // The same choice again only means that its answer was lost.
    if (chosen?.boon !== boon) {
      const offer = pendingOffer(wins, boons);
      if (offer?.week !== week || !offer.boons.includes(boon)) {
        throw refuse('NOT_OFFERED', 'This upgrade is not offered');
      }
      await createOnce(() => this.prisma.towerBoon.create({ data: { userId, week, boon } }));
    }
    return this.state(userId);
  }

  /** What a person did in the weeks that matter for the current season. */
  private async progress(userId: string, current: number) {
    const week = weeksThatMatter(current);
    const [wins, boons] = await Promise.all([
      this.prisma.towerRun.findMany({
        where: { userId, week, won: true },
        select: { week: true },
        distinct: ['week'],
      }),
      this.prisma.towerBoon.findMany({ where: { userId, week }, orderBy: { week: 'asc' } }),
    ]);
    return { wins, boons };
  }
}
