import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SiteService } from '../site/site.service.js';
import { PasswordService } from './password.service.js';
import { type Session, SessionsService } from './sessions.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly site: SiteService,
  ) {}

  async login(email: string, password: string): Promise<Session> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const matches = await this.passwords.verify(user?.passwordHash, password);
    // One message for every failure: it must not reveal which emails exist.
    if (!user || !user.active || !matches) {
      throw new UnauthorizedException('Invalid email or password');
    }
    await this.site.assertOpenFor(user.role);
    return this.sessions.start(user);
  }
}
