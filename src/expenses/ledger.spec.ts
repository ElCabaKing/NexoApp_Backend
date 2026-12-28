import { debtsOf, splitCents } from './ledger.js';

describe('ledger', () => {
  it('splits every cent, the leftover ones first', () => {
    expect(splitCents(1000, 3)).toEqual([334, 333, 333]);
    expect(splitCents(4650, 8).reduce((sum, cents) => sum + cents, 0)).toBe(4650);
    expect(splitCents(1, 2)).toEqual([1, 0]);
  });

  it('settles everybody with few payments', () => {
    const balances = new Map([
      ['a', 500],
      ['b', -200],
      ['c', -300],
      ['d', 0],
    ]);
    expect(debtsOf(balances)).toEqual([
      { fromId: 'c', toId: 'a', cents: 300 },
      { fromId: 'b', toId: 'a', cents: 200 },
    ]);
    expect(debtsOf(new Map())).toEqual([]);
  });

  it('gives the same answer whatever the order of the people', () => {
    const entries: [string, number][] = [
      ['a', 100],
      ['b', 100],
      ['c', -100],
      ['d', -100],
    ];
    expect(debtsOf(new Map(entries))).toEqual(debtsOf(new Map([...entries].reverse())));
  });
});
