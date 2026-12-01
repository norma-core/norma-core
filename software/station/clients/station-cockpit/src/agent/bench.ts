/**
 * The bench as an agent is told of it: what the station has, what each thing
 * is taken to be and why, and what was said about any of it instead. Every
 * fact says where it came from, so that an agent knows what it may correct:
 * the defaults are the console's mechanical reading of the buses, and nothing
 * more. What a bench *is*, which arms stand on it and where, is for an agent
 * to say, through `bench.apply`.
 */

import type { CameraPlace, ResolvedBench, ResolvedCamera, ResolvedMount, ResolvedRobot } from '../bench/document.ts';
import { streamOf, type CameraStream } from '../bench/facts.ts';

/** A robot on the bench, as an agent sees it. */
export interface RobotForAgent {
  key: string;
  label: string;
  model: string;
  role: string | null;
  /** Where it stands, in metres: right and towards the operator from the bench's middle, and how far round it faces. */
  place: { x: number; z: number; yaw: number };
  /** True where the console does not show it. */
  hidden: boolean;
  /** Which motor drives each joint, in the order of the robot's description. */
  jointMotors: number[];
  /** The motors the bus has shown, and where each is: its position as the servo reports it, between its limits. */
  motors: { id: number; position: number | null; range: [number, number]; voltageDecivolts: number | null }[];
  /** How sure the console is of the model: high where every servo of it answers. */
  confidence: 'high' | 'low';
  /** What the reading was made of, in words. */
  because: string;
  /** Where each fact came from: the station, the console's default, or what someone said. */
  origins: { model: string; role: string; label: string; place: string };
  /**
   * The links of its description, from the base outwards: the places a
   * camera may be mounted on it (`mount.link`). Empty where the console has
   * no description of it.
   */
  links: string[];
}

export interface CameraForAgent {
  key: string;
  label: string;
  /** What it records, told by its queue: pictures of light (`video`), which are placed as a `camera`, or heat (`thermal`), placed as a `thermal`. */
  /** What it records: light, or heat; null where its stream is of a kind no component shows. */
  stream: CameraStream | null;
  /** The robot it is mounted on, by key; null where it stands on the bench, or nowhere. */
  mountedOn: string | null;
  /** About where on that robot: the frame of one of its links, `link` by name. `link` is null where the console has no description of the robot. */
  mount: ResolvedMount;
  /** Where it stands on the bench: `y` metres up, tilted `pitch` radians down. Null for a camera on a robot, and for one nowhere: shown live, and not on the bench. */
  place: CameraPlace | null;
  hidden: boolean;
  /** Where each fact came from: the station, the console's default, or what someone said. */
  origins: { label: string; mountedOn: string; mount: string; place: string; height: string; pitch: string };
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

export function benchForAgent(resolved: ResolvedBench, words: string, problems: readonly string[], canUndo: boolean, canRedo: boolean): BenchForAgent {
  return {
    words,
    robots: resolved.robots.map((robot: ResolvedRobot) => ({
      key: robot.key,
      label: robot.label,
      model: robot.model,
      role: robot.role,
      place: robot.place,
      hidden: robot.hidden,
      jointMotors: robot.jointMotors,
      motors: robot.bus.motors.map((motor) => ({
        id: motor.id,
        position: motor.live ? motor.live.position : null,
        range: [motor.range.min, motor.range.max],
        voltageDecivolts: motor.live ? motor.live.voltageDecivolts : null,
      })),
      confidence: robot.confidence,
      because: robot.because,
      origins: { model: robot.origins.model, role: robot.origins.role, label: robot.origins.label, place: robot.origins.place },
      links: robot.device ? [...robot.device.links] : [],
    })),
    cameras: resolved.cameras.map((camera: ResolvedCamera) => ({
      key: camera.key,
      label: camera.label,
      stream: streamOf(camera.camera),
      mountedOn: camera.mountedOn,
      mount: camera.mount,
      place: camera.place,
      hidden: camera.hidden,
      origins: {
        label: camera.origins.label,
        mountedOn: camera.origins.mountedOn,
        mount: camera.origins.mount,
        place: camera.origins.place,
        height: camera.origins.height,
        pitch: camera.origins.pitch,
      },
    })),
    links: resolved.links.map((link) => ({ from: link.from, to: link.to })),
    notes: resolved.notes.map((note) => ({ level: note.level, about: note.about, text: note.text })),
    problems: [...problems],
    canUndo,
    canRedo,
  };
}
