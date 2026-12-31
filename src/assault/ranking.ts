export const WIN_POINTS = 3;
export const HOLD_POINTS = 1;

export interface Result {
  attackerId: string;
  defenderId: string;
  won: boolean;
}
export interface Score {
  id: string;
  points: number;
  /** Attacks won. */
  wins: number;
  /** Defences that held. */
  holds: number;
}

/** The best first. Everybody who fought is there, even without points. */
export function scoresOf(battles: Result[]): Score[] {
  const scores = new Map<string, Score>();
  const of = (id: string) => {
    const score = scores.get(id) ?? { id, points: 0, wins: 0, holds: 0 };
    scores.set(id, score);
    return score;
  };
  for (const { attackerId, defenderId, won } of battles) {
    const attacker = of(attackerId);
    const defender = of(defenderId);
    if (won) {
      attacker.wins++;
      attacker.points += WIN_POINTS;
    } else {
      defender.holds++;
      defender.points += HOLD_POINTS;
    }
  }
  return [...scores.values()].sort((a, b) => b.points - a.points || b.wins - a.wins);
}

/** Whoever leads; several if they are tied. */
export const leadersOf = (scores: Score[]): Score[] =>
  scores.filter(({ points, wins }) => points === scores[0].points && wins === scores[0].wins);
