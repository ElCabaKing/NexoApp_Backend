import type { User } from '../generated/prisma/client.js';

export type UserView = Pick<User, 'id' | 'email' | 'displayName' | 'role'>;

/** The only shape in which a user leaves the API. */
export const toUserView = ({ id, email, displayName, role }: User): UserView => ({
  id,
  email,
  displayName,
  role,
});
