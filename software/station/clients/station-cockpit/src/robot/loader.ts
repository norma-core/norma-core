import { toWebUrl, type StationEndpoint } from '@normacore/station-client';
import type { RobotSpec } from '../hud/robot.ts';
import { meshFiles, parseUrdf } from './urdf.ts';
import type { RobotDevice } from './identify.ts';

/** Where the station serves the files of its web interface, and with them the descriptions of its robots. */
export function devicesAt(endpoint: StationEndpoint): URL {
  return new URL(toWebUrl(endpoint));
}

/** Each file is read once per address, however many consoles show the robot. */
const read = new Map<string, Promise<ArrayBuffer>>();

function read_file(url: URL): Promise<ArrayBuffer> {
  let pending = read.get(url.href);
  if (!pending) {
    pending = fetch(url).then((response) => {
      if (!response.ok) {
        throw new Error(`${url.pathname}: the station answered ${response.status}`);
      }
      return response.arrayBuffer();
    });
    // What failed is not kept: the next console to ask tries again.
    pending.catch(() => read.delete(url.href));
    // Nor, after a while, what succeeded: every console loads a robot as it appears, together, and after that
    // the file would only be held for nothing. Five robots' meshes were held for as long as the console ran.
    const forget = (): void => {
      if (read.get(url.href) === pending) {
        read.delete(url.href);
      }
    };
    pending.then(
      () => setTimeout(forget, KEPT_MS),
      forget,
    );
    read.set(url.href, pending);
  }
  return pending;
}

/** How long a file stays read once it has arrived: long enough for every console to take its copy of it. */
const KEPT_MS = 30_000;

/**
 * Reads a robot's description and holds it, without asking for its meshes: the few kilobytes every robot's
 * ghost needs. A console asks for every description first, so that all the robots stand in as ghosts before
 * any of their meshes takes the station's attention; `loadRobot` then finds each description already read.
 */
export async function prefetchDescription(device: RobotDevice, base: URL): Promise<void> {
  await read_file(new URL(device.urdf, base));
}

export interface RobotSink {
  /** The robot, once its description is read. It can be placed from then on. */
  description(spec: RobotSpec): void;
  /** One mesh of it, as it arrives. The buffer is shared: copy it before handing it away. */
  mesh(file: string, buffer: ArrayBuffer): void;
  /**
   * When nothing more of the robot will arrive, whether or not all of it did:
   * what has arrived is all there is. Lets a view hold its parts back and
   * show the robot whole.
   */
  settled?(): void;
}

/** How many meshes are read at once. The first parts show while the rest are on their way. */
const AT_A_TIME = 4;

/**
 * Reads a robot's description and its meshes from where the station serves
 * them, and hands each to the sink as it arrives. Resolves once every mesh has
 * been handed over; rejects with the reason the first one that failed did.
 */
export async function loadRobot(
  id: string,
  device: RobotDevice,
  base: URL,
  sink: RobotSink,
  options: { framing?: RobotSpec['framing'] } = {},
): Promise<void> {
  const urdf = new URL(device.urdf, base);
  const description = parseUrdf(new TextDecoder().decode(await read_file(urdf)));
  // Where the description is tells robots of one model apart from another's: a leader and its follower are described
  // in two files side by side, with the same meshes.
  sink.description({ id, model: new URL('.', urdf).pathname, description, motors: device.motors, stand: device.stand, framing: options.framing });

  const queue = meshFiles(description);
  const hands = Array.from({ length: Math.min(AT_A_TIME, queue.length) }, async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      // oxlint-disable-next-line no-await-in-loop
      sink.mesh(file, await read_file(new URL(file, urdf)));
    }
  });
  // Every file still on its way is waited for, whatever became of the others: a mesh said after
  // "nothing more will arrive" would be a part popping into a robot shown whole.
  const outcomes = await Promise.allSettled(hands);
  sink.settled?.();
  const failed = outcomes.find((outcome) => outcome.status === 'rejected');
  if (failed) {
    throw failed.reason;
  }
}
