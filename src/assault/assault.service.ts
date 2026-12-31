import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Clock } from '../clock/clock.js';
import type { AssaultBattle, Prisma } from '../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Character, CHARACTERS, keysOf, type Variant, VARIANTS } from '../tycoon/catalog.js';
import { ACTIVE_MEMBER } from '../users/person.js';
import type { AttackDto } from './assault.dto.js';
import { dayStart, nextDay, weekStart } from './calendar.js';
import { fight, type Fighter, statsOf, type Turn } from './fight.js';
import { leadersOf, scoresOf } from './ranking.js';

export const ATTACKS_PER_DAY = 3;
const LISTED_BATTLES = 15;

type Refusal = 'NO_DEFENSE' | 'NO_ATTACKS_LEFT' | 'ALREADY_BEATEN' | 'NOT_DISCOVERED';
const refuse = (code: Refusal, message: string) =>
  new ConflictException({ statusCode: 409, code, message });

type Found = { userId: string; character: string; variant: string };
const FOUND = { userId: true, character: true, variant: true } as const;

/** Every character somebody ever obtained, in their best version. */
function rosterOf(userId: string, discoveries: Found[]): Map<Character, Fighter> {
  const mine = new Set(
    discoveries
      .filter((found) => found.userId === userId)
      .map(({ character, variant }) => `${character}:${variant}`),
  );
  const best = (character: Character): Variant | undefined =>
    keysOf(VARIANTS).findLast((variant) => mine.has(`${character}:${variant}`));
  return new Map(
    keysOf(CHARACTERS).flatMap((character) => {
      const variant = best(character);
      return variant ? [[character, { character, variant }] as const] : [];
    }),
  );
}

function teamFrom(roster: Map<Character, Fighter>, characters: string[]): Fighter[] {
  return characters.map((character) => {
    const fighter = roster.get(character as Character);
    if (!fighter) throw refuse('NOT_DISCOVERED', 'Only characters obtained before can fight');
    return fighter;
  });
}

const withStats = (fighter: Fighter) => ({ ...fighter, ...statsOf(fighter) });

interface Replay {
  attackers: ReturnType<typeof withStats>[];
  defenders: ReturnType<typeof withStats>[];
  turns: Turn[];
}

/** Only for the two who fought: it shows the order of the defence. */
const battleView = ({ id, attackerId, defenderId, won, createdAt, replay }: AssaultBattle) => ({
  id,
  attackerId,
  defenderId,
  won,
  createdAt,
  ...(replay as unknown as Replay),
});

@Injectable()
export class AssaultService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  async state(userId: string) {
    const now = this.clock.now();
    const [people, defenses, discoveries, battles] = await Promise.all([
      this.prisma.user.findMany({
        where: { role: 'MEMBER' },
        select: { id: true, displayName: true, active: true },
      }),
      this.prisma.assaultDefense.findMany({ where: { user: ACTIVE_MEMBER } }),
      this.prisma.tycoonDiscovery.findMany({ select: FOUND }),
      this.prisma.assaultBattle.findMany({
        where: { createdAt: { gte: weekStart(now, 1) } },
        omit: { replay: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    ]);
    const names = new Map(people.map(({ id, displayName }) => [id, displayName]));
    const active = new Set(people.filter((person) => person.active).map(({ id }) => id));
    const person = (id: string) => ({ id, displayName: names.get(id) ?? '' });

    const thisWeek = battles.filter(({ createdAt }) => createdAt >= weekStart(now));
    const lastWeek = battles.filter(({ createdAt }) => createdAt < weekStart(now));
    const today = thisWeek.filter(
      ({ attackerId, createdAt }) => attackerId === userId && createdAt >= dayStart(now),
    );
    const beaten = new Set(today.filter(({ won }) => won).map(({ defenderId }) => defenderId));

    return {
      attacksLeft: Math.max(0, ATTACKS_PER_DAY - today.length),
      attacksPerDay: ATTACKS_PER_DAY,
      renewsAt: nextDay(now),
      roster: [...rosterOf(userId, discoveries).values()].map(withStats),
      defense: defenses.find((defense) => defense.userId === userId)?.team ?? null,
      rivals: defenses
        .filter((defense) => defense.userId !== userId)
        .map((defense) => ({
          ...person(defense.userId),
          beaten: beaten.has(defense.userId),
          // In the order of the catalog: the real one is for the attacker to find out.
          defenders: [...rosterOf(defense.userId, discoveries).values()].filter(({ character }) =>
            defense.team.includes(character),
          ),
        }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
      ranking: scoresOf(thisWeek)
        .filter(({ id }) => active.has(id))
        .map((score) => ({ ...score, ...person(score.id) })),
      champions: leadersOf(scoresOf(lastWeek).filter(({ id }) => active.has(id))).map(({ id }) =>
        person(id),
      ),
      battles: battles
        .filter(({ attackerId, defenderId }) => [attackerId, defenderId].includes(userId))
        .slice(0, LISTED_BATTLES)
        .map(({ id, attackerId, defenderId, won, createdAt }) => ({
          id,
          attacker: person(attackerId),
          defender: person(defenderId),
          won,
          createdAt,
        })),
    };
  }

  async setDefense(userId: string, team: Character[]) {
    const discoveries = await this.prisma.tycoonDiscovery.findMany({
      where: { userId },
      select: FOUND,
    });
    teamFrom(rosterOf(userId, discoveries), team);
    await this.prisma.assaultDefense.upsert({
      where: { userId },
      create: { userId, team },
      update: { team },
    });
    return this.state(userId);
  }

  async attack(userId: string, { id, rivalId, team }: AttackDto) {
    const battle = await this.prisma.$transaction(async (tx) => {
      // One attack at a time for each person, or two at once could pass the limit.
      const own = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM "AssaultDefense" WHERE "userId" = ${userId}::uuid FOR UPDATE`;
      if (own.length === 0) throw refuse('NO_DEFENSE', 'Set a defence before attacking');
      const now = this.clock.now();
      const attacks = await tx.assaultBattle.findMany({
        where: { attackerId: userId, OR: [{ id }, { createdAt: { gte: dayStart(now) } }] },
      });
      // The answer to this same request was lost.
      const repeated = attacks.find((attack) => attack.id === id);
      if (repeated) return repeated;
      if (attacks.length >= ATTACKS_PER_DAY) {
        throw refuse('NO_ATTACKS_LEFT', 'No attacks left today');
      }
      if (attacks.some(({ defenderId, won }) => won && defenderId === rivalId)) {
        throw refuse('ALREADY_BEATEN', 'This rival was already beaten today');
      }
      const defense = await tx.assaultDefense.findFirst({
        where: { userId: rivalId, user: ACTIVE_MEMBER, NOT: { userId } },
      });
      if (!defense) throw new NotFoundException('Rival not found');
      const discoveries = await tx.tycoonDiscovery.findMany({
        where: { userId: { in: [userId, rivalId] } },
        select: FOUND,
      });
      const attackers = teamFrom(rosterOf(userId, discoveries), team);
      const defenders = teamFrom(rosterOf(rivalId, discoveries), defense.team);
      const { won, turns } = fight(attackers, defenders);
      const replay: Replay = {
        attackers: attackers.map(withStats),
        defenders: defenders.map(withStats),
        turns,
      };
      await this.notifications.notify(tx, {
        kind: 'ASSAULT',
        actorId: userId,
        subject: won ? 'LOST' : 'HELD',
        to: [rivalId],
      });
      return tx.assaultBattle.create({
        data: {
          id,
          attackerId: userId,
          defenderId: rivalId,
          createdAt: now,
          won,
          replay: replay as unknown as Prisma.InputJsonValue,
        },
      });
    });
    return { battle: battleView(battle), state: await this.state(userId) };
  }

  async battle(userId: string, id: string) {
    const battle = await this.prisma.assaultBattle.findFirst({
      where: { id, OR: [{ attackerId: userId }, { defenderId: userId }] },
    });
    if (!battle) throw new NotFoundException('Battle not found');
    return battleView(battle);
  }
}
