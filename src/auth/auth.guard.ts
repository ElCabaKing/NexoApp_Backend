import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { SiteService } from '../site/site.service.js';
import { toUserView, type UserView } from '../users/user.view.js';
import { IS_ADMIN_ONLY, IS_PUBLIC } from './auth.decorators.js';

/** Global guard: authentication by default, the closed site and the admin restriction. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly site: SiteService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<Request & { user?: UserView }>();
    // Re-read the user so deactivation and role changes apply immediately.
    const user = await this.findUser(request.headers.authorization);
    if (!user?.active) throw new UnauthorizedException();
    await this.site.assertOpenFor(user.role);
    if (
      this.reflector.getAllAndOverride<boolean>(IS_ADMIN_ONLY, targets) &&
      user.role !== 'ADMIN'
    ) {
      throw new ForbiddenException();
    }
    request.user = toUserView(user);
    return true;
  }

  private async findUser(header: string | undefined) {
    const [scheme, token] = header?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) return null;
    const payload = await this.jwt.verifyAsync<{ sub: string }>(token).catch(() => null);
    return payload && this.prisma.user.findUnique({ where: { id: payload.sub } });
  }
}
