import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Clock } from '../clock/clock.js';
import { hashToken, randomToken } from '../common/token.js';
import type { Prisma, User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SiteService, siteClosed } from '../site/site.service.js';
import { toUserView, type UserView } from '../users/user.view.js';

export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Window in which reusing a rotated token is a race (two tabs), not theft. */
export const REUSE_GRACE_MS = 10_000;

export interface Session {
  accessToken: string;
  refreshToken: string;
  user: UserView;
}

const invalid = () => new UnauthorizedException('Invalid session');

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly clock: Clock,
    private readonly site: SiteService,
  ) {}

  /** Opens a new token family, as on login; inside a transaction if one is given. */
  start(user: User, db: Prisma.TransactionClient = this.prisma): Promise<Session> {
    return this.issue(db, user, randomUUID());
  }

  async rotate(token: string | undefined): Promise<Session> {
    // While closed, whoever is not the admin is told so instead of being sent to sign in.
    const closed = await this.site.isClosed();
    const refused = () => (closed ? siteClosed() : invalid());
    const found = token && (await this.find(token));
    if (!found) throw refused();

    // Failures are returned, not thrown, so that a revocation is committed.
    const outcome = await this.prisma.$transaction(async (tx) => {
      await lockFamily(tx, found.familyId);
      const current = await tx.refreshToken.findUniqueOrThrow({
        where: { id: found.id },
        include: { user: true },
      });
      const now = this.clock.now();
      if (current.revokedAt) {
        // Either the family already ended, or this token was replaced by a
        // recovery below, and then two parties hold tokens of one session.
        await this.revokeFamily(tx, current.familyId);
        return 'invalid';
      }
      if (current.expiresAt <= now || !current.user.active) return 'invalid';
      // The token stays unused, so the session is still there when it opens again.
      if (closed && current.user.role !== 'ADMIN') return 'invalid';
      if (current.rotatedAt) {
        if (now.getTime() - current.rotatedAt.getTime() <= REUSE_GRACE_MS) return 'conflict';
        const successorUsed = await tx.refreshToken.count({
          where: {
            familyId: current.familyId,
            id: { not: current.id },
            rotatedAt: { gte: current.rotatedAt },
          },
        });
        if (successorUsed) {
          await this.revokeFamily(tx, current.familyId);
          return 'invalid';
        }
        // The answer carrying the successor was probably lost on the way, and
        // the browser still holds this token: replace the unused successor.
        await tx.refreshToken.updateMany({
          where: { familyId: current.familyId, rotatedAt: null, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      await tx.refreshToken.update({ where: { id: current.id }, data: { rotatedAt: now } });
      return this.issue(tx, current.user, current.familyId);
    });

    if (outcome === 'invalid') throw refused();
    if (outcome === 'conflict') {
      throw new ConflictException({
        statusCode: 409,
        code: 'REFRESH_CONFLICT',
        message: 'The session was just refreshed elsewhere. Retry.',
      });
    }
    return outcome;
  }

  /** Revokes the family of the given token, if it exists. */
  async end(token: string): Promise<void> {
    const found = await this.find(token);
    if (!found) return;
    await this.prisma.$transaction(async (tx) => {
      await lockFamily(tx, found.familyId);
      await this.revokeFamily(tx, found.familyId);
    });
  }

  private find(token: string) {
    return this.prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(token) } });
  }

  private async issue(
    db: Prisma.TransactionClient,
    user: User,
    familyId: string,
  ): Promise<Session> {
    const refreshToken = randomToken();
    await db.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(this.clock.now().getTime() + REFRESH_TTL_MS),
      },
    });
    const accessToken = await this.jwt.signAsync({ sub: user.id });
    return { accessToken, refreshToken, user: toUserView(user) };
  }

  private async revokeFamily(db: Prisma.TransactionClient, familyId: string): Promise<void> {
    await db.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
  }
}

/**
 * Serialises changes to one token family until the transaction ends, so a
 * concurrent rotation cannot create a token that a revocation misses.
 */
async function lockFamily(tx: Prisma.TransactionClient, familyId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${familyId}, 0))`;
}
