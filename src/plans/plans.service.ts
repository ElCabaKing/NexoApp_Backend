import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Clock } from '../clock/clock.js';
import { createOnce } from '../common/repeatable.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PERSON } from '../users/person.js';
import type { CreateEventDto, CreatePollDto } from './plans.dto.js';

const HOUR_MS = 3_600_000;
/** An event is still listed while it is probably going on. */
const EVENT_LISTED_MS = 12 * HOUR_MS;
const CLOSED_POLL_LISTED_MS = 14 * 24 * HOUR_MS;

/** Events and polls. Every change answers with the whole view. */
@Injectable()
export class PlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  private ago = (ms: number) => new Date(this.clock.now().getTime() - ms);
  private currentEvent = () => ({ startsAt: { gt: this.ago(EVENT_LISTED_MS) } });

  async view(userId: string) {
    const [events, polls] = await Promise.all([
      this.prisma.event.findMany({
        where: this.currentEvent(),
        include: {
          attendances: { select: { user: PERSON }, orderBy: { user: { createdAt: 'asc' } } },
        },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.poll.findMany({
        where: { OR: [{ closedAt: null }, { closedAt: { gt: this.ago(CLOSED_POLL_LISTED_MS) } }] },
        include: {
          options: {
            orderBy: { position: 'asc' },
            include: { _count: { select: { votes: true } } },
          },
          votes: { where: { userId } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    ]);
    return {
      events: events.map(({ id, title, place, startsAt, createdById, attendances }) => ({
        id,
        title,
        place,
        startsAt,
        createdById,
        going: attendances.map(({ user }) => user),
      })),
      polls: polls.map(({ id, question, closedAt, createdById, options, votes }) => ({
        id,
        question,
        closed: closedAt !== null,
        createdById,
        myVote: votes.at(0)?.optionId ?? null,
        options: options.map((option) => ({
          id: option.id,
          text: option.text,
          votes: option._count.votes,
        })),
      })),
    };
  }

  async createEvent(userId: string, { id, title, place, startsAt }: CreateEventDto) {
    const now = this.clock.now();
    if (startsAt <= now) throw new BadRequestException('The event must be in the future');
    await createOnce(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.event.create({
          data: {
            id,
            title,
            place,
            startsAt,
            createdById: userId,
            createdAt: now,
            attendances: { create: { userId } },
          },
        });
        await this.notifications.notify(tx, { kind: 'EVENT', actorId: userId, subject: title });
      }),
    );
    return this.view(userId);
  }

  async answer(userId: string, eventId: string, going: boolean) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, ...this.currentEvent() },
    });
    if (!event) throw new NotFoundException('Event not found');
    const attendance = { eventId, userId };
    if (going) {
      await this.prisma.attendance.createMany({ data: attendance, skipDuplicates: true });
    } else {
      await this.prisma.attendance.deleteMany({ where: attendance });
    }
    return this.view(userId);
  }

  async cancelEvent(userId: string, eventId: string) {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: { attendances: true },
    });
    if (!event) throw new NotFoundException('Event not found');
    if (event.createdById !== userId) throw new ForbiddenException('Only its creator can do this');
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.event.deleteMany({ where: { id: eventId } });
      if (count === 0) return;
      await this.notifications.notify(tx, {
        kind: 'EVENT_CANCELLED',
        actorId: userId,
        subject: event.title,
        to: event.attendances.map((attendance) => attendance.userId),
      });
    });
    return this.view(userId);
  }

  async createPoll(userId: string, { id, question, options }: CreatePollDto) {
    await createOnce(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.poll.create({
          data: {
            id,
            question,
            createdById: userId,
            createdAt: this.clock.now(),
            options: { create: options.map((text, position) => ({ text, position })) },
          },
        });
        await this.notifications.notify(tx, { kind: 'POLL', actorId: userId, subject: question });
      }),
    );
    return this.view(userId);
  }

  async vote(userId: string, pollId: string, optionId: string) {
    const option = await this.prisma.pollOption.findFirst({
      where: { id: optionId, pollId },
      include: { poll: true },
    });
    if (!option) throw new NotFoundException('Option not found');
    if (option.poll.closedAt) {
      throw new ConflictException({
        statusCode: 409,
        code: 'POLL_CLOSED',
        message: 'The poll is closed',
      });
    }
    await this.prisma.pollVote.upsert({
      where: { pollId_userId: { pollId, userId } },
      create: { pollId, userId, optionId },
      update: { optionId },
    });
    return this.view(userId);
  }

  async closePoll(userId: string, pollId: string) {
    const poll = await this.prisma.poll.findUnique({ where: { id: pollId } });
    if (!poll) throw new NotFoundException('Poll not found');
    if (poll.createdById !== userId) throw new ForbiddenException('Only its creator can do this');
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.poll.updateMany({
        where: { id: pollId, closedAt: null },
        data: { closedAt: this.clock.now() },
      });
      if (count === 0) return;
      const { question } = poll;
      await this.notifications.notify(tx, {
        kind: 'POLL_CLOSED',
        actorId: userId,
        subject: question,
      });
    });
    return this.view(userId);
  }
}
