import { dayStart, nextDay, weekStart } from './calendar.js';

describe('assault calendar', () => {
  it('changes the day at midnight in Ecuador', () => {
    const late = new Date('2026-12-31T04:59:59Z');
    expect(dayStart(late)).toEqual(new Date('2026-12-30T05:00:00Z'));
    expect(nextDay(late)).toEqual(new Date('2026-12-31T05:00:00Z'));
    expect(dayStart(nextDay(late))).toEqual(nextDay(late));
  });

  it('starts the week on Monday', () => {
    // 2026-12-28 is a Monday.
    expect(weekStart(new Date('2026-12-30T12:00:00Z'))).toEqual(new Date('2026-12-28T05:00:00Z'));
    expect(weekStart(new Date('2026-12-28T04:59:00Z'))).toEqual(new Date('2026-12-21T05:00:00Z'));
    expect(weekStart(new Date('2026-12-30T12:00:00Z'), 1)).toEqual(
      new Date('2026-12-21T05:00:00Z'),
    );
  });
});
