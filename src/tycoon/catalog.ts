/** Everything tunable about Nexo Tycoon. Weights are percentages. */

export type Rarity = 'COMMON' | 'RARE' | 'EPIC' | 'UNIQUE';

export const CHARACTERS = {
  ECL: { rarity: 'COMMON', income: 2, weight: 10 },
  XX: { rarity: 'COMMON', income: 2, weight: 10 },
  BRYESTER: { rarity: 'RARE', income: 5, weight: 6 },
  GHOST: { rarity: 'RARE', income: 5, weight: 6 },
  EMAFAKE: { rarity: 'EPIC', income: 11, weight: 2.2 },
  LEINIUS: { rarity: 'EPIC', income: 11, weight: 2.2 },
  PACMIN: { rarity: 'EPIC', income: 14, weight: 2.1 },
  GOYO: { rarity: 'UNIQUE', income: 120, weight: 0.5 },
} as const satisfies Record<string, { rarity: Rarity; income: number; weight: number }>;

/** Rolled apart from the character, from the most common to the rarest. */
export const VARIANTS = {
  NORMAL: { multiplier: 1, weight: 75 },
  GOLD: { multiplier: 2, weight: 14 },
  GEM: { multiplier: 4, weight: 7 },
  GALACTIC: { multiplier: 8, weight: 3 },
  INFINITE: { multiplier: 15, weight: 0.9 },
  LUCKY: { multiplier: 40, weight: 0.1 },
} as const;

/** HOURS: two hours of income. DOUBLE: x2 for a while. LUCKY_BOX: a sure character next. */
export const ITEMS = {
  HOURS: { weight: 24 },
  DOUBLE: { weight: 22 },
  LUCKY_BOX: { weight: 15 },
} as const;

/** `growth` multiplies the price at every level. */
export const UPGRADES = {
  slots: { price: 400_000, growth: 1.5, maxLevel: 40 },
  luck: { price: 800_000, growth: 1.7, maxLevel: 20 },
  income: { price: 600_000, growth: 1.6, maxLevel: 50 },
  storage: { price: 500_000, growth: 1.6, maxLevel: 16 },
  freeBox: { price: 1_000_000, growth: 1.8, maxLevel: 12 },
} as const;

export type Character = keyof typeof CHARACTERS;
export type Variant = keyof typeof VARIANTS;
export type Item = keyof typeof ITEMS;
export type Upgrade = keyof typeof UPGRADES;

/** Items kept in the backpack until used. */
export const BAG_ITEMS = ['DOUBLE', 'HOURS'] as const satisfies Item[];
export type BagItem = (typeof BAG_ITEMS)[number];

/** What happens to a character as it comes out of a box; see TycoonService.draw. */
export const AUTO_SELL_MODES = ['OFF', 'REPEATED', 'CHOSEN'] as const;
export type AutoSellMode = (typeof AUTO_SELL_MODES)[number];

export const HOUR_MS = 3_600_000;
export const DOUBLE_MS = 15 * 60_000;
export const HOURS_ITEM_SECONDS = 2 * 3600;
/** Fixed: it does not depend on the income. */
export const PAID_BOX_PRICE = 12_000;
/** How many paid boxes can be opened at once. */
export const BOX_BATCHES = [10, 100] as const;
export type BoxBatch = (typeof BOX_BATCHES)[number];
/** Selling characters alone must not pay for the boxes; see rules.spec.ts. */
export const SALE_SECONDS = 15 * 60;

/** Tapping: each tap advances the free box and pays 200 % of the income of a second. */
export const TAP_SKIP_MS = 60_000;
export const TAP_INCOME_SECONDS = 2;
export const TAPS_PER_SECOND = 5;
/** Also the most that can be sent at once: ten seconds of tapping. */
export const TAP_BURST = 50;

export const keysOf = <K extends string>(record: Record<K, unknown>) => Object.keys(record) as K[];
