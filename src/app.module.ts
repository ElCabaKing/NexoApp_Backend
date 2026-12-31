import { type DynamicModule, Module } from '@nestjs/common';
import { AssaultModule } from './assault/assault.module.js';
import { AuthModule } from './auth/auth.module.js';
import type { AppConfig } from './config/env.js';
import { CoreModule } from './core.module.js';
import { EmailModule } from './email/email.module.js';
import { HealthModule } from './health/health.module.js';
import { ExpensesModule } from './expenses/expenses.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PlansModule } from './plans/plans.module.js';
import { SiteModule } from './site/site.module.js';
import { StatsModule } from './stats/stats.module.js';
import { TowerModule } from './tower/tower.module.js';
import { TycoonModule } from './tycoon/tycoon.module.js';
import { MembersModule } from './users/members.module.js';

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreModule.register(config),
        SiteModule,
        AuthModule,
        MembersModule,
        TycoonModule,
        AssaultModule,
        TowerModule,
        PlansModule,
        ExpensesModule,
        StatsModule,
        NotificationsModule,
        EmailModule,
        InvitationsModule,
        HealthModule,
      ],
    };
  }
}
