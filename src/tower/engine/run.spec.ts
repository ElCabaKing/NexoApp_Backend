import { BOONS, type Character, EVENTS, FLOORS, FOES, HEROES, keysOf, WEEKS } from './content.js';
import {
  attackDamage,
  boonOffer,
  decide,
  IllegalAction,
  isOver,
  newRun,
  replay,
  type Run,
  scoreOf,
  seasonOf,
  seasonWeek,
  type Setup,
  threat,
  towerOf,
} from './run.js';

const setup = (over: Partial<Setup> = {}): Setup => ({
  week: 0,
  seed: 7,
  team: (['ECL', 'BRYESTER', 'GOYO'] as const).map((character) => ({
    character,
    variant: 'NORMAL',
  })),
  boons: [],
  ...over,
});

/** Something always possible: enough to walk through every kind of room. */
function simple(run: Run): string {
  switch (run.phase) {
    case 'PATH':
      return `path:${run.turns % towerOf(run.setup.week)[run.floor].length}`;
    case 'FIGHT':
      return `attack:${run.foes.findIndex(({ hp }) => hp > 0)}`;
    case 'REWARD':
      return run.offers.length > 0 ? 'take:0' : 'skip';
    case 'SHOP':
      return 'leave';
    case 'REST':
      return 'heal';
    default:
      return 'choose:0';
  }
}
function play(start: Setup): { run: Run; decisions: string[] } {
  const run = newRun(start);
  const decisions: string[] = [];
  while (!isOver(run)) {
    let decision = simple(run);
    if (run.phase === 'EVENT' && run.gold < 30) decision = 'choose:1';
    decide(run, decision);
    decisions.push(decision);
  }
  return { run, decisions };
}
/** In front of the given foes, with the given belongings. */
function fighting(foes: Run['foes'][number]['key'][], front: Character, over: Partial<Run> = {}) {
  const team = [front, 'ECL', 'XX', 'PACMIN']
    .filter((one, index, all) => all.indexOf(one) === index)
    .slice(0, 3) as Character[];
  const run = newRun(setup({ team: team.map((character) => ({ character, variant: 'NORMAL' })) }));
  Object.assign(run, over);
  run.floor = FLOORS - 1;
  decide(run, 'path:0');
  const [model] = run.foes;
  run.foes = foes.map((key) => ({
    ...model,
    key,
    hp: 500,
    maxHp: 500,
    attack: 10,
    move: 'ATTACK',
  }));
  return run;
}

describe('the dark tower', () => {
  it('has a boss each week, Morgoth with Ungoliant on the fourth, and then again', () => {
    const boss = (week: number) => towerOf(week).at(-1);
    expect([0, 1, 2, 3, 4].map(boss)).toEqual(
      [['BALROG'], ['WITCH_KING'], ['SAURON'], ['MORGOTH', 'UNGOLIANT'], ['BALROG']].map((foes) => [
        { kind: 'BOSS', foes },
      ]),
    );
    expect([3, 4, 7].map(seasonOf)).toEqual([0, 1, 1]);
    expect([3, 4, 7].map(seasonWeek)).toEqual([3, 0, 3]);
  });

  it('is the same for everybody during a week, always with a way to fight', () => {
    for (let week = 0; week < 60; week++) {
      const tower = towerOf(week);
      expect(towerOf(week)).toEqual(tower);
      expect(tower).toHaveLength(FLOORS);
      expect(tower.at(-2)!.map(({ kind }) => kind)).toEqual(['REST', 'SHOP']);
      for (const paths of tower.slice(0, -2)) {
        expect(paths.length).toBeGreaterThanOrEqual(2);
        expect(paths[0].kind).toBe('FIGHT');
      }
      const events = tower.flat().flatMap((node) => (node.kind === 'EVENT' ? [node.event] : []));
      expect(new Set(events).size).toBe(events.length);
    }
  });

  it('gives the same result for the same decisions', () => {
    for (let seed = 0; seed < 40; seed++) {
      const start = setup({ seed, week: seed % 4, boons: seed % 3 ? [] : [...BOONS] });
      const { run, decisions } = play(start);
      // As it travels to the server.
      const sent = JSON.parse(JSON.stringify({ start, decisions })) as {
        start: Setup;
        decisions: string[];
      };
      expect(replay(sent.start, sent.decisions)).toEqual(run);
    }
  });

  it('refuses what is not possible', () => {
    const wrong = ['attack:0', 'path:9', 'path:-1', 'path:x', 'path:0.5', '', 'constructor'];
    for (const decision of wrong) {
      expect(() => decide(newRun(setup()), decision), decision).toThrow(IllegalAction);
    }
    const run = fighting(['WARG'], 'ECL');
    for (const decision of ['skill:0', 'swap:0', 'swap:7', 'attack:3', 'take:0', 'guard:x']) {
      expect(() => decide(structuredClone(run), decision), decision).toThrow(IllegalAction);
    }
    const over = play(setup()).run;
    expect(() => decide(over, 'path:0')).toThrow(IllegalAction);
  });

  it('announces exactly what a foe will do', () => {
    const run = fighting(['WARG'], 'ECL');
    const { hp } = run.heroes[0];
    const announced = threat(run, run.foes[0]);
    const damage = attackDamage(run, 0);
    decide(run, 'attack:0');
    expect(run.heroes[0].hp).toBe(hp - announced);
    expect(run.foes[0].hp).toBe(500 - damage);
  });

  it('protects who guards, and gives valour', () => {
    const run = fighting(['WARG'], 'ECL');
    const { hp } = run.heroes[0];
    decide(run, 'guard');
    expect(hp - run.heroes[0].hp).toBeLessThan(threat(run, { ...run.foes[0], move: 'ATTACK' }));
    expect(run.valor).toBe(3);
  });

  it('gives every character a skill of its own', () => {
    for (const character of keysOf(HEROES)) {
      const run = fighting(['WARG'], character, {});
      run.valor = 3;
      run.heroes[0].hp -= 30;
      const plain = attackDamage(run, 0);
      decide(run, 'skill:0');
      expect(run.valor, character).toBe(1);
      const dealt = 500 - run.foes[0].hp;
      if (character === 'GOYO') {
        expect(dealt).toBe(0);
        expect(attackDamage(run, 0)).toBeGreaterThan(3 * plain);
      } else {
        expect(dealt, character).toBeGreaterThan(plain);
      }
    }
  });

  it('weakens blows on the Witch-king, but not skills', () => {
    const usual = attackDamage(fighting(['WARG'], 'ECL'), 0);
    expect(attackDamage(fighting(['WITCH_KING'], 'ECL'), 0)).toBeLessThan(usual);
    const by = (foe: 'WARG' | 'WITCH_KING') => {
      const run = fighting([foe], 'ECL');
      run.valor = 3;
      decide(run, 'skill:0');
      return run.foes[0].hp;
    };
    expect(by('WITCH_KING')).toBe(by('WARG'));
  });

  it('lets Sauron rise once', () => {
    const run = fighting(['SAURON'], 'ECL');
    run.foes[0].hp = 1;
    decide(run, 'attack:0');
    expect(run.happened).toContainEqual({ kind: 'RETURN', index: 0 });
    expect(run.phase).toBe('FIGHT');
    run.foes[0].hp = 1;
    decide(run, 'attack:0');
    expect(run.phase).toBe('WON');
  });

  it('enrages Morgoth when Ungoliant falls', () => {
    const run = fighting(['MORGOTH', 'UNGOLIANT'], 'ECL');
    run.foes[1].hp = 1;
    decide(run, 'attack:1');
    expect(run.foes[0].raging).toBe(true);
    expect(run.phase).toBe('FIGHT');
  });

  it('ends every fight: the shadow grows', () => {
    const run = fighting(['WARG'], 'BRYESTER');
    for (let turn = 0; turn < 200 && !isOver(run); turn++) decide(run, 'guard');
    expect(run.phase).toBe('LOST');
  });

  it('sends the eagles once', () => {
    const run = fighting(['WARG'], 'ECL');
    run.setup.boons = ['EAGLES'];
    run.heroes[0].hp = 1;
    decide(run, 'attack:0');
    expect(run.heroes[0].hp).toBeGreaterThan(1);
    run.heroes[0].hp = 1;
    decide(run, 'attack:0');
    expect(run.heroes[0].hp).toBe(0);
    expect(run.front).toBe(1);
  });

  it('never kills in an event, nor spends gold that is not there', () => {
    for (const event of keysOf(EVENTS)) {
      EVENTS[event].forEach((_, index) => {
        const run = newRun(setup());
        run.phase = 'EVENT';
        run.node = { kind: 'EVENT', event };
        run.gold = 30;
        run.heroes.forEach((hero) => (hero.hp = 1));
        decide(run, `choose:${index}`);
        expect(run.heroes.every(({ hp }) => hp >= 1)).toBe(true);
        expect(run.gold).toBeGreaterThanOrEqual(0);
        expect(run.floor).toBe(1);
      });
    }
  });

  it('is worth more the higher, and most with the boss beaten', () => {
    const run = newRun(setup());
    expect(scoreOf(run)).toBe(0);
    run.floor = 9;
    run.elites = 2;
    const climbed = scoreOf(run);
    expect(climbed).toBe(1050);
    run.floor = 10;
    run.phase = 'WON';
    expect(scoreOf(run)).toBeGreaterThan(climbed + 1000);
  });

  it('offers three upgrades, never one already owned', () => {
    const first = boonOffer(0, []);
    expect(new Set(first).size).toBe(3);
    expect(boonOffer(0, [])).toEqual(first);
    expect(boonOffer(0, [first[0]])).not.toContain(first[0]);
  });

  it('gets harder every week', () => {
    const strengths = WEEKS.map(({ strength }) => strength);
    expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
    expect(new Set(strengths).size).toBe(4);
    expect(
      WEEKS.flatMap(({ common, elite, boss }) => [...common, ...elite, ...boss]).sort(),
    ).toEqual(keysOf(FOES).sort());
  });
});
