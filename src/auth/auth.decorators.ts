import {
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { UserView } from '../users/user.view.js';

export const IS_PUBLIC = 'isPublic';
export const IS_ADMIN_ONLY = 'isAdminOnly';

/** Opens a route to anonymous callers. Every other route requires a session. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const AdminOnly = () => SetMetadata(IS_ADMIN_ONLY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): UserView =>
    context.switchToHttp().getRequest<{ user: UserView }>().user,
);

/** Limits a route per client address, per minute. */
export const LimitPerIp = (limit: number) =>
  applyDecorators(
    UseGuards(ThrottlerGuard),
    SkipThrottle({ account: true }),
    Throttle({ default: { limit, ttl: 60_000 } }),
  );
