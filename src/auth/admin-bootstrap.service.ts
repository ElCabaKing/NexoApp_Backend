import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { AppConfig } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';

/** Creates the only admin from the environment. Never touches an existing one. */
@Injectable()
export class AdminBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminBootstrapService.name);

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (await this.prisma.user.findFirst({ where: { role: 'ADMIN' } })) return;
    if (!this.config.admin) {
      this.logger.warn('No admin exists. Set ADMIN_EMAIL and ADMIN_PASSWORD and restart.');
      return;
    }
    const { email, password } = this.config.admin;
    await this.prisma.user.create({
      data: {
        email,
        displayName: 'Admin',
        role: 'ADMIN',
        passwordHash: await this.passwords.hash(password),
      },
    });
    this.logger.log('Admin account created');
  }
}
