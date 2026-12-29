import type { TycoonDiscovery, TycoonPlayer, TycoonUnit } from '../generated/prisma/client.js';
import { type BadgeChoice, type BadgeLevel, earnedBadges, shownBadge } from './badges.js';
import {
  type AutoSellMode,
  type BagItem,
  BOX_BATCHES,
  type Character,
  type Item,
  keysOf,
  PAID_BOX_PRICE,
  TAP_INCOME_SECONDS,
  TAP_SKIP_MS,
  TAPS_PER_SECOND,
  UPGRADES,
  type Upgrade,
  type Variant,
  VARIANTS,
} from './catalog.js';
import {
  accruedBetween,
  type Copy,
  copyIncome,
  dropOdds,
  incomeRate,
  jackpotChance,
  saleValue,
  storageMs,
  UNITS_PER_COIN,
  UPGRADE_VALUE,
  upgradePrice,
  variantOdds,
} from './rules.js';

export type Player = TycoonPlayer & { units: TycoonUnit[]; discoveries: TycoonDiscovery[] };

export type Reward =
  | { kind: 'item'; key: Item }
  | {
      kind: 'character';
      key: Character;
      variant: Variant;
      isNew: boolean;
      income: number;
      /** Null if it was sold at once, for `sold` coins. */
      unitId: string | null;
      sold: number | null;
      unlocked: BadgeLevel | null;
    };

/** The columns hold keys of the catalog; only this module writes them. */
export const asCopy = ({ character, variant }: { character: string; variant: string }): Copy => ({
  character: character as Character,
  variant: variant as Variant,
});

export const versionOf = ({ character, variant }: { character: string; variant: string }) =>
  `${character}:${variant}`;

export const badgeOf = (player: Pick<Player, 'badge' | 'discoveries'>) =>
  shownBadge(player.discoveries, player.badge as BadgeChoice);

export const LEVEL_COLUMN = {
  slots: 'slotsLevel',
  luck: 'luckLevel',
  income: 'incomeLevel',
  storage: 'storageLevel',
  freeBox: 'freeBoxLevel',
} as const satisfies Record<Upgrade, keyof TycoonPlayer>;

export const playerRate = (player: Player) =>
  incomeRate(player.units.map(asCopy), player.incomeLevel);

export const slotsOf = (player: TycoonPlayer) => UPGRADE_VALUE.slots(player.slotsLevel);

export const storageFullAt = (player: TycoonPlayer) =>
  player.collectedAt.getTime() + storageMs(player.storageLevel);

/** Income waiting to be collected at `now`, in 1/100,000 coin. */
export const accruedAt = (player: Player, now: Date): bigint =>
  player.accrued +
  accruedBetween({
    rate: playerRate(player),
    from: player.settledAt.getTime(),
    to: now.getTime(),
    fullAt: storageFullAt(player),
    doubleUntil: player.doubleUntil?.getTime() ?? 0,
  });

/** Coin totals stay far below 2^53, so plain numbers are exact here. */
export function toStateView(player: Player, now: Date) {
  const rate = playerRate(player);
  return {
    revision: player.revision,
    now,
    coins: Number(player.coins),
    /** Per second, without x2. */
    incomePerSecond: rate,
    accrued: Number(accruedAt(player, now) / UNITS_PER_COIN),
    storageFullAt: new Date(storageFullAt(player)),
    doubleUntil: player.doubleUntil,
    freeBoxAt: player.freeBoxAt,
    paidBoxPrice: PAID_BOX_PRICE,
    /** The smallest one, for pages published before there were several. */
    boxBatch: BOX_BATCHES[0],
    boxBatches: BOX_BATCHES,
    /** What one tap gives, without x2, and how many count. */
    tap: { coins: rate * TAP_INCOME_SECONDS, skipMs: TAP_SKIP_MS, perSecond: TAPS_PER_SECOND },
    guaranteed: player.guaranteed,
    slots: { used: player.units.length, total: slotsOf(player) },
    bag: { DOUBLE: player.doubleItems, HOURS: player.hoursItems } satisfies Record<BagItem, number>,
    units: player.units.map((unit) => ({
      id: unit.id,
      ...asCopy(unit),
      income: copyIncome(asCopy(unit), player.incomeLevel),
      saleValue: saleValue(asCopy(unit)),
    })),
    upgrades: keysOf(UPGRADES).map((key) => {
      const level = player[LEVEL_COLUMN[key]];
      const price = upgradePrice(key, level);
      return {
        key,
        level,
        price,
        value: UPGRADE_VALUE[key](level),
        nextValue: price === null ? null : UPGRADE_VALUE[key](level + 1),
      };
    }),
    discovered: player.discoveries.map(versionOf),
    badges: {
      shown: badgeOf(player)?.key ?? null,
      earned: earnedBadges(player.discoveries),
    },
    autoSell: {
      mode: player.autoSell as AutoSellMode,
      versions: player.discoveries.filter(({ autoSell }) => autoSell).map(versionOf),
    },
    odds: {
      drops: dropOdds(player.luckLevel, player.guaranteed),
      variants: variantOdds(player.luckLevel).map((entry) => ({
        ...entry,
        multiplier: VARIANTS[entry.key].multiplier,
      })),
      jackpot: jackpotChance(player.luckLevel, player.guaranteed),
    },
  };
}

export type StateView = ReturnType<typeof toStateView>;
