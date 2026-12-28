import { Injectable } from '@nestjs/common';
import { Clock } from '../clock/clock.js';
import type { NotificationKind, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ACTIVE_MEMBER, PERSON } from '../users/person.js';

const LISTED = 30;

interface News {
  kind: NotificationKind;
  actorId: string;
  subject: string;
  /** Everybody by default. The actor is always left out. */
  to?: string[];
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** Part of the transaction of what it tells, so that neither happens alone. */
  async notify(tx: Prisma.TransactionClient, { kind, actorId, subject, to }: News) {
    const people = await tx.user.findMany({
      where: { ...ACTIVE_MEMBER, id: { not: actorId, in: to } },
      select: { id: true },
    });
    const createdAt = this.clock.now();
    await tx.notification.createMany({
      data: people.map(({ id }) => ({ userId: id, actorId, kind, subject, createdAt })),
    });
  }

  async list(userId: string) {
    const [unread, items] = await Promise.all([
      this.prisma.notification.count({ where: { userId, readAt: null } }),
      this.prisma.notification.findMany({
        where: { userId },
        include: { actor: PERSON },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: LISTED,
      }),
    ]);
    return {
      unread,
      items: items.map(({ id, kind, actor, subject, createdAt, readAt }) => ({
        id,
        kind,
        actor: actor.displayName,
        subject,
        createdAt,
        read: readAt !== null,
      })),
    };
  }

  /** Only up to what the person was shown: something newer stays unread. */
  async markRead(userId: string, upTo: Date) {
    await this.prisma.notification.updateMany({
      where: { userId, readAt: null, createdAt: { lte: upTo } },
      data: { readAt: this.clock.now() },
    });
    return this.list(userId);
  }
}
