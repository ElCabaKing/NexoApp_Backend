import { Controller, Get, Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * The people in the app, visible to everyone in it. It leaves out the admin
 * account, which only manages, and email addresses, which members do not need.
 */
@Controller('members')
export class MembersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.user.findMany({
      where: { role: 'MEMBER', active: true },
      select: { id: true, displayName: true },
      orderBy: { createdAt: 'asc' },
    });
  }
}

@Module({ controllers: [MembersController] })
export class MembersModule {}
