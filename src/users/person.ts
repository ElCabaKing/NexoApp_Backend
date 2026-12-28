import type { Prisma } from '../generated/prisma/client.js';

/** What people see of each other. */
export const PERSON = { select: { id: true, displayName: true } } as const;

export const ACTIVE_MEMBER = {
  role: 'MEMBER',
  active: true,
} as const satisfies Prisma.UserWhereInput;
