import { type Character, CHARACTERS, keysOf, type Variant, VARIANTS } from './catalog.js';

/** FRAME: every version but the lucky one. MASTER: all of them. LEGEND: the whole collection. */
export type BadgeLevel = 'FRAME' | 'MASTER' | 'LEGEND';
export const BADGE_KEYS = [...keysOf(CHARACTERS), 'LEGEND'] as const;
export type BadgeKey = (typeof BADGE_KEYS)[number];
export interface Badge {
  key: BadgeKey;
  level: BadgeLevel;
}
/** What the player asked to show; null shows the best one. */
export type BadgeChoice = BadgeKey | 'NONE' | null;

type Found = { character: string; variant: string }[];

function levelOf(discoveries: Found, character: Character): BadgeLevel | null {
  const found = new Set(
    discoveries.filter((one) => one.character === character).map(({ variant }) => variant),
  );
  const has = (variant: Variant) => found.has(variant);
  if (!keysOf(VARIANTS).every((variant) => variant === 'LUCKY' || has(variant))) return null;
  return has('LUCKY') ? 'MASTER' : 'FRAME';
}

/** The best first; among equals, the rarest character. */
export function earnedBadges(discoveries: Found): Badge[] {
  const badges = keysOf(CHARACTERS)
    .toReversed()
    .flatMap((key) => {
      const level = levelOf(discoveries, key);
      return level ? [{ key, level }] : [];
    });
  const masters = badges.filter(({ level }) => level === 'MASTER');
  const legend: Badge[] =
    masters.length === keysOf(CHARACTERS).length ? [{ key: 'LEGEND', level: 'LEGEND' }] : [];
  return [...legend, ...masters, ...badges.filter(({ level }) => level === 'FRAME')];
}

export function shownBadge(discoveries: Found, choice: BadgeChoice): Badge | null {
  const earned = earnedBadges(discoveries);
  return (choice === null ? earned[0] : earned.find(({ key }) => key === choice)) ?? null;
}

/** What the discovery just added has unlocked. */
export function unlockedBy(discoveries: Found, character: Character): BadgeLevel | null {
  const before = levelOf(discoveries.slice(0, -1), character);
  const after = levelOf(discoveries, character);
  if (after === before) return null;
  return earnedBadges(discoveries)[0]?.key === 'LEGEND' ? 'LEGEND' : after;
}
