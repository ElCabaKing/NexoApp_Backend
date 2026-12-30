import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

const ROW = { id: 1 };

export const siteClosed = () =>
  new ServiceUnavailableException({
    statusCode: 503,
    code: 'SITE_CLOSED',
    message: 'The site is no longer available.',
  });

/** The admin's switch: while closed, only the admin account gets in. */
@Injectable()
export class SiteService {
  constructor(private readonly prisma: PrismaService) {}

  // Read every time: a cached answer could outlive a change made during a deploy,
  // when two instances run at once.
  async isClosed(): Promise<boolean> {
    const site = await this.prisma.site.findUnique({ where: ROW });
    return site?.closed ?? false;
  }

  async setClosed(closed: boolean): Promise<void> {
    await this.prisma.site.upsert({
      where: ROW,
      create: { ...ROW, closed },
      update: { closed },
    });
  }

  /** Anonymous callers have no role. */
  async assertOpenFor(role?: string): Promise<void> {
    if (role !== 'ADMIN' && (await this.isClosed())) throw siteClosed();
  }
}
