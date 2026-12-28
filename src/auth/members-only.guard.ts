import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { UserView } from '../users/user.view.js';

/** The admin account only manages: it takes no part in what the members do. */
@Injectable()
export class MembersOnly implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    return context.switchToHttp().getRequest<{ user: UserView }>().user.role === 'MEMBER';
  }
}
