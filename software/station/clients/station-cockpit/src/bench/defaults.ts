import { modelByServos, modelLabel, MODELS, roleByVoltage, type BusRobotModel, type RobotModel, type Role } from './models.ts';
import type { BusFacts } from './facts.ts';
import type { Point } from './place.ts';

/**
 * What a station's buses are taken to be before anyone says otherwise: a
 * mechanical reading of what is on each bus. It is a starting point for a
 * person or an agent to correct, not an identification, and it says how sure
 * it is and why.
 */

export interface Guess {
  model: BusRobotModel | 'unknown';
  role: Role | null;
  /** High where every servo of the model answers now; low where the bus shows fewer than the model has, or shows no known model. */
  confidence: 'high' | 'low';
  /** In words, what the reading was made of. */
  because: string;
}

/**
 * What the bus is taken to be. The motors it has shown are remembered in
 * `seen`, because a bus does not always answer for every servo: one that
 * shows eight one moment and five the next is still the robot it showed most
 * of, and is read as that with less confidence.
 */
export function guessBus(bus: BusFacts, seen: ReadonlySet<number> = new Set()): Guess {
  const shown = new Set([...seen, ...bus.motors.map((motor) => motor.id)]);
  const voltage = bus.voltageDecivolts === null ? 'no voltage reading yet' : `${(bus.voltageDecivolts / 10).toFixed(1)} V`;
  const model = modelByServos(shown.size);
  if (model === null) {
    return { model: 'unknown', role: null, confidence: 'low', because: `${shown.size} servos match no robot the console knows; ${voltage}` };
  }
  const role: Role | null = model === 'lamp' ? 'standalone' : roleByVoltage(bus.voltageDecivolts);
  const whole = bus.motors.length === MODELS[model].servos;
  return {
    model,
    role,
    confidence: whole ? 'high' : 'low',
    because: whole ? `${bus.motors.length} servos on ${voltage}` : `${bus.motors.length} of ${MODELS[model].servos} servos answer, on ${voltage}`,
  };
}

/** "a" or "an", for the word that follows. */
export function article(word: string): string {
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}

/** A name for a thing nobody has named: what it is taken to be, and a number where there is more than one. */
export function defaultLabel(guess: { model: RobotModel | 'unknown' | 'none'; role: Role | null }, ofKind: number, index: number): string {
  if (guess.model === 'none') {
    return `Thing ${index + 1}`;
  }
  if (guess.model === 'unknown') {
    return `Arm ${index + 1}`;
  }
  const base = modelLabel(guess.model);
  if (guess.model === 'lamp' || guess.model.startsWith('dogzilla-')) {
    return ofKind > 1 ? `${base} ${index + 1}` : base;
  }
  const role = guess.role === 'leader' || guess.role === 'follower' ? ` ${guess.role}` : '';
  return ofKind > 1 ? `${base}${role} ${index + 1}` : `${base}${role}`;
}

/** The default bench: two rows of arms with the leaders in front and the lamp behind. An arm reaches about 35 cm, so nothing stands closer than that to its neighbour. */
export const BENCH = { pitch: 0.8, followers: -0.35, leaders: 0.35, behind: -0.8 } as const;

function row(kind: Role, depth: number, robots: ReadonlyArray<{ key: string; role: Role | null }>, into: Map<string, Point>): void {
  const inRow = robots.filter((robot) => (robot.role ?? 'follower') === kind);
  inRow.forEach((robot, index) => into.set(robot.key, { x: (index - (inRow.length - 1) / 2) * BENCH.pitch, y: 0, z: depth }));
}

/**
 * Where each robot stands on the floor until someone places it: followers in
 * a back row, leaders in a front row in the same left-to-right order, so each
 * leader stands before the follower it is taken to drive, and lamps behind
 * everything. A robot whose role is not known yet stands with the followers.
 * Every one is upright and faces the operator, as any place does that says
 * nothing of which way it faces.
 */
export function defaultPlacements(robots: ReadonlyArray<{ key: string; role: Role | null }>): Map<string, Point> {
  const places = new Map<string, Point>();
  row('standalone', BENCH.behind, robots, places);
  row('leader', BENCH.leaders, robots, places);
  row('follower', BENCH.followers, robots, places);
  return places;
}
