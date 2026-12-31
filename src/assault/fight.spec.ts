import { type Character, CHARACTERS, keysOf } from '../tycoon/catalog.js';
import { fight, type Fighter, statsOf } from './fight.js';

const team = (...characters: Character[]): Fighter[] =>
  characters.map((character) => ({ character, variant: 'NORMAL' }));
const ALL = keysOf(CHARACTERS);
const TEAMS = ALL.flatMap((a) =>
  ALL.flatMap((b) => ALL.map((c) => [a, b, c]).filter((t) => new Set(t).size === 3)),
);

describe('assault fights', () => {
  it('always give the same result, and end with one side down', () => {
    const run = () => fight(team('ECL', 'GHOST', 'GOYO'), team('XX', 'PACMIN', 'LEINIUS'));
    expect(run()).toEqual(run());
    const { won, turns } = run();
    const last = turns.at(-1)!;
    expect((won ? last.defender : last.attacker).hp).toBe(0);
  });

  it('let the faster one start, and the attacker on a tie', () => {
    expect(fight(team('GHOST'), team('BRYESTER')).turns[0].by).toBe('attacker');
    expect(fight(team('BRYESTER'), team('GHOST')).turns[0].by).toBe('defender');
    expect(fight(team('XX'), team('XX')).turns[0].by).toBe('attacker');
  });

  it('give each character its ability', () => {
    const attack = (character: Character) => statsOf({ character, variant: 'NORMAL' }).attack;
    const by = (character: Character, rival: Character) =>
      fight(team(character), team(rival)).turns.filter((turn) => turn.by === 'attacker');

    const ecl = by('ECL', 'LEINIUS').map(({ damage }) => damage);
    expect(ecl.slice(0, 2)).toEqual([2 * attack('ECL'), attack('ECL')]);
    expect(by('ECL', 'GHOST')[0]).toMatchObject({ kind: 'DODGE', damage: 0 });
    expect(by('LEINIUS', 'BRYESTER')[0].damage).toBeLessThan(attack('LEINIUS'));
    expect(by('EMAFAKE', 'ECL')[0].damage).toBe(Math.max(attack('EMAFAKE'), attack('ECL')));
    expect(by('GOYO', 'BRYESTER')[0]).toMatchObject({ kind: 'SLEEP', damage: 0 });
    const goyo = by('GOYO', 'LEINIUS').filter(({ kind }) => kind === 'HIT');
    expect(goyo[0].damage).toBe(3 * attack('GOYO'));

    const pacmin = fight(team('PACMIN'), team('LEINIUS')).turns;
    expect(pacmin.some(({ by, heal }) => by === 'attacker' && heal > 0)).toBe(true);
    const revenge = fight(team('LEINIUS', 'ECL', 'GOYO'), team('XX')).turns.at(-1)!;
    expect(revenge).toMatchObject({ by: 'defender', kind: 'REVENGE' });
  });

  it('strengthen who comes after LEINIUS', () => {
    // The strongest hit: others may only take what health was left.
    const strongest = (first: Character) =>
      Math.max(
        ...fight(team(first, 'BRYESTER'), team('GOYO', 'PACMIN', 'ECL'))
          .turns.filter(({ by, attacker }) => by === 'attacker' && attacker.index === 1)
          .map(({ damage }) => damage),
      );
    expect(strongest('LEINIUS')).toBeGreaterThan(strongest('ECL'));
  });

  it('make variants a small advantage', () => {
    const normal = statsOf({ character: 'ECL', variant: 'NORMAL' });
    const lucky = statsOf({ character: 'ECL', variant: 'LUCKY' });
    expect(lucky.hp).toBe(Math.round(normal.hp * 1.1));
    expect(lucky.speed).toBe(normal.speed);
  });

  it('are balanced: no character decides alone, and every defence can be beaten', () => {
    const wins = new Map(ALL.map((character) => [character, 0]));
    const games = new Map(ALL.map((character) => [character, 0]));
    const add = (map: Map<Character, number>, by: Character[]) =>
      by.forEach((character) => map.set(character, map.get(character)! + 1));
    for (const defenders of TEAMS) {
      let beaten = 0;
      for (const attackers of TEAMS) {
        const { won } = fight(team(...attackers), team(...defenders));
        if (won) beaten++;
        add(wins, won ? attackers : defenders);
        add(games, attackers);
        add(games, defenders);
      }
      expect(beaten / TEAMS.length, defenders.join()).toBeGreaterThan(0.2);
    }
    for (const character of ALL) {
      const rate = wins.get(character)! / games.get(character)!;
      expect(rate, character).toBeGreaterThan(0.45);
      expect(rate, character).toBeLessThan(0.55);
    }
  }, 30_000);
});
