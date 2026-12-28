import { isUniqueViolation } from './database.js';

/**
 * Runs a creation whose id was made by the client. If the id already exists the
 * request is a repeated one, sent because its answer was lost: nothing is left
 * to do. `create` must be a single transaction, with no other unique values.
 */
export async function createOnce(create: () => Promise<unknown>): Promise<void> {
  try {
    await create();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}
