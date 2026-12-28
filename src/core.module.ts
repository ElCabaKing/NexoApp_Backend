import { type DynamicModule, Global, Module } from '@nestjs/common';
import { Clock, SystemClock } from './clock/clock.js';
import { AppConfig } from './config/env.js';
import { PrismaService } from './prisma/prisma.service.js';

/** Infrastructure shared by every feature. */
@Global()
@Module({})
export class CoreModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: AppConfig, useValue: config },
        { provide: Clock, useClass: SystemClock },
        PrismaService,
      ],
      exports: [AppConfig, Clock, PrismaService],
    };
  }
}
