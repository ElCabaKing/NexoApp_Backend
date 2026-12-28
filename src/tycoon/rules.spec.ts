import { PAID_BOX_PRICE } from './catalog.js';
import {
  accruedBetween,
  dropOdds,
  freeBoxWaitMs,
  incomeRate,
  jackpotChance,
  pickWeighted,
  saleValue,
  UNITS_PER_COIN,
  upgradePrice,
  variantOdds,
  allowedTaps,
  tapIncome,
  tapsSpent,
} from './rules.js';

const HOUR = 3_600_000;
const chance = (list: { key: string; chance: number }[], key: string) =>
  list.find((entry) => entry.key === key)?.chance;
const sum = (list: { chance: number }[]) => list.reduce((total, { chance }) => total + chance, 0);

describe('tycoon rules', () => {
  it('publishes the approved odds', () => {
    const drops = dropOdds(0, false);
    expect(chance(drops, 'GOYO')).toBeCloseTo(0.005);
    expect(chance(drops, 'HOURS')).toBeCloseTo(0.24);
    expect(chance(variantOdds(0), 'LUCKY')).toBeCloseTo(0.001);
    expect(jackpotChance(0, false)).toBeCloseTo(1 / 200_000);
  });

  it.each([0, 5, 20])(
    'keeps the odds complete and the lucky GOYO last at luck level %i',
    (luck) => {
      for (const guaranteed of [false, true]) {
        const drops = dropOdds(luck, guaranteed);
        const variants = variantOdds(luck);
        expect(sum(drops)).toBeCloseTo(1);
        expect(sum(variants)).toBeCloseTo(1);
        const characters = drops.filter(({ kind }) => kind === 'character');
        for (const { key, chance: own } of characters) {
          for (const variant of variants) {
            if (key === 'GOYO' && variant.key === 'LUCKY') continue;
            expect(own * variant.chance).toBeGreaterThan(jackpotChance(luck, guaranteed));
          }
        }
      }
    },
  );

  it('gives only characters in a lucky box', () => {
    const drops = dropOdds(0, true);
    expect(drops.every(({ kind }) => kind === 'character')).toBe(true);
    expect(chance(drops, 'GOYO')).toBeCloseTo(0.5 / 39);
  });

  it('picks each entry in proportion to its chance', () => {
    const list = [
      { key: 'a', chance: 0.25 },
      { key: 'b', chance: 0.75 },
    ];
    expect(pickWeighted(list, 0).key).toBe('a');
    expect(pickWeighted(list, 0.2499).key).toBe('a');
    expect(pickWeighted(list, 0.25).key).toBe('b');
    expect(pickWeighted(list, 0.999999).key).toBe('b');
  });

  it('multiplies income by the variant and the upgrade', () => {
    const units = [
      { character: 'ECL', variant: 'NORMAL' },
      { character: 'GOYO', variant: 'LUCKY' },
    ] as const;
    expect(incomeRate(units, 0)).toBe(4802);
    expect(incomeRate(units, 1)).toBeCloseTo(5042.1);
    expect(saleValue({ character: 'ECL', variant: 'GOLD' })).toBe(4 * 900);
  });

  it('costs more to open a box than selling its character returns on average', () => {
    const resale = (guaranteed: boolean) =>
      dropOdds(0, guaranteed).reduce((total, drop) => {
        if (drop.kind === 'item') return total;
        const values = variantOdds(0).map(
          ({ key, chance }) => chance * saleValue({ character: drop.key, variant: key }),
        );
        return total + drop.chance * values.reduce((sum, value) => sum + value, 0);
      }, 0);
    expect(resale(false)).toBeLessThan(PAID_BOX_PRICE);
    expect(resale(true)).toBeLessThan(PAID_BOX_PRICE);
  });

  it('accepts a burst of taps and then five per second', () => {
    expect(allowedTaps(null, 50_000)).toBe(50);
    expect(allowedTaps(49_000, 50_000)).toBe(5);
    expect(allowedTaps(49_900, 50_000)).toBe(0);
    expect(allowedTaps(0, 50_000)).toBe(50);
    // A full allowance that spends five has forty-five left.
    expect(allowedTaps(tapsSpent(null, 50_000, 5), 50_000)).toBe(45);
    expect(allowedTaps(tapsSpent(0, 50_000, 50), 50_000)).toBe(0);
  });

  it('pays each tap two seconds of income, x2 included', () => {
    expect(tapIncome(2.1, 1, false)).toBe(420_000n);
    expect(tapIncome(2, 10, true)).toBe(80n * UNITS_PER_COIN);
  });

  it('raises upgrade prices and stops at the maximum level', () => {
    expect(upgradePrice('slots', 0)).toBe(400_000);
    expect(upgradePrice('slots', 1)).toBe(600_000);
    expect(upgradePrice('slots', 40)).toBeNull();
    expect(upgradePrice('income', 49)).toBeLessThan(Number.MAX_SAFE_INTEGER);
    expect(freeBoxWaitMs(0)).toBe(12 * HOUR);
    expect(freeBoxWaitMs(12)).toBe(6 * HOUR);
  });

  it('accrues up to the storage limit and doubles only while x2 lasts', () => {
    const coins = (from: number, to: number, fullAt: number, doubleUntil: number) =>
      Number(accruedBetween({ rate: 2, from, to, fullAt, doubleUntil }) / UNITS_PER_COIN);
    expect(coins(0, HOUR, 8 * HOUR, 0)).toBe(7200);
    expect(coins(0, 20 * HOUR, 8 * HOUR, 0)).toBe(8 * 7200);
    expect(coins(0, HOUR, 8 * HOUR, HOUR / 2)).toBe(7200 * 1.5);
    // x2 does not extend the storage, and nothing accrues once it is full.
    expect(coins(0, 2 * HOUR, HOUR, 2 * HOUR)).toBe(7200 * 2);
    expect(coins(9 * HOUR, 10 * HOUR, 8 * HOUR, 0)).toBe(0);
  });
});
