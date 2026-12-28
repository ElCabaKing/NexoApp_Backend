import {
  CHARACTERS,
  HOUR_MS,
  ITEMS,
  keysOf,
  PAID_BOX_MINIMUM,
  PAID_BOX_SECONDS,
  SALE_SECONDS,
  TAP_BURST,
  TAP_INCOME_SECONDS,
  TAPS_PER_SECOND,
  type Character,
  type Item,
  type Upgrade,
  UPGRADES,
  type Variant,
  VARIANTS,
} from './catalog.js';

export interface Copy {
  character: Character;
  variant: Variant;
}
export type Drop = { chance: number } & (
  { kind: 'item'; key: Item } | { kind: 'character'; key: Character }
);

/** What an upgrade gives at a level, in the unit the player reads. */
export const UPGRADE_VALUE: Record<Upgrade, (level: number) => number> = {
  slots: (level) => 10 + level,
  luck: (level) => level * 5,
  income: (level) => level * 5,
  storage: (level) => 8 + level,
  freeBox: (level) => 12 - level / 2,
};

export function upgradePrice(upgrade: Upgrade, level: number): number | null {
  const { price, growth, maxLevel } = UPGRADES[upgrade];
  return level >= maxLevel ? null : Math.round(price * growth ** level);
}

export const freeBoxWaitMs = (level: number) => UPGRADE_VALUE.freeBox(level) * HOUR_MS;
export const storageMs = (level: number) => UPGRADE_VALUE.storage(level) * HOUR_MS;

const ownIncome = ({ character, variant }: Copy) =>
  CHARACTERS[character].income * VARIANTS[variant].multiplier;

/** Coins per second of one copy, with at most two decimals. */
export const copyIncome = (copy: Copy, incomeLevel: number) =>
  (ownIncome(copy) * (100 + UPGRADE_VALUE.income(incomeLevel))) / 100;

/** Coins per second of all the copies, with at most two decimals. */
export const incomeRate = (copies: readonly Copy[], incomeLevel: number) =>
  (copies.reduce((total, copy) => total + ownIncome(copy), 0) *
    (100 + UPGRADE_VALUE.income(incomeLevel))) /
  100;

/** Leaves out the income upgrade, so that buying it never raises resale. */
export const saleValue = (copy: Copy) => ownIncome(copy) * SALE_SECONDS;

export const paidBoxPrice = (rate: number) =>
  Math.max(PAID_BOX_MINIMUM, Math.round(rate * PAID_BOX_SECONDS));

function normalise<T extends { weight: number }>(entries: T[]) {
  const total = entries.reduce((sum, { weight }) => sum + weight, 0);
  return entries.map(({ weight, ...entry }) => ({ ...entry, chance: weight / total }));
}

/** Raises equally the weight of everything above common. */
const luckFactor = (level: number) => 1 + UPGRADE_VALUE.luck(level) / 100;

/** The chance of each result of a box; a guaranteed one gives no items. */
export function dropOdds(luckLevel: number, guaranteed: boolean): Drop[] {
  const items = keysOf(ITEMS).map((key) => ({
    kind: 'item' as const,
    key,
    weight: ITEMS[key].weight,
  }));
  const characters = keysOf(CHARACTERS).map((key) => {
    const { rarity, weight } = CHARACTERS[key];
    return {
      kind: 'character' as const,
      key,
      weight: rarity === 'COMMON' ? weight : weight * luckFactor(luckLevel),
    };
  });
  return normalise<Omit<Drop, 'chance'> & { weight: number }>(
    guaranteed ? characters : [...items, ...characters],
  ) as Drop[];
}

export const variantOdds = (luckLevel: number) =>
  normalise(
    keysOf(VARIANTS).map((key) => ({
      key,
      weight: VARIANTS[key].weight * (key === 'NORMAL' ? 1 : luckFactor(luckLevel)),
    })),
  );

/** The chance of a lucky GOYO, which must stay the least likely result. */
export function jackpotChance(luckLevel: number, guaranteed: boolean): number {
  const goyo = dropOdds(luckLevel, guaranteed).find(({ key }) => key === 'GOYO')!;
  const lucky = variantOdds(luckLevel).find(({ key }) => key === 'LUCKY')!;
  return goyo.chance * lucky.chance;
}

/** The entry that `roll`, from 0 up to 1, falls on. */
export function pickWeighted<T extends { chance: number }>(entries: T[], roll: number): T {
  let left = roll;
  for (const entry of entries) {
    if (left < entry.chance) return entry;
    left -= entry.chance;
  }
  // Only a rounding error gets here; it must never fall on the rarest entry.
  return entries[0];
}

/** Accrued income is kept in whole units of 1/100,000 coin, so nothing is rounded away. */
export const UNITS_PER_COIN = 100_000n;

interface Accrual {
  /** Coins per second. */
  rate: number;
  from: number;
  to: number;
  /** When the storage fills up. */
  fullAt: number;
  doubleUntil: number;
}

export function accruedBetween({ rate, from, to, fullAt, doubleUntil }: Accrual): bigint {
  const end = Math.max(from, Math.min(to, fullAt));
  const doubled = Math.max(0, Math.min(end, doubleUntil) - from);
  return BigInt(Math.round(rate * 100)) * BigInt(end - from + doubled);
}

const TAP_MS = 1000 / TAPS_PER_SECOND;

/**
 * Taps are limited by an allowance that refills over time. `since` is the time
 * from which it has been refilling; null means that nothing was ever spent.
 */
const refillingSince = (since: number | null, now: number) =>
  Math.max(since ?? 0, now - TAP_BURST * TAP_MS);

export const allowedTaps = (since: number | null, now: number) =>
  Math.max(0, Math.floor((now - refillingSince(since, now)) / TAP_MS));

/** The new `since` after spending some taps. */
export const tapsSpent = (since: number | null, now: number, taps: number) =>
  refillingSince(since, now) + taps * TAP_MS;

/** What some taps earn, in 1/100,000 coin. */
export const tapIncome = (rate: number, taps: number, doubled: boolean): bigint =>
  BigInt(Math.round(rate * 100)) * BigInt(taps * TAP_INCOME_SECONDS * 1000 * (doubled ? 2 : 1));
