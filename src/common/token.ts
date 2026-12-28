import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits, URL safe. */
export const randomToken = () => randomBytes(32).toString('base64url');

// The tokens are high-entropy, so a fast unsalted hash is enough to store them.
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
