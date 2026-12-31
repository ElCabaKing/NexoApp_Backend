const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Days and weeks start at midnight in Ecuador, which has no daylight saving time. */
const MIDNIGHT_MS = 5 * HOUR_MS;
/** 1970-01-05, the first Monday. */
const MONDAY_MS = 4 * DAY_MS;

const startOf = (now: Date, length: number, origin: number) =>
  new Date(Math.floor((now.getTime() - origin) / length) * length + origin);

export const dayStart = (now: Date) => startOf(now, DAY_MS, MIDNIGHT_MS);
export const nextDay = (now: Date) => new Date(dayStart(now).getTime() + DAY_MS);
/** Monday of this week, or of `ago` weeks before. */
export const weekStart = (now: Date, ago = 0) =>
  new Date(startOf(now, 7 * DAY_MS, MONDAY_MS + MIDNIGHT_MS).getTime() - ago * 7 * DAY_MS);
