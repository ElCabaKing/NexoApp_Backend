import { randomInt } from 'node:crypto';

/** Port for chance, so that rewards can be tested. */
export abstract class Dice {
  /** A number from 0 up to, but not including, 1. */
  abstract roll(): number;
}

const RANGE = 2 ** 47;

export class CryptoDice extends Dice {
  roll(): number {
    return randomInt(RANGE) / RANGE;
  }
}
