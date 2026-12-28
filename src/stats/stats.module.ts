import { Controller, Get, Module, UseGuards } from '@nestjs/common';
import { MembersOnly } from '../auth/members-only.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ACTIVE_MEMBER } from '../users/person.js';

/** The group in numbers. Past events count too. */
@UseGuards(MembersOnly)
@Controller('stats')
export class StatsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async stats() {
    const [spent, paid, events, votes, members] = await Promise.all([
      this.prisma.expense.aggregate({ _sum: { cents: true } }),
      this.prisma.expense.groupBy({ by: 'paidById', _sum: { cents: true } }),
      this.prisma.event.count(),
      this.prisma.pollVote.count(),
      this.prisma.user.findMany({
        where: ACTIVE_MEMBER,
        select: { id: true, displayName: true, _count: { select: { attendances: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const paidBy = new Map(paid.map(({ paidById, _sum }) => [paidById, _sum.cents ?? 0]));
    return {
      spentCents: spent._sum.cents ?? 0,
      events,
      votes,
      people: members.map(({ id, displayName, _count }) => ({
        id,
        displayName,
        paidCents: paidBy.get(id) ?? 0,
        events: _count.attendances,
      })),
    };
  }
}

@Module({ controllers: [StatsController] })
export class StatsModule {}
