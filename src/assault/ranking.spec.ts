import { leadersOf, scoresOf } from './ranking.js';

const battle = (attackerId: string, defenderId: string, won: boolean) => ({
  attackerId,
  defenderId,
  won,
});

describe('assault ranking', () => {
  it('gives 3 points for a win and 1 for a defence that holds', () => {
    const scores = scoresOf([
      battle('a', 'b', true),
      battle('b', 'a', false),
      battle('c', 'b', false),
    ]);
    expect(scores).toEqual([
      { id: 'a', points: 4, wins: 1, holds: 1 },
      { id: 'b', points: 1, wins: 0, holds: 1 },
      { id: 'c', points: 0, wins: 0, holds: 0 },
    ]);
    expect(leadersOf(scores).map(({ id }) => id)).toEqual(['a']);
  });

  it('prefers attacks won among equal points, and shares the first place on a tie', () => {
    const holds = Array.from({ length: 3 }, () => battle('c', 'b', false));
    expect(leadersOf(scoresOf([...holds, battle('a', 'c', true)])).map(({ id }) => id)).toEqual([
      'a',
    ]);
    const tied = scoresOf([battle('a', 'c', true), battle('b', 'c', true)]);
    expect(leadersOf(tied).map(({ id }) => id)).toEqual(['a', 'b']);
    expect(leadersOf([])).toEqual([]);
  });
});
