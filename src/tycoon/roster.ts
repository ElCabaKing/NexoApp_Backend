import { type Character, CHARACTERS, keysOf, type Variant, VARIANTS } from './catalog.js';

type Found = { userId: string; character: string; variant: string };
export const FOUND = { userId: true, character: true, variant: true } as const;

/** Every character somebody ever obtained, in their best version. For the other games. */
export function rosterOf(
  userId: string,
  discoveries: Found[],
): Map<Character, { character: Character; variant: Variant }> {
  const mine = new Set(
    discoveries
      .filter((found) => found.userId === userId)
      .map(({ character, variant }) => `${character}:${variant}`),
  );
  const best = (character: Character): Variant | undefined =>
    keysOf(VARIANTS).findLast((variant) => mine.has(`${character}:${variant}`));
  return new Map(
    keysOf(CHARACTERS).flatMap((character) => {
      const variant = best(character);
      return variant ? [[character, { character, variant }] as const] : [];
    }),
  );
}
