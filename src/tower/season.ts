import { weekStart } from '../clock/calendar.js';
import { SEASON_WEEKS } from './engine/content.js';
import { seasonOf } from './engine/run.js';

const WEEK_MS = 7 * 24 * 3_600_000;
/** The Monday of the first season, at midnight in Ecuador. */
const FIRST_WEEK = Date.parse('2026-12-28T05:00:00Z');

export const weekOf = (now: Date) => Math.round((weekStart(now).getTime() - FIRST_WEEK) / WEEK_MS);

/**
 * The season in which the upgrade of a week is used: the same one, or the next
 * after the last boss.
 */
export const seasonServed = (week: number) => seasonOf(week + 1);

/** The weeks whose upgrades are used, or won, during the season of `week`. */
export function weeksThatMatter(week: number) {
  const first = seasonOf(week) * SEASON_WEEKS;
  return { gte: first - 1, lt: first + SEASON_WEEKS };
}
