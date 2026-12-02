/**
 * The bench as an agent is told of it: what the station has, what each thing
 * is taken to be and why, and what was said about any of it instead. Every
 * fact says where it came from, so that an agent knows what it may correct:
 * the defaults are the console's mechanical reading of the buses, and nothing
 * more. What a bench *is*, which arms stand on it and where, is for an agent
 * to say, through `bench.apply`.
 */

import type { ResolvedBench, ResolvedCamera, ResolvedRobot } from '../bench/document.ts';
import { streamOf, type CameraStream } from '../bench/facts.ts';
import type { Place } from '../bench/place.ts';
import { partsOf, unshown, type MaterialsSaid } from '../bench/materials.ts';
import type { DrawnStyle } from '../../shared/materials.ts';

/** A robot on the bench, as an agent sees it. */
export interface RobotForAgent {
  key: string;
  label: string;
  model: string;
  role: string | null;
  /**
   * Where it is and which way it is turned, whole, as it is drawn: what it is
   * on, `at` in metres in that frame, where its top points (`up`) and where it
   * faces (`front`). Written back as it is read, changed where it should be.
   */
  place: Place;
  /** True where the console does not show it. */
  hidden: boolean;
  /**
   * What its parts are made of, as said: a material for each of `parts`, and
   * for the parts of any of `links`. Empty where nothing is said, and it is
   * drawn in the theme's: the words say what each part is drawn in.
   */
  materials: MaterialsSaid;
  /** The parts a material may be said for. */
  parts: string[];
  /** Which motor drives each joint, in the order of the robot's description. */
  jointMotors: number[];
  /** The motors the bus has shown, and where each is: its position as the servo reports it, between its limits. */
  motors: { id: number; position: number | null; range: [number, number]; voltageDecivolts: number | null }[];
  /** How sure the console is of the model: high where every servo of it answers. */
  confidence: 'high' | 'low';
  /** What the reading was made of, in words. */
  because: string;
  /** Where each fact came from: the station, the console's default, or what someone said. */
  origins: { model: string; role: string; label: string; place: string; materials: string };
  /**
   * The links of its description, from the base outwards: what a thing may be
   * placed on, to move with it (`place.link`). Empty where the console has no
   * description of it.
   */
  links: string[];
}

export interface CameraForAgent {
  key: string;
  label: string;
  /** What it records, told by its queue: pictures of light (`video`), which are placed as a `camera`, or heat (`thermal`), placed as a `thermal`. */
  /** What it records: light, or heat; null where its stream is of a kind no component shows. */
  stream: CameraStream | null;
  /** Where it is and which way it looks, as a robot's place says it: its lens at `at`, looking along `front`. Null for a camera nothing places: shown live, and not on the bench. */
  place: Place | null;
  hidden: boolean;
  /** What it is made of, as said: its body, drawn flat in its colour, which is also the dot before its name on its picture. */
  materials: MaterialsSaid;
  parts: string[];
  /** Where each fact came from: the station, the console's default, or what someone said. */
  origins: { label: string; place: string; materials: string };
}

export interface BenchForAgent {
  /** The bench in words: what there is, and what was assumed. */
  words: string;
  robots: RobotForAgent[];
  cameras: CameraForAgent[];
  /** Which robot drives which, as a leader does the arm that follows it. */
  links: { from: string; to: string }[];
  notes: { level: string; about: string; text: string }[];
  /** What was wrong in the configuration kept for this bench, where any of it was. */
  problems: string[];
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * The bench as an agent is told of it. `drawn` is the style the bench is
 * drawn in, where the console knows it: what a thing is said to be made of
 * that the style does not show is said, in the notes and the words, so that
 * an agent which sees no change knows why.
 */
export function benchForAgent(resolved: ResolvedBench, words: string, problems: readonly string[], canUndo: boolean, canRedo: boolean, drawn: DrawnStyle | null = null): BenchForAgent {
  const hidden: { level: string; about: string; text: string }[] = [];
  if (drawn) {
    for (const [thing, all] of [
      ['robot', resolved.robots],
      ['camera', resolved.cameras],
    ] as const) {
      for (const each of all) {
        const fields = unshown(each.materials, thing, drawn);
        if (fields.length > 0) {
          const why = thing === 'camera' ? 'a camera is drawn flat, in its colour' : `the bench is drawn ${drawn}`;
          hidden.push({ level: 'info', about: each.key, text: `${each.label}'s materials say ${fields.join(', ')}, which is not shown: ${why}` });
        }
      }
    }
  }
  return {
    words: hidden.length > 0 ? `${words}\n\nNot shown:\n${hidden.map((note) => `- ${note.text}`).join('\n')}` : words,
    robots: resolved.robots.map((robot: ResolvedRobot) => ({
      key: robot.key,
      label: robot.label,
      model: robot.model,
      role: robot.role,
      place: robot.place,
      hidden: robot.hidden,
      materials: robot.materials,
      parts: [...partsOf('robot')],
      jointMotors: robot.jointMotors,
      motors: robot.bus.motors.map((motor) => ({
        id: motor.id,
        position: motor.live ? motor.live.position : null,
        range: [motor.range.min, motor.range.max],
        voltageDecivolts: motor.live ? motor.live.voltageDecivolts : null,
      })),
      confidence: robot.confidence,
      because: robot.because,
      origins: { model: robot.origins.model, role: robot.origins.role, label: robot.origins.label, place: robot.origins.place, materials: robot.origins.materials },
      links: robot.device ? [...robot.device.links] : [],
    })),
    cameras: resolved.cameras.map((camera: ResolvedCamera) => ({
      key: camera.key,
      label: camera.label,
      stream: streamOf(camera.camera),
      place: camera.place,
      hidden: camera.hidden,
      materials: camera.materials,
      parts: [...partsOf('camera')],
      origins: { label: camera.origins.label, place: camera.origins.place, materials: camera.origins.materials },
    })),
    links: resolved.links.map((link) => ({ from: link.from, to: link.to })),
    notes: [...resolved.notes.map((note) => ({ level: note.level, about: note.about, text: note.text })), ...hidden],
    problems: [...problems],
    canUndo,
    canRedo,
  };
}
