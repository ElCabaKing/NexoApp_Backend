import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Clock } from '../clock/clock.js';
import type { Prisma } from '../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ACTIVE_MEMBER, PERSON } from '../users/person.js';
import type { CreateExpenseDto, SettleDto } from './expenses.dto.js';
import { debtsOf, splitCents } from './ledger.js';

const LISTED = 50;
/** Any number, used for nothing else: it names the lock of the ledger. */
const LEDGER_LOCK = 7201;

/** Shared expenses, in whole cents. Every change answers with the whole view. */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  view(userId: string) {
    // One snapshot, or the balances might not match the list.
    return this.prisma.$transaction(
      async (tx) => {
        const balances = await this.balances(tx);
        const people = await tx.user.findMany({
          where: { id: { in: [...balances.keys()] } },
          ...PERSON,
        });
        const expenses = await tx.expense.findMany({
          include: { paidBy: PERSON, _count: { select: { shares: true } } },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          take: LISTED,
        });
        const settlements = await tx.settlement.findMany({
          include: { from: PERSON, to: PERSON },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          take: LISTED,
        });
        const person = new Map(people.map((found) => [found.id, found]));
        return {
          /** Positive: money to receive. */
          balance: balances.get(userId) ?? 0,
          debts: debtsOf(balances).map(({ fromId, toId, cents }) => ({
            from: person.get(fromId)!,
            to: person.get(toId)!,
            cents,
          })),
          expenses: expenses.map(
            ({ id, title, cents, paidBy, _count, createdById, createdAt }) => ({
              id,
              title,
              cents,
              paidBy,
              people: _count.shares,
              createdById,
              createdAt,
            }),
          ),
          settlements: settlements.map(({ id, from, to, cents, createdById, createdAt }) => ({
            id,
            from,
            to,
            cents,
            createdById,
            createdAt,
          })),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async add(userId: string, { id, title, cents, paidById, sharedWith }: CreateExpenseDto) {
    await this.change(async (tx) => {
      if (await tx.expense.findUnique({ where: { id } })) return;
      const involved = [...new Set([paidById, ...sharedWith])];
      const known = await tx.user.count({ where: { ...ACTIVE_MEMBER, id: { in: involved } } });
      if (known !== involved.length) throw new BadRequestException('Unknown person');
      const shares = splitCents(cents, sharedWith.length);
      await tx.expense.create({
        data: {
          id,
          title,
          cents,
          paidById,
          createdById: userId,
          createdAt: this.clock.now(),
          shares: {
            create: sharedWith.map((sharer, index) => ({ userId: sharer, cents: shares[index] })),
          },
        },
      });
      const news = { kind: 'EXPENSE', actorId: userId, subject: title, to: involved } as const;
      await this.notifications.notify(tx, news);
    });
    return this.view(userId);
  }

  async removeExpense(userId: string, id: string) {
    await this.change(async (tx) => {
      const expense = await tx.expense.findUnique({ where: { id }, include: { shares: true } });
      assertCreator(expense, userId);
      await tx.expense.delete({ where: { id } });
      await this.notifications.notify(tx, {
        kind: 'EXPENSE_REMOVED',
        actorId: userId,
        subject: expense.title,
        to: [expense.paidById, ...expense.shares.map((share) => share.userId)],
      });
    });
    return this.view(userId);
  }

  /** Records that a debt of the current list was paid, all of it. */
  async settle(userId: string, { id, fromId, toId, cents }: SettleDto) {
    if (userId !== fromId && userId !== toId) {
      throw new ForbiddenException('Only the two people in a debt can settle it');
    }
    await this.change(async (tx) => {
      if (await tx.settlement.findUnique({ where: { id } })) return;
      const owed = debtsOf(await this.balances(tx)).some(
        (debt) => debt.fromId === fromId && debt.toId === toId && debt.cents === cents,
      );
      if (!owed) {
        throw new ConflictException({
          statusCode: 409,
          code: 'DEBT_CHANGED',
          message: 'The debt changed meanwhile. Load it again.',
        });
      }
      const createdAt = this.clock.now();
      await tx.settlement.create({
        data: { id, fromId, toId, cents, createdById: userId, createdAt },
      });
      await this.notifications.notify(tx, {
        kind: 'SETTLEMENT',
        actorId: userId,
        subject: String(cents),
        to: [fromId, toId],
      });
    });
    return this.view(userId);
  }

  async removeSettlement(userId: string, id: string) {
    await this.change(async (tx) => {
      const settlement = await tx.settlement.findUnique({ where: { id } });
      assertCreator(settlement, userId);
      await tx.settlement.delete({ where: { id } });
      await this.notifications.notify(tx, {
        kind: 'SETTLEMENT_REMOVED',
        actorId: userId,
        subject: String(settlement.cents),
        to: [settlement.fromId, settlement.toId],
      });
    });
    return this.view(userId);
  }

  /** Changes run one at a time, so that a debt is checked and paid as one step. */
  private change(action: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LEDGER_LOCK}::bigint)`;
      await action(tx);
    });
  }

  private async balances(tx: Prisma.TransactionClient): Promise<Map<string, number>> {
    const balances = new Map<string, number>();
    const add = (id: string, cents: number | null) =>
      balances.set(id, (balances.get(id) ?? 0) + (cents ?? 0));
    const _sum = { cents: true } as const;
    for (const row of await tx.expense.groupBy({ by: 'paidById', _sum })) {
      add(row.paidById, row._sum.cents);
    }
    for (const row of await tx.expenseShare.groupBy({ by: 'userId', _sum })) {
      add(row.userId, -(row._sum.cents ?? 0));
    }
    for (const row of await tx.settlement.groupBy({ by: 'fromId', _sum })) {
      add(row.fromId, row._sum.cents);
    }
    for (const row of await tx.settlement.groupBy({ by: 'toId', _sum })) {
      add(row.toId, -(row._sum.cents ?? 0));
    }
    return balances;
  }
}

function assertCreator<T extends { createdById: string }>(
  entry: T | null,
  userId: string,
): asserts entry is T {
  if (!entry) throw new NotFoundException('Entry not found');
  if (entry.createdById !== userId) throw new ForbiddenException('Only its creator can do this');
}
