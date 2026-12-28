import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { normalizeEmail } from '../common/dto.js';
import { AppConfig } from '../config/env.js';
import { AdminBootstrapService } from './admin-bootstrap.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { SessionCookie } from './session-cookie.js';
import { SessionsService } from './sessions.service.js';

const emailOf = (req: Record<string, unknown>): string | undefined => {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? normalizeEmail(email) : undefined;
};

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        secret: config.jwtSecret,
        signOptions: { algorithm: 'HS256', expiresIn: '15m' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
    // In memory: enough for the single instance this app runs on.
    ThrottlerModule.forRoot([
      { name: 'default', ttl: 60_000, limit: 20 },
      {
        name: 'account',
        ttl: 60_000,
        limit: 5,
        skipIf: (context) => !emailOf(context.switchToHttp().getRequest()),
        getTracker: (req: Record<string, unknown>) => `${String(req.ip)}|${emailOf(req)}`,
      },
    ]),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionsService,
    SessionCookie,
    PasswordService,
    AdminBootstrapService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [SessionsService, SessionCookie, PasswordService],
})
export class AuthModule {}
