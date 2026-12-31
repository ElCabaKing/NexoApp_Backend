import { type Character, keysOf, type Variant, VARIANTS } from '../tycoon/catalog.js';

/** The rules of a fight. No chance is involved: the same teams always end the same way. */

export const TEAM_SIZE = 3;

/** Chosen so that every character wins about half of the fights; see fight.spec.ts. */
const BASE = {
  ECL: { hp: 92, attack: 24, speed: 7 },
  XX: { hp: 97, attack: 24, speed: 5 },
  BRYESTER: { hp: 102, attack: 22, speed: 1 },
  GHOST: { hp: 71, attack: 24, speed: 8 },
  EMAFAKE: { hp: 118, attack: 24, speed: 4 },
  LEINIUS: { hp: 106, attack: 25, speed: 3 },
  PACMIN: { hp: 95, attack: 23, speed: 6 },
  GOYO: { hp: 119, attack: 24, speed: 2 },
} as const satisfies Record<Character, Stats>;

const VARIANT_STEP = 0.02;
const CHARGE = 2;
const WAKE_UP = 3;
const REVENGE_DAMAGE = 20;
const WALL = 0.7;
const HEALING = 0.3;
const INSPIRATION = 5;

export interface Fighter {
  character: Character;
  variant: Variant;
}
export interface Stats {
  hp: number;
  attack: number;
  /** The faster of the two in front hits first; the attacker on a tie. */
  speed: number;
}
export type Side = 'attacker' | 'defender';

/** What happened, and who is in front with how much health afterwards. */
export interface Turn {
  by: Side;
  /** REVENGE: the last blow of who has just fallen. */
  kind: 'HIT' | 'DODGE' | 'SLEEP' | 'REVENGE';
  damage: number;
  heal: number;
  attacker: { index: number; hp: number };
  defender: { index: number; hp: number };
}

export function statsOf({ character, variant }: Fighter): Stats {
  const { hp, attack, speed } = BASE[character];
  const bonus = 1 + VARIANT_STEP * keysOf(VARIANTS).indexOf(variant);
  return { hp: Math.round(hp * bonus), attack: Math.round(attack * bonus), speed };
}

interface Body extends Stats {
  character: Character;
  maxHp: number;
  hits: number;
  rested: boolean;
  dodged: boolean;
}
interface Team {
  side: Side;
  bodies: Body[];
  index: number;
}

const teamOf = (side: Side, fighters: Fighter[]): Team => ({
  side,
  index: 0,
  bodies: fighters.map((fighter) => {
    const stats = statsOf(fighter);
    const { character } = fighter;
    return { ...stats, character, maxHp: stats.hp, hits: 0, rested: false, dodged: false };
  }),
});
const front = (team: Team): Body | undefined => team.bodies[team.index];

/** Those in front fight until one falls and the next one of the team comes in. */
export function fight(attackers: Fighter[], defenders: Fighter[]): { won: boolean; turns: Turn[] } {
  const attacker = teamOf('attacker', attackers);
  const defender = teamOf('defender', defenders);
  const turns: Turn[] = [];

  const record = (team: Team, kind: Turn['kind'], damage = 0, heal = 0) => {
    const at = ({ index, bodies }: Team) => ({ index, hp: bodies[index].hp });
    turns.push({
      by: team.side,
      kind,
      damage,
      heal,
      attacker: at(attacker),
      defender: at(defender),
    });
  };

  /** One blow of the front of `team`. */
  const strike = (team: Team, rival: Team) => {
    const striker = front(team)!;
    const target = front(rival)!;
    if (striker.character === 'GOYO' && !striker.rested) {
      striker.rested = true;
      return record(team, 'SLEEP');
    }
    const first = striker.hits++ === 0;
    if (target.character === 'GHOST' && !target.dodged) {
      target.dodged = true;
      return record(team, 'DODGE');
    }
    const damage = Math.min(target.hp, damageOf(striker, target, first));
    target.hp -= damage;
    const healed = striker.character === 'PACMIN' ? Math.round(damage * HEALING) : 0;
    const heal = Math.min(healed, striker.maxHp - striker.hp);
    striker.hp += heal;
    record(team, 'HIT', damage, heal);
    if (target.hp === 0 && target.character === 'XX') {
      const revenge = Math.min(striker.hp, REVENGE_DAMAGE);
      striker.hp -= revenge;
      record(rival, 'REVENGE', revenge);
    }
  };

  /** Whoever fell leaves the front. */
  const advance = (team: Team) => {
    const fallen = front(team)!;
    if (fallen.hp > 0) return;
    team.index++;
    const next = front(team);
    if (next && fallen.character === 'LEINIUS') next.attack += INSPIRATION;
  };

  while (front(attacker) && front(defender)) {
    const order =
      front(attacker)!.speed >= front(defender)!.speed
        ? [attacker, defender]
        : [defender, attacker];
    strike(order[0], order[1]);
    if (front(order[0])!.hp > 0 && front(order[1])!.hp > 0) strike(order[1], order[0]);
    advance(attacker);
    advance(defender);
  }
  // If the last two fall together, the defence holds.
  return { won: front(attacker) !== undefined, turns };
}

function damageOf(striker: Body, target: Body, first: boolean): number {
  let power = striker.attack;
  if (striker.character === 'EMAFAKE') power = Math.max(power, target.attack);
  if (first && striker.character === 'ECL') power *= CHARGE;
  if (first && striker.character === 'GOYO') power *= WAKE_UP;
  return Math.round(target.character === 'BRYESTER' ? power * WALL : power);
}
