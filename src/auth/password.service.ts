import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { randomToken } from '../common/token.js';

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

@Injectable()
export class PasswordService {
  // Verified against when there is no user, so both paths cost the same.
  private readonly dummyHash = hash(randomToken());

  /** Argon2id, the library default. */
  hash(password: string): Promise<string> {
    return hash(password);
  }

  async verify(passwordHash: string | undefined, password: string): Promise<boolean> {
    const matches = await verify(passwordHash ?? (await this.dummyHash), password);
    return passwordHash !== undefined && matches;
  }
}
