import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import type { AppConfig } from './config/env.js';
import { CoreModule } from './core.module.js';
import { EmailModule } from './email/email.module.js';
import { HealthModule } from './health/health.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { TycoonModule } from './tycoon/tycoon.module.js';
import { MembersModule } from './users/members.module.js';

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreModule.register(config),
        AuthModule,
        MembersModule,
        TycoonModule,
        EmailModule,
        InvitationsModule,
        HealthModule,
      ],
    };
  }
}
