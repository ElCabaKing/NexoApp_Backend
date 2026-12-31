import { seasonServed, weekOf, weeksThatMatter } from './season.js';

describe('tower seasons', () => {
  it('count weeks from Monday 2026-12-28 in Ecuador', () => {
    expect(weekOf(new Date('2026-12-28T05:00:00Z'))).toBe(0);
    expect(weekOf(new Date('2027-01-04T04:59:59Z'))).toBe(0);
    expect(weekOf(new Date('2027-01-04T05:00:00Z'))).toBe(1);
    expect(weekOf(new Date('2027-01-25T12:00:00Z'))).toBe(4);
  });

  it('use the upgrade of the last boss in the next season', () => {
    expect([0, 1, 2, 3, 4].map(seasonServed)).toEqual([0, 0, 0, 1, 1]);
    expect(weeksThatMatter(5)).toEqual({ gte: 3, lt: 8 });
  });
});
