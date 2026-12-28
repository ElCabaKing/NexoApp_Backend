import { createServer, type AddressInfo, type Socket } from 'node:net';
import type { AppConfig } from '../config/env.js';
import { PrismaService } from './prisma.service.js';

describe('PrismaService', () => {
  it('fails instead of waiting forever for a database that does not answer', async () => {
    const sockets: Socket[] = [];
    const silent = createServer((socket) => {
      sockets.push(socket.on('error', () => undefined));
    });
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as AddressInfo;
    const prisma = new PrismaService({
      databaseUrl: `postgresql://u:p@127.0.0.1:${port}/db`,
    } as AppConfig);
    try {
      const outcome = await Promise.race([
        prisma.user.count().catch(() => 'failed'),
        new Promise((resolve) => setTimeout(resolve, 12_000, 'still waiting')),
      ]);
      expect(outcome).toBe('failed');
    } finally {
      sockets.forEach((socket) => socket.destroy());
      silent.close();
    }
  }, 15_000);
});
