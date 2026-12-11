import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Bench, type BenchStorage } from './bench.ts';
import { defaultLabel, defaultPlacements, guessBus } from './defaults.ts';
import { applyOperations, describeBench, EMPTY_BENCH, parseBench, resolveBench, robotKey, type ResolvedRobot } from './document.ts';
import { readFacts, type BusFacts, type FrameLike, type StationFacts } from './facts.ts';
import { servoNorm } from './servo.ts';
import { placeOf } from './place.ts';

/** One frame from a real station: five servo buses on one device, no mirroring, no camera. */
const recorded = JSON.parse(readFileSync(new URL('./fixtures/five-buses.json', import.meta.url), 'utf8')) as {
  frameId: string;
  entries: Array<{ queue: string; type: string; skipped: boolean; error: string | null; data: unknown }>;
};
/** The recorded frame, fresh each time, so that a test may cut a bus short without another seeing it. */
const frame = (stamp: string = '1795977431749430149'): FrameLike => ({
  id: recorded.frameId,
  localStampNs: stamp,
  entries: structuredClone(recorded.entries).map((entry) => ({ queueId: entry.queue, queueType: entry.type, skipped: entry.skipped, error: entry.error, data: entry.data })),
});
const facts = readFacts(frame());
const busAt = (port: string) => facts.servoDevices[0]!.buses.find((bus) => bus.port === port)!;
/** The bus with `port` showing only the motors with these ids. */
const showing = (bus: BusFacts, ids: number[]): BusFacts => {
  const motors = bus.motors.filter((motor) => ids.includes(motor.id));
  return { ...bus, motors, listed: ids, voltageDecivolts: motors[0]?.live?.voltageDecivolts ?? null };
};
const ids = (...numbers: number[]) => new Set(numbers);
/** A place on the floor of the bench, upright and facing the operator: where a robot stands by default. */
const onFloor = (x: number, z: number) => ({ on: 'bench', link: null, at: { x, y: 0, z }, up: { x: 0, y: 1, z: 0 }, front: { x: 0, y: 0, z: 1 } });

describe('what a bus is taken to be', () => {
  it('reads the five buses of the bench as what they are, each by its servos and its voltage', () => {
    expect(guessBus(busAt('/dev/ttyACM4'))).toEqual({ model: 'elrobot', role: 'follower', confidence: 'high', because: '8 servos on 12.2 V' });
    expect(guessBus(busAt('/dev/ttyACM2'))).toEqual({ model: 'elrobot', role: 'leader', confidence: 'high', because: '8 servos on 5.1 V' });
    expect(guessBus(busAt('/dev/ttyACM0'))).toMatchObject({ model: 'so101', role: 'follower', confidence: 'high' });
    expect(guessBus(busAt('/dev/ttyACM3'))).toMatchObject({ model: 'so101', role: 'leader', confidence: 'high' });
    expect(guessBus(busAt('/dev/ttyACM1'))).toEqual({ model: 'lamp', role: 'standalone', confidence: 'high', because: '5 servos on 12.3 V' });
  });

  it('remembers the servos a bus has shown, so one that falls short is still the robot it showed most of', () => {
    const elrobot = busAt('/dev/ttyACM4');
    const five = showing(elrobot, [4, 8, 5, 3, 7]);
    // On its own, five servos read as a lamp, and with confidence.
    expect(guessBus(five)).toMatchObject({ model: 'lamp', confidence: 'high' });
    const remembered = guessBus(five, ids(1, 2, 3, 4, 5, 6, 7, 8));
    expect(remembered).toMatchObject({ model: 'elrobot', role: 'follower', confidence: 'low' });
    expect(remembered.because).toMatch(/^5 of 8 servos answer, on 12\.[0-9] V$/);
  });

  it('says so when no robot has that many servos, and when there is no voltage to read a role from', () => {
    const seven = showing(busAt('/dev/ttyACM4'), [1, 2, 3, 4, 5, 6, 7]);
    expect(guessBus(seven)).toMatchObject({ model: 'unknown', role: null, confidence: 'low' });
    expect(guessBus(seven).because).toMatch(/^7 servos match no robot the console knows; 12\.[0-9] V$/);
    // Six servos that have not said what they run on: the arm is known, its place in a pair is not.
    const dark = { ...busAt('/dev/ttyACM0'), voltageDecivolts: null };
    expect(guessBus(dark)).toEqual({ model: 'so101', role: null, confidence: 'high', because: '6 servos on no voltage reading yet' });
  });

  it('names what it reads, and tells two of a kind apart', () => {
    expect(defaultLabel({ model: 'so101', role: 'leader' }, 2, 1)).toBe('SO-101 leader 2');
    expect(defaultLabel({ model: 'so101', role: 'follower' }, 1, 0)).toBe('SO-101 follower');
    expect(defaultLabel({ model: 'lamp', role: 'standalone' }, 2, 0)).toBe('Lamp 1');
    expect(defaultLabel({ model: 'unknown', role: null }, 1, 2)).toBe('Arm 3');
    expect(defaultLabel({ model: 'none', role: null }, 1, 0)).toBe('Thing 1');
  });
});

describe('where things stand by default', () => {
  it('puts the leaders in front of the followers they are taken to drive, and the lamp behind everything', () => {
    const places = defaultPlacements([
      { key: 'a', role: 'follower' },
      { key: 'b', role: 'leader' },
      { key: 'c', role: 'follower' },
      { key: 'd', role: 'leader' },
      { key: 'e', role: 'standalone' },
      { key: 'f', role: null },
    ]);
    expect(Object.fromEntries(places)).toEqual({
      a: { x: -0.8, y: 0, z: -0.35 },
      c: { x: 0, y: 0, z: -0.35 },
      f: { x: 0.8, y: 0, z: -0.35 },
      b: { x: -0.4, y: 0, z: 0.35 },
      d: { x: 0.4, y: 0, z: 0.35 },
      e: { x: 0, y: 0, z: -0.8 },
    });
  });
});

describe('the bench put together', () => {
  const bench = resolveBench(facts, EMPTY_BENCH);
  const byPort = (port: string) => bench.robots.find((robot) => robot.bus?.port === port)!;

  it('lists every bus as a robot, named, placed and read by default', () => {
    expect(bench.robots.map((robot) => [robot.key, robot.label])).toEqual([
      ['bus:ADAPTER-A|/dev/ttyACM4', 'ElRobot follower'],
      ['bus:ADAPTER-B|/dev/ttyACM2', 'ElRobot leader'],
      ['bus:ADAPTER-C|/dev/ttyACM0', 'SO-101 follower'],
      ['bus:ADAPTER-D|/dev/ttyACM3', 'SO-101 leader'],
      ['bus:ADAPTER-E|/dev/ttyACM1', 'Lamp'],
    ]);
    expect(byPort('/dev/ttyACM4')).toMatchObject({
      model: 'elrobot',
      role: 'follower',
      confidence: 'high',
      jointMotors: [1, 2, 3, 4, 5, 6, 7, 8],
      hidden: false,
      origins: { model: 'default', role: 'default', label: 'default', place: 'default' },
    });
    expect(byPort('/dev/ttyACM4').device?.id).toBe('elrobot-follower');
    expect(byPort('/dev/ttyACM1').device?.id).toBe('lamp');
    // On the floor, upright, facing the operator.
    expect(byPort('/dev/ttyACM4').place).toEqual(onFloor(-0.4, -0.35));
    expect(byPort('/dev/ttyACM0').place).toEqual(onFloor(0.4, -0.35));
    expect(byPort('/dev/ttyACM2').place).toEqual(onFloor(-0.4, 0.35));
    expect(byPort('/dev/ttyACM1').place).toEqual(onFloor(0, -0.8));
    expect(bench.cameras).toEqual([]);
    expect(bench.links).toEqual([]);
  });

  it('says what it assumed: that every servo runs over its whole turn', () => {
    expect(bench.notes).toEqual([{ level: 'info', about: 'bench', text: '33 servos report no range of their own; each is taken to run over its whole turn' }]);
  });

  it('reads back in words, as what was assumed', () => {
    const text = describeBench(bench, facts);
    expect(text.split('\n')[0]).toBe('The station has 1 servo device, 5 buses, no cameras, no mirroring configured.');
    expect(text).toContain('1. ElRobot follower: ElRobot follower; model by default, role by default, named by default, placed by default');
    expect(text).toContain('bus /dev/ttyACM4 on adapter ADAPTER-A: 8 servos, ids 1 2 3 4 5 6 7 8, 12.2 V; read from 8 servos on 12.2 V.\n   on the bench at x -0.40 m, y 0.00 m, z -0.35 m, upright, facing towards the operator.');
    expect(text).toContain('joints: 1 <- motor 1, 2 <- motor 2, 3 <- motor 3, 4 <- motor 4, 5 <- motor 5, 6 <- motor 6, 7 <- motor 7, 8 <- motor 8.');
    expect(text).toContain('Assumed:\n- 33 servos report no range of their own; each is taken to run over its whole turn');
    expect(text).not.toContain('Worth a look');
  });

  it('lets the configuration win, and remembers that it did', () => {
    const key = robotKey(busAt('/dev/ttyACM4'));
    const { config, problems } = applyOperations(EMPTY_BENCH, [
      { op: 'set', key, change: { label: 'Bench arm', place: { at: { x: 0.5, y: 0, z: 0 }, front: { x: 1, y: 0, z: 0 } }, jointMotors: [1, 2, 3, 4, 5, 6, 7, 8] } },
    ]);
    expect(problems).toEqual([]);
    const said = resolveBench(facts, config).robots.find((robot) => robot.key === key)!;
    expect(said).toMatchObject({ label: 'Bench arm', place: { ...onFloor(0.5, 0), front: { x: 1, y: 0, z: 0 } }, origins: { model: 'default', role: 'default', label: 'config', place: 'config' } });
    expect(describeBench(resolveBench(facts, config), facts)).toContain('1. Bench arm: ElRobot follower; model by default, role by default, named as configured, placed as configured');
  });

  it('takes a role from the station where its mirroring names the bus, over what the voltage says', () => {
    const configured: StationFacts = { ...facts, mirroring: [{ uniqueId: '/dev/ttyACM0', mode: 'leader', busType: 2 }] };
    const robot = resolveBench(configured, EMPTY_BENCH).robots.find((entry) => entry.bus?.port === '/dev/ttyACM0')!;
    expect(robot).toMatchObject({ role: 'leader', origins: { role: 'station' } });
    expect(describeBench(resolveBench(configured, EMPTY_BENCH), configured)).toContain('mirroring for 1 bus');
  });

  it('says what cannot be right and what probably is not', () => {
    const key = robotKey(busAt('/dev/ttyACM4'));
    const lamp = robotKey(busAt('/dev/ttyACM1'));
    const { config } = applyOperations(EMPTY_BENCH, [
      { op: 'set', key: 'bus:gone|/dev/ttyUSB9', change: { label: 'Old arm' } },
      { op: 'link', from: key, to: 'bus:nobody|/dev/x' },
      { op: 'setCamera', key: 'camera:/d/usbvideo/1', change: { place: { on: 'bus:nobody|/dev/x' } } },
    ]);
    const withCamera: StationFacts = { ...facts, cameras: [{ id: '/d/usbvideo/1', device: 'd', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }] };
    const resolved = resolveBench(withCamera, config);
    expect(resolved.links).toEqual([]);
    expect(resolved.cameras[0]).toMatchObject({ label: 'Camera 1', place: { on: 'bus:nobody|/dev/x', link: null, at: { x: 0, y: 0, z: 0 } } });
    expect(resolved.notes.map((note) => [note.level, note.text])).toEqual([
      ['error', 'the link from bus:ADAPTER-A|/dev/ttyACM4 to bus:nobody|/dev/x names a robot that is not on the bench'],
      ['warn', 'the configuration describes a robot the station does not report; it is kept for when it does'],
      ['error', 'Camera 1 is said to be on bus:nobody|/dev/x, which is not a robot on the bench: it is drawn nowhere until it is'],
      ['info', '33 servos report no range of their own; each is taken to run over its whole turn'],
    ]);
    const text = describeBench(resolved, withCamera);
    expect(text).toContain('Worth a look:\n- cannot be right: the link from');
    expect(text).toContain('- probably not right: the configuration describes a robot');
    expect(text).toContain(
      "1. Camera 1: QDT_USB_VIDEO_FRAMES in /d/usbvideo/1; on bus:nobody|/dev/x at x 0.000 m, y 0.000 m, z 0.000 m, upright, facing the way the robot faces (as configured); named by default; materials: the theme's.",
    );
    void lamp;
    // A camera nothing places is said to be nowhere, each on its own, and is not on the bench.
    const { config: bare } = applyOperations(EMPTY_BENCH, []);
    const nowhere = resolveBench(withCamera, bare);
    expect(nowhere.cameras[0]).toMatchObject({ place: null, origins: { label: 'default', place: 'default' } });
    expect(nowhere.notes.map((note) => note.text)).toContain('nothing says where Camera 1 is: it is shown live, and is not on the bench');
    expect(describeBench(nowhere, withCamera)).toContain('1. Camera 1: QDT_USB_VIDEO_FRAMES in /d/usbvideo/1; nowhere anything says: shown live, and not on the bench; named by default; materials: the theme\'s.');
  });

  it('reads a bus that falls short with less confidence, and says which joints hang still', () => {
    const elrobot = busAt('/dev/ttyACM4');
    const short: StationFacts = {
      ...facts,
      servoDevices: [{ id: '<device>', buses: facts.servoDevices[0]!.buses.map((bus) => (bus.port === elrobot.port ? showing(bus, [4, 8, 5, 3, 7]) : bus)) }],
    };
    const resolved = resolveBench(short, EMPTY_BENCH, new Map([[elrobot.key, ids(1, 2, 3, 4, 5, 6, 7, 8)]]));
    expect(resolved.robots.map((robot) => robot.label)).toEqual(['ElRobot follower', 'ElRobot leader', 'SO-101 follower', 'SO-101 leader', 'Lamp']);
    expect(resolved.robots[0]).toMatchObject({ model: 'elrobot', confidence: 'low' });
    const said = resolved.notes.map((note) => [note.level, note.text.replace(/on 12\.[0-9] V/, 'on 12.0 V')]);
    expect(said.slice(0, 2)).toEqual([
      ['warn', 'ElRobot follower (/dev/ttyACM4): taken for an ElRobot from the servos it has shown before, but 5 of 8 servos answer, on 12.0 V'],
      ['warn', 'ElRobot follower (/dev/ttyACM4): no servo answers for motor 1, 2, 6; the joints it drives hang still'],
    ]);
    expect(said.slice(2).map(([level]) => level)).toEqual(['info']);
  });

  it('keeps a robot out of the bench, or names it nothing, when told to', () => {
    const lamp = robotKey(busAt('/dev/ttyACM1'));
    const arm = robotKey(busAt('/dev/ttyACM0'));
    const { config } = applyOperations(EMPTY_BENCH, [
      { op: 'set', key: lamp, change: { hidden: true } },
      { op: 'set', key: arm, change: { model: 'none' } },
    ]);
    const robots = resolveBench(facts, config).robots;
    expect(robots.find((robot) => robot.key === lamp)).toMatchObject({ hidden: true });
    expect(robots.find((robot) => robot.key === arm)).toMatchObject({ model: 'none', role: null, device: null, label: 'Thing 1', origins: { model: 'config' } });
  });
});

describe('operations on the bench', () => {
  it('refuse what is not right, in words, and make the rest', () => {
    const made = applyOperations(EMPTY_BENCH, [
      { op: 'set', key: 'bus:a|1', change: { label: 'Left arm' } },
      { op: 'set', key: 'bus:a|1', change: { colour: 'red' } },
      { op: 'set', key: 'bus:a|1', change: { model: 'so100' } },
      { op: 'set', key: 'bus:a|1', change: { place: { x: 0.25, z: -0.1, yaw: Math.PI / 2 } } },
      { op: 'set', key: 'bus:a|1', change: { place: { at: { x: 0, y: 0, z: 40 } } } },
      { op: 'set', key: 'bus:a|1', change: { jointMotors: [1, 1] } },
      { op: 'set', key: 'bus:a|1', change: { role: 'boss' } },
      { op: 'set', key: 'bus:a|1', change: {} },
      { op: 'set', key: 'queue:x', change: { label: 'Not a bus' } },
      { op: 'set', key: 'bus:a|1', change: { role: 'leader', hidden: true } },
      { op: 'breathe' },
      'make it nice',
      { op: 'link', from: 'bus:a|1', to: 'bus:a|1' },
      { op: 'link', from: 'bus:a|1', to: 'bus:b|2' },
      { op: 'link', from: 'bus:a|1', to: 'bus:b|2' },
      { op: 'unlink', from: 'bus:a|1', to: 'bus:zz|9' },
    ]);
    expect(made.config.things).toEqual({ 'bus:a|1': { label: 'Left arm', role: 'leader', hidden: true } });
    expect(made.config.links).toEqual([{ from: 'bus:a|1', to: 'bus:b|2' }]);
    expect(made.problems).toEqual([
      'operation 2: "colour" is not something a robot is described by; it is by "model", "role", "label", "place", "jointMotors", "hidden", "materials"',
      'operation 3: "so100" is not a robot the console knows',
      // A place as it was said before is refused, with the same place said as it is now: turned a quarter round, it faces right.
      'operation 4: a place says what it is on ("on"), where ("at") and which way it is turned ("up", "front"), each a point { "x", "y", "z" }; written so, this one is {"at":{"x":0.25,"y":0,"z":-0.1},"front":{"x":1,"y":0,"z":0}}',
      'operation 5: "at" is { "x", "y", "z" } in metres from the origin of what the thing is on, each no further from 0 than 20',
      'operation 6: jointMotors is a list of motor ids, whole numbers above zero, none twice',
      'operation 7: "boss" is not a role: leader, follower or standalone',
      'operation 8: nothing is said about it',
      'operation 9: "key" is not the key of a robot',
      'operation 11: "breathe" is not an operation',
      'operation 12 is not an operation',
      'operation 13: a link goes from one robot\'s key to another\'s',
    ]);
  });

  it('place a camera on a robot, on one of its links or on the bench, and refuse what is not there', () => {
    const camera = 'camera:/d/usbvideo/1';
    const lamp = robotKey(busAt('/dev/ttyACM1'));
    const LAMP_LINKS = ['base_link', 'turntable', 'upper_arm', 'forearm', 'neck', 'head'];
    const linksOf = (robot: string) => (robot === lamp ? LAMP_LINKS : null);
    // What a place is, field by field; one wrong field costs the operation.
    const refused = applyOperations(EMPTY_BENCH, [
      { op: 'setCamera', key: camera, change: { place: 'head' } },
      { op: 'setCamera', key: camera, change: { place: { on: 'shelf' } } },
      { op: 'setCamera', key: camera, change: { place: { on: lamp, link: 5 } } },
      { op: 'setCamera', key: camera, change: { place: { at: { x: 0, y: 0 } } } },
      { op: 'setCamera', key: camera, change: { place: { up: { x: 0, y: 0, z: 0 } } } },
      { op: 'setCamera', key: camera, change: { place: { up: { x: 0, y: 1, z: 0 }, front: { x: 0, y: -2, z: 0 } } } },
      { op: 'setCamera', key: camera, change: { place: { colour: 1 } } },
      { op: 'setCamera', key: camera, change: { place: { link: 'head' } } },
    ]);
    expect(refused.config).toEqual(EMPTY_BENCH);
    expect(refused.problems).toEqual([
      'operation 1: a place is { "on", "link", "at", "up", "front" }, each of which may be left out',
      'operation 2: "on" is "bench", or the key of a robot on the bench ("bus:…", "dogzilla:…"): a thing is on the bench, or on a robot',
      'operation 3: "link" is the name of a link of the robot the thing is on, as bench.describe lists its links',
      'operation 4: "at" is { "x", "y", "z" } in metres from the origin of what the thing is on, each no further from 0 than 20',
      'operation 5: "up" is a direction { "x", "y", "z" }, not all of them 0, in the frame of what the thing is on',
      'operation 6: "up" and "front" lie along one line: the front has to point some way across the up',
      'operation 7: "colour" is not something a place says; it says "on", "link", "at", "up", "front"',
      'operation 8: "link" names a link of the robot the thing is on: say "on" with the robot\'s key',
    ]);
    // The link has to be one the robot has; where the console has no description of the robot, nothing can say, and it is taken.
    expect(applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { place: { on: lamp, link: 'wrist', at: { x: 1, y: 1, z: 1 } } } }], linksOf)).toEqual({
      config: EMPTY_BENCH,
      problems: [`operation 1: ${lamp}'s description has no link "wrist"; its links are ${LAMP_LINKS.join(', ')}`],
    });
    const arm = robotKey(busAt('/dev/ttyACM0'));
    expect(applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { place: { on: arm, link: 'anything' } } }]).problems).toEqual([]);
    // How a camera was put on a robot and stood on the bench before: refused, with the same place written as it is said now.
    expect(
      applyOperations(EMPTY_BENCH, [
        { op: 'setCamera', key: camera, change: { mountedOn: lamp, mount: { link: 'head', rpy: { roll: 0, pitch: 0, yaw: Math.PI / 2 } } } },
        { op: 'setCamera', key: camera, change: { place: { x: 1.1, z: 0.7, yaw: 0, pitch: Math.PI / 2 } } },
      ]).problems,
    ).toEqual([
      `operation 1: a camera is placed as a robot is, with "place"; "mountedOn" and "mount" are no more: written so, this one is { "place": {"on":"${lamp}","link":"head","up":{"x":-1,"y":0,"z":0},"front":{"x":0,"y":0,"z":1}} }`,
      // Tilted a quarter round, it looks straight down, its top towards the operator; 0.3 m up, where nothing said how high.
      'operation 2: a place says what it is on ("on"), where ("at") and which way it is turned ("up", "front"), each a point { "x", "y", "z" }; written so, this one is {"at":{"x":1.1,"y":0.3,"z":0.7},"up":{"x":0,"y":0,"z":1},"front":{"x":0,"y":-1,"z":0}}',
    ]);

    // On the lamp's head, a little off its origin, looking along the link's +x: its top is the link's +y, the shortest turn there.
    const onHead = { on: lamp, link: 'head', at: { x: 0.02, y: 0.03, z: -0.01 }, front: { x: 1, y: 0, z: 0 } };
    const { config, problems } = applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { label: 'Head camera', place: onHead } }], linksOf);
    expect(problems).toEqual([]);
    const withCamera: StationFacts = { ...facts, cameras: [{ id: '/d/usbvideo/1', device: 'd', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }] };
    expect(resolveBench(withCamera, config).cameras[0]).toMatchObject({
      label: 'Head camera',
      place: { ...onHead, up: { x: 0, y: 1, z: 0 } },
      origins: { label: 'config', place: 'config' },
    });
    // It survives being written down and read back.
    expect(parseBench(JSON.parse(JSON.stringify(config)))).toEqual({ config, problems: [] });

    // On a robot, and nothing more: in the robot's own frame, at its origin, upright and facing as the robot does.
    const { config: onRobot } = applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { place: { on: lamp } } }], linksOf);
    expect(resolveBench(withCamera, onRobot).cameras[0]).toMatchObject({
      place: { on: lamp, link: null, at: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, front: { x: 0, y: 0, z: 1 } },
      origins: { place: 'config' },
    });
    // A place is said whole: one said again leaves out what the last one said. And null takes it back.
    const { config: again } = applyOperations(config, [{ op: 'setCamera', key: camera, change: { place: { on: lamp, link: 'neck' } } }], linksOf);
    expect(resolveBench(withCamera, again).cameras[0]!.place).toMatchObject({ link: 'neck', at: { x: 0, y: 0, z: 0 }, front: { x: 0, y: 0, z: 1 } });
    const { config: unsaid } = applyOperations(config, [{ op: 'setCamera', key: camera, change: { place: null } }], linksOf);
    expect(unsaid.cameras[camera]).toEqual({ label: 'Head camera' });
    expect(resolveBench(withCamera, unsaid).cameras[0]).toMatchObject({ place: null, origins: { place: 'default' } });

    // On the bench, 0.5 m up, looking down towards the middle of the bench.
    const looking = { at: { x: 1.1, y: 0.5, z: 0.7 }, front: { x: -1.1, y: -0.5, z: -0.7 } };
    const stood = applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { place: looking } }]).config;
    const standing = resolveBench(withCamera, stood).cameras[0]!;
    expect(standing.place).toMatchObject({ on: 'bench', link: null, at: looking.at });
    expect(Math.hypot(standing.place!.front.x, standing.place!.front.y, standing.place!.front.z)).toBeCloseTo(1, 5);
    expect(standing.place!.front.x / standing.place!.front.z).toBeCloseTo(1.1 / 0.7, 5);

    // A place kept from before may name a link the robot turned out not to have.
    const stray = applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { place: { on: lamp, link: 'wrist' } } }]).config;
    expect(resolveBench(withCamera, stray).notes.map((note) => [note.level, note.text])).toEqual(
      expect.arrayContaining([['error', 'Camera 1 is said to be on Lamp\'s link "wrist", which its description does not have; its links are base_link, turntable, upper_arm, forearm, neck, head']]),
    );

    // In words, in the frame of what it is on.
    expect(describeBench(resolveBench(withCamera, config), withCamera)).toContain(
      `1. Head camera: QDT_USB_VIDEO_FRAMES in /d/usbvideo/1; on Lamp (${lamp})'s link head at x 0.020 m, y 0.030 m, z -0.010 m, its top along the link's +y, facing along the link's +x (as configured); named as configured; materials: the theme's.`,
    );
    expect(describeBench(resolveBench(withCamera, onRobot), withCamera)).toContain(`on Lamp (${lamp}) at x 0.000 m, y 0.000 m, z 0.000 m, upright, facing the way the robot faces (as configured)`);
    expect(describeBench(resolveBench(withCamera, stood), withCamera)).toMatch(/; on the bench at x 1\.10 m, y 0\.50 m, z 0\.70 m, its top \(-?[0-9.]+, [0-9.]+, -?[0-9.]+\), facing \(-0\.79, -0\.36, -0\.50\) \(as configured\); named by default; materials: the theme's\.$/m);
  });

  it('put a robot on a wall, on another robot or on one of its links, and refuse one on itself or round a ring', () => {
    const lamp = robotKey(busAt('/dev/ttyACM1'));
    const arm = robotKey(busAt('/dev/ttyACM0'));
    const other = robotKey(busAt('/dev/ttyACM4'));
    const linksOf = (robot: string) => resolveBench(facts, EMPTY_BENCH).robots.find((entry) => entry.key === robot)?.device?.links ?? null;
    // On the far wall, 0.4 m up: its top points out of the wall, towards the operator, and it faces down.
    const { config, problems } = applyOperations(
      EMPTY_BENCH,
      [
        { op: 'set', key: arm, change: { place: { at: { x: 0, y: 0.4, z: -1 }, up: { x: 0, y: 0, z: 1 }, front: { x: 0, y: -1, z: 0 } } } },
        { op: 'set', key: lamp, change: { place: { on: arm, link: 'gripperframe' } } },
        { op: 'set', key: other, change: { place: { on: lamp, at: { x: 0, y: 0.1, z: 0 } } } },
      ],
      linksOf,
    );
    expect(problems).toEqual([]);
    const resolved = resolveBench(facts, config);
    const placeOfRobot = (key: string) => resolved.robots.find((robot) => robot.key === key)!.place;
    expect(placeOfRobot(arm)).toEqual({ on: 'bench', link: null, at: { x: 0, y: 0.4, z: -1 }, up: { x: 0, y: 0, z: 1 }, front: { x: 0, y: -1, z: 0 } });
    expect(placeOfRobot(lamp)).toMatchObject({ on: arm, link: 'gripperframe', at: { x: 0, y: 0, z: 0 } });
    // On a robot, a place left without "at" is the robot's origin, not a spot on the floor.
    expect(placeOfRobot(other)).toMatchObject({ on: lamp, link: null, at: { x: 0, y: 0.1, z: 0 } });
    expect(resolved.notes.filter((note) => note.level === 'error')).toEqual([]);
    const words = describeBench(resolved, facts);
    expect(words).toContain('   on the bench at x 0.00 m, y 0.40 m, z -1.00 m, its top towards the operator, facing down.');
    expect(words).toContain(`   on SO-101 follower (${arm})'s link gripperframe at x 0.000 m, y 0.000 m, z 0.000 m, its top along the link's +y, facing along the link's +z.`);
    // On itself, or on a robot that is on it in turn: refused, and nothing changed.
    expect(applyOperations(config, [{ op: 'set', key: arm, change: { place: { on: arm } } }]).problems).toEqual(['operation 1: a robot cannot be on itself']);
    expect(applyOperations(config, [{ op: 'set', key: arm, change: { place: { on: other } } }])).toEqual({
      config,
      problems: [`operation 1: ${arm} would be on ${other} would be on ${lamp} would be on ${arm}: nothing of that rests on the bench`],
    });
    expect(applyOperations(config, [{ op: 'set', key: lamp, change: { place: { on: arm, link: 'elbow' } } }], linksOf).problems[0]).toMatch(/has no link "elbow"/);
    // A ring written by hand, or a robot on one the station does not report: said, and drawn nowhere.
    const ring = parseBench({ ...config, things: { ...config.things, [arm]: { place: { on: other } } } });
    expect(ring.problems).toEqual([]);
    expect(resolveBench(facts, ring.config).notes.filter((note) => note.level === 'error').map((note) => note.text)).toContain(
      `SO-101 follower is on ${other}, on ${lamp}, on ${arm}, which comes back round and never rests on the bench: it is drawn nowhere`,
    );
    const gone = applyOperations(EMPTY_BENCH, [{ op: 'set', key: arm, change: { place: { on: 'bus:gone|/dev/ttyUSB9' } } }]).config;
    expect(resolveBench(facts, gone).notes.map((note) => note.text)).toContain('SO-101 follower is said to be on bus:gone|/dev/ttyUSB9, which is not a robot on the bench: it is drawn nowhere until it is');
  });

  it('say what a robot and a camera are made of, whole, refuse a link the robot has not, and keep it written down', () => {
    // Catches materials merged into what was said before (a colour taken back stays), lost when the bench is kept,
    // or naming a link the robot has not and drawn as nothing.
    const arm = robotKey(busAt('/dev/ttyACM0'));
    const camera = 'camera:/d/usbvideo/1';
    const withCamera: StationFacts = { ...facts, cameras: [{ id: '/d/usbvideo/1', device: 'd', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }] };
    const linksOf = (robot: string) => resolveBench(facts, EMPTY_BENCH).robots.find((entry) => entry.key === robot)?.device?.links ?? null;
    const orange = { body: '#f26b1d', servos: { baseColor: '#1b1b1b', metallic: 0.6 }, links: { gripper: { body: '#ffffff' } } };
    const { config, problems } = applyOperations(
      EMPTY_BENCH,
      [
        { op: 'set', key: arm, change: { materials: orange } },
        { op: 'setCamera', key: camera, change: { materials: { body: 'warn' } } },
      ],
      linksOf,
    );
    expect(problems).toEqual([]);
    const resolved = resolveBench(withCamera, config);
    const robot = resolved.robots.find((each) => each.key === arm)!;
    expect(robot).toMatchObject({ materials: orange, origins: { materials: 'config' } });
    expect(resolved.robots.find((each) => each.key !== arm)).toMatchObject({ materials: {}, origins: { materials: 'default' } });
    expect(resolved.cameras[0]).toMatchObject({ materials: { body: 'warn' }, origins: { materials: 'config' } });
    const words = describeBench(resolved, withCamera);
    expect(words).toContain("   materials: body #f26b1d; servos #1b1b1b, metallic 0.6; on link gripper, body #ffffff; the rest the theme's.");
    expect(words).toContain("; named by default; materials: body warn; the rest the theme's.");

    // Said whole: what a change leaves out is the theme's again, not what was said before. Null takes it all back.
    const again = applyOperations(config, [{ op: 'set', key: arm, change: { materials: { servos: '#000000' } } }], linksOf).config;
    expect(again.things[arm]).toEqual({ materials: { servos: '#000000' } });
    const back = applyOperations(again, [{ op: 'set', key: arm, change: { materials: null } }], linksOf).config;
    // Nothing is left said of the arm, and so it is not kept: an entry that says nothing would be a change to the bench that changed nothing.
    expect(back.things[arm]).toBeUndefined();
    expect(applyOperations(EMPTY_BENCH, [{ op: 'set', key: arm, change: { place: null } }], linksOf).config).toEqual(EMPTY_BENCH);
    expect(resolveBench(facts, back).robots.find((each) => each.key === arm)).toMatchObject({ materials: {}, origins: { materials: 'default' } });

    // A link the robot has not: refused with the ones it has, and nothing changed.
    expect(applyOperations(config, [{ op: 'set', key: arm, change: { materials: { links: { claw: { body: '#ffffff' } } } } }], linksOf)).toEqual({
      config,
      problems: [`operation 1: materials.links names "claw", which ${arm}'s description has not; its links are base, baseframe, shoulder, upper_arm, lower_arm, wrist, gripper, gripperframe, moving_jaw_so101_v1`],
    });
    // A wrong material refuses the whole change: the label said with it is not made either.
    expect(applyOperations(config, [{ op: 'set', key: arm, change: { label: 'Orange', materials: { body: 'orange' } } }], linksOf).config).toEqual(config);

    // Written down and read back, as the bench is kept.
    expect(parseBench(JSON.parse(JSON.stringify(config)))).toEqual({ config, problems: [] });
    // Kept from before the robot was known for what it is, a link it has not is said, and its parts are drawn as the rest.
    const stray = parseBench({ ...config, things: { [arm]: { materials: { links: { claw: { body: '#ffffff' } } } } } });
    expect(stray.problems).toEqual([]);
    expect(resolveBench(facts, stray.config).notes.map((note) => [note.level, note.text])).toContainEqual([
      'warn',
      'materials.links names "claw", which SO-101 follower\'s description has not; its links are base, baseframe, shoulder, upper_arm, lower_arm, wrist, gripper, gripperframe, moving_jaw_so101_v1: those parts are drawn as the rest of the robot',
    ]);
  });

  it('take a link off, take a robot off, and start over', () => {
    const linked = applyOperations(EMPTY_BENCH, [{ op: 'link', from: 'bus:a|1', to: 'bus:b|2' }, { op: 'set', key: 'bus:a|1', change: { label: 'A' } }]).config;
    const unlinked = applyOperations(linked, [{ op: 'unlink', from: 'bus:a|1', to: 'bus:b|2' }, { op: 'remove', key: 'bus:a|1' }]);
    expect(unlinked).toEqual({ config: EMPTY_BENCH, problems: [] });
    expect(applyOperations(linked, [{ op: 'removeCamera', key: 'bus:a|1' }]).problems).toEqual(['operation 1: "key" is not the key of a camera']);
    expect(applyOperations(linked, [{ op: 'reset' }]).config).toEqual(EMPTY_BENCH);
  });

  it('survive being written down and read back, and lose what is wrong on the way', () => {
    const { config } = applyOperations(EMPTY_BENCH, [
      { op: 'set', key: 'bus:a|1', change: { label: 'Left arm', place: { at: { x: 0.25, y: 0, z: -0.1 }, front: { x: -1, y: 0, z: 0 } } } },
      { op: 'link', from: 'bus:a|1', to: 'bus:b|2' },
      { op: 'setCamera', key: 'camera:/d/usbvideo/1', change: { place: { on: 'bus:a|1', link: 'wrist' } } },
    ]);
    expect(parseBench(JSON.parse(JSON.stringify(config)))).toEqual({ config, problems: [] });
    const handWritten = parseBench({
      version: 3,
      things: { 'bus:a|1': { label: 'Left arm', model: 'so101', speed: 9 }, 'queue:x': { label: 'No' }, 'bus:b|2': 'nothing' },
      cameras: { 'camera:/d/usbvideo/1': { label: 'Wrist', place: { on: 5 } } },
      links: [{ from: 'bus:a|1', to: 'bus:b|2' }, { from: 'bus:a|1', to: 'bus:a|1' }],
    });
    expect(handWritten.config).toEqual({
      version: 2,
      things: { 'bus:a|1': { label: 'Left arm', model: 'so101' } },
      cameras: { 'camera:/d/usbvideo/1': { label: 'Wrist' } },
      links: [{ from: 'bus:a|1', to: 'bus:b|2' }],
    });
    expect(handWritten.problems).toEqual([
      'the configuration is not version 2',
      '"speed" is not something a robot is described by; it is by "model", "role", "label", "place", "jointMotors", "hidden", "materials"',
      '"queue:x" is not the key of a robot',
      'a robot is described by an object',
      '"on" is "bench", or the key of a robot on the bench ("bus:…", "dogzilla:…"): a thing is on the bench, or on a robot',
      'operation 2: a link goes from one robot\'s key to another\'s',
    ]);
    expect(parseBench(null)).toEqual({ config: EMPTY_BENCH, problems: ['the configuration is not an object'] });
  });

  it('read what was kept before places were said as they are now, as the same places', () => {
    // Catches a bench kept by an older console that comes back empty, or turned: a robot's yaw, a camera on a link
    // turned by roll, pitch and yaw, and a camera on a stand with a height and a tilt are each the same place now.
    const { config, problems } = parseBench({
      version: 1,
      things: { 'bus:a|1': { label: 'Left arm', place: { x: 0.25, z: -0.1, yaw: Math.PI / 2 } }, 'bus:b|2': { place: { x: 0.4, z: 0.35, yaw: 0 } } },
      cameras: {
        'camera:/d/usbvideo/1': { label: 'Wrist', mountedOn: 'bus:a|1', mount: { link: 'wrist', at: { x: 0, y: 0.02, z: 0 }, rpy: { roll: 0, pitch: 0, yaw: 0 } } },
        'camera:/d/usbvideo/2': { place: { x: 1, z: 0.5, yaw: Math.PI, y: 0.4, pitch: 0.3 } },
        'camera:/d/usbvideo/3': { label: 'Loose', mountedOn: null, mount: null },
      },
      links: [{ from: 'bus:b|2', to: 'bus:a|1' }],
    });
    expect(problems).toEqual([]);
    expect(config.version).toBe(2);
    expect(config.things).toEqual({
      'bus:a|1': { label: 'Left arm', place: { at: { x: 0.25, y: 0, z: -0.1 }, front: { x: 1, y: 0, z: 0 } } },
      'bus:b|2': { place: { at: { x: 0.4, y: 0, z: 0.35 } } },
    });
    expect(config.cameras['camera:/d/usbvideo/1']).toEqual({ label: 'Wrist', place: { on: 'bus:a|1', link: 'wrist', at: { x: 0, y: 0.02, z: 0 } } });
    // Turned half round and tilted 0.3 rad down: it looks away from the operator, and down.
    const tilted = placeOf(config.cameras['camera:/d/usbvideo/2']!.place!);
    expect(tilted.at).toEqual({ x: 1, y: 0.4, z: 0.5 });
    // Directions are written to six places.
    expect(tilted.front.x).toBeCloseTo(0, 5);
    expect(tilted.front.y).toBeCloseTo(-Math.sin(0.3), 5);
    expect(tilted.front.z).toBeCloseTo(-Math.cos(0.3), 5);
    expect(tilted.up.y).toBeCloseTo(Math.cos(0.3), 5);
    expect(config.cameras['camera:/d/usbvideo/3']).toEqual({ label: 'Loose' });
    expect(config.links).toEqual([{ from: 'bus:b|2', to: 'bus:a|1' }]);
  });
});

/** A storage that keeps what it is given, as a window's would. */
function memoryStorage(initial: Record<string, string> = {}): BenchStorage & { kept: Map<string, string> } {
  const kept = new Map(Object.entries(initial));
  return { kept, get: (key) => kept.get(key) ?? null, set: (key, value) => void kept.set(key, value) };
}

describe('a bench fed with frames', () => {
  it('changes when the station does, and not when a servo moves', () => {
    const bench = new Bench();
    expect(bench.noteFrame(frame())).toBe(true);
    expect(bench.describe()).toContain('1. ElRobot follower');
    // The same station a moment later: readings moved, nothing else.
    expect(bench.noteFrame(frame('1795977441749430149'))).toBe(false);
    expect(bench.resolved.robots).toHaveLength(5);
    // A bus falls short: it is read again, and keeps what it was taken to be.
    const elrobot = busAt('/dev/ttyACM4');
    const short = frame();
    const inference = short.entries.find((entry) => entry.queueType === 'QDT_ST3215_INFERENCE')!;
    const data = inference.data as { buses: Array<{ bus: { portName: string }; motors: unknown[] }> };
    const cut = data.buses.find((bus) => bus.bus.portName === elrobot.port)!;
    cut.motors = cut.motors.filter((_, index) => index !== 0);
    expect(bench.noteFrame(short)).toBe(true);
    expect(bench.robot(robotKey(elrobot))).toMatchObject({ model: 'elrobot', confidence: 'low' });
    expect(bench.resolved.notes.some((note) => note.level === 'warn' && note.text.includes('7 of 8 servos answer'))).toBe(true);
  });

  it('follows a servo as it moves, though nothing else on the bench changed', () => {
    // Catches a bench resolved once and never again: a robot posed from its bus then stood in the pose of the
    // first frame for as long as the station ran, on every real station.
    const bench = new Bench();
    bench.noteFrame(frame());
    const key = robotKey(busAt('/dev/ttyACM4'));
    const robot = bench.robot(key) as ResolvedRobot;
    const motor = robot.bus!.motors.find((entry) => entry.id === 1)!;
    const before = bench.poseOf(robot)[0];
    const moved = frame();
    const inference = moved.entries.find((entry) => entry.queueType === 'QDT_ST3215_INFERENCE')!;
    const data = inference.data as { buses: Array<{ bus: { portName: string }; motors: Array<{ id: number; state: Uint8Array }> }> };
    const table = data.buses.find((bus) => bus.bus.portName === '/dev/ttyACM4')!.motors.find((entry) => entry.id === 1)!;
    // The position register, two bytes little-endian: where the servo is around its turn.
    const ticks = motor.live!.position === 3000 ? 1000 : 3000;
    table.state = Uint8Array.from(table.state);
    table.state[0x38] = ticks & 0xff;
    table.state[0x39] = ticks >> 8;
    expect(bench.noteFrame(moved)).toBe(false);
    const after = bench.poseOf(bench.robot(key) as ResolvedRobot)[0];
    expect(after).not.toBeCloseTo(before, 3);
    expect(after).toBeCloseTo(servoNorm(ticks, motor.range), 6);
    expect(bench.resolved.robots.find((entry) => entry.key === key)!.bus!.motors.find((entry) => entry.id === 1)!.live!.position).toBe(ticks);
  });

  it('gives a robot\'s pose joint by joint from its servos, and holds a joint whose servo is silent', () => {
    const bench = new Bench();
    bench.noteFrame(frame());
    const robot = bench.robot(robotKey(busAt('/dev/ttyACM4'))) as ResolvedRobot;
    const motor4 = robot.bus!.motors.find((motor) => motor.id === 4)!;
    const pose = bench.poseOf(robot);
    expect(pose).toHaveLength(8);
    expect(pose[3]).toBeCloseTo(motor4.live!.position / 4095, 6);
    const eighth = robot.bus!.motors.find((motor) => motor.id === 8)!.live!.position / 4095;
    // A joint whose servo is not there stays where that joint last was, on that robot.
    const quiet = { ...robot, jointMotors: [1, 2, 3, 4, 5, 6, 7, 99] };
    expect(bench.poseOf(quiet)[7]).toBeCloseTo(eighth, 6);
    expect(bench.poseOf({ ...quiet, key: 'bus:elsewhere|0' })[7]).toBe(0.5);
    expect(bench.poseOf(robot)[7]).toBeCloseTo(eighth, 6);
  });

  it('keeps what was said about a bench with the bench, and not with its address', () => {
    const storage = memoryStorage();
    const bench = new Bench(storage);
    bench.noteFrame(frame());
    expect(bench.apply([{ op: 'set', key: robotKey(busAt('/dev/ttyACM4')), change: { label: 'The red one' } }])).toEqual([]);
    expect([...storage.kept.keys()]).toEqual(['normacore-cockpit.bench.8759c2e6']);
    expect(JSON.parse(storage.kept.get('normacore-cockpit.bench.8759c2e6')!)).toEqual({ version: 2, things: { 'bus:ADAPTER-A|/dev/ttyACM4': { label: 'The red one' } }, cameras: {}, links: [] });
    // Another day, another address: the same adapters, so the same words.
    const again = new Bench(storage);
    again.noteFrame(frame('1800000000000000000'));
    expect(again.describe()).toContain('1. The red one: ElRobot follower');
    expect(again.configProblems()).toEqual([]);
    // A station with nothing on it keeps nothing.
    const empty = new Bench(storage);
    expect(empty.noteFrame({ entries: [] })).toBe(true);
    expect(empty.apply([{ op: 'set', key: 'bus:x|1', change: { label: 'Wishful' } }])).toEqual([]);
    expect(storage.kept.size).toBe(1);
  });

  it('says when what was kept cannot be used, and starts from the defaults', () => {
    for (const kept of ['{not json', JSON.stringify({ version: 1, things: { 'bus:ADAPTER-A|/dev/ttyACM4': { model: 'spaceship' } } })]) {
      const bench = new Bench(memoryStorage({ 'normacore-cockpit.bench.8759c2e6': kept }));
      bench.noteFrame(frame());
      expect(bench.describe()).toContain('1. ElRobot follower: ElRobot follower; model by default');
      expect(bench.configProblems()).toHaveLength(1);
    }
  });

  it('forgets a station when asked, and says what became of its words only for that station', () => {
    const bench = new Bench(memoryStorage());
    bench.noteFrame(frame());
    const key = robotKey(busAt('/dev/ttyACM4'));
    bench.apply([{ op: 'set', key, change: { label: 'Named' } }]);
    expect(bench.robot(key)?.label).toBe('Named');
    // The words go by the bus, not by its place in the station's list.
    expect(bench.apply([{ op: 'link', from: key, to: robotKey(busAt('/dev/ttyACM0')) }])).toEqual([]);
    expect(bench.resolved.links).toEqual([{ from: key, to: robotKey(busAt('/dev/ttyACM0')) }]);
    bench.forgetStation();
    expect(bench.facts.servoDevices).toEqual([]);
    expect(bench.robot(key)).toBeNull();
    expect(bench.describe()).toBe('The station has 0 servo devices, 0 buses, no cameras, no mirroring configured.');
    bench.noteFrame(frame());
    expect(bench.robot(key)?.label).toBe('Named');
  });

  it('checks a place against the links of the robot as the bench knows it', () => {
    const bench = new Bench();
    // The recorded frame has no camera: one is listed alongside its buses.
    bench.noteFrame(frame());
    const withCamera: FrameLike = { ...frame(), entries: [...frame().entries, { queueId: '/d/usbvideo/1', queueType: 'QDT_USB_VIDEO_FRAMES', skipped: true }] };
    bench.noteFrame(withCamera);
    const lamp = robotKey(busAt('/dev/ttyACM1'));
    const camera = 'camera:/d/usbvideo/1';
    const unsaid = bench.config;
    // The lamp is known for what it is, so its links are known: a place on one of them is made, and on another is not.
    expect(bench.apply([{ op: 'setCamera', key: camera, change: { place: { on: lamp, link: 'head' } } }])).toEqual([]);
    expect(bench.robot(lamp)!.device!.links).toContain('head');
    expect(bench.apply([{ op: 'setCamera', key: camera, change: { place: { on: lamp, link: 'wrist' } } }])).toEqual([
      `operation 1: ${lamp}'s description has no link "wrist"; its links are base_link, turntable, upper_arm, forearm, neck, head`,
    ]);
    expect(bench.resolved.cameras[0]!.place).toMatchObject({ on: lamp, link: 'head' });
    // Put back as it was before anything was said, the camera is nowhere.
    expect(bench.put(unsaid)).toBe(true);
    expect(bench.resolved.cameras[0]).toMatchObject({ place: null });
  });

  it('counts the frames a camera records by how its queue moves', () => {
    const bench = new Bench();
    const cameraFrame = (stamp: string, pointer: number): FrameLike => ({
      localStampNs: stamp,
      entries: [{ queueId: '/d/usbvideo/1', queueType: 'QDT_USB_VIDEO_FRAMES', skipped: true, ptr: Uint8Array.of(pointer >> 8, pointer & 0xff) }],
    });
    expect(bench.noteFrame(cameraFrame('1000000000', 1))).toBe(true);
    expect(bench.cameraFlow('camera:/d/usbvideo/1')).toEqual({ frames: 0, seconds: 0, perSecond: null });
    expect(bench.noteFrame(cameraFrame('2000000000', 5))).toBe(false);
    expect(bench.noteFrame(cameraFrame('4000000000', 9))).toBe(false);
    expect(bench.cameraFlow('camera:/d/usbvideo/1')).toEqual({ frames: 2, seconds: 3, perSecond: (2 / 3) });
    expect(bench.cameraFlow('camera:/d/none')).toBeNull();
    expect(bench.resolved.cameras[0]).toMatchObject({ label: 'Camera 1', place: null });
  });
});

describe('what was said about a bench, put back whole', () => {
  it('says the whole of it at once, as it was said before, and tells of it as of any change', () => {
    const storage = memoryStorage();
    const bench = new Bench(storage);
    bench.noteFrame(frame());
    const key = robotKey(busAt('/dev/ttyACM4'));
    const found = bench.config;
    const label = bench.robot(key)!.label;
    expect(bench.apply([{ op: 'set', key, change: { label: 'Bench arm', place: { at: { x: 0.5, y: 0, z: 0 } } } }])).toEqual([]);
    const said = bench.config;
    expect(bench.apply([{ op: 'set', key, change: { role: 'standalone' } }])).toEqual([]);
    const told: string[] = [];
    bench.onChange = (before) => told.push(JSON.stringify(before.config) === JSON.stringify(bench.config) ? 'the same' : 'another');
    // The one before: the bench is as it was said then, by the very value that was kept, and what is kept for it follows.
    expect(bench.put(said)).toBe(true);
    expect(bench.config).toBe(said);
    expect(bench.robot(key)).toMatchObject({ label: 'Bench arm', role: 'follower', place: onFloor(0.5, 0) });
    expect([...storage.kept.values()].join()).not.toContain('standalone');
    // What is said already is no change, though it be another value that says the same.
    expect(bench.put(structuredClone(said))).toBe(false);
    expect(bench.config).toBe(said);
    // As found: nothing said.
    expect(bench.put(found)).toBe(true);
    expect(bench.robot(key)!.label).toBe(label);
    expect(told).toEqual(['another', 'another']);
  });
});

describe('what was said about a bench, over time', () => {
  it('is another value after each change and never the one before altered, so that what it was can be kept and put back', () => {
    const storage = memoryStorage();
    const bench = new Bench(storage);
    bench.noteFrame(frame());
    const key = robotKey(busAt('/dev/ttyACM4'));
    const before = bench.robot(key)!.label;
    // Each configuration the bench has in turn, kept by whoever wants to go back to it, with what it said written out as it was kept.
    const kept: { config: typeof bench.config; said: string }[] = [];
    const keep = (): void => {
      kept.push({ config: bench.config, said: JSON.stringify(bench.config) });
    };
    keep();
    expect(bench.apply([{ op: 'set', key, change: { label: 'Bench arm', place: { at: { x: 0.5, y: 0, z: 0 } } } }])).toEqual([]);
    keep();
    expect(bench.apply([{ op: 'set', key, change: { role: 'standalone' } }])).toEqual([]);
    keep();
    expect(bench.robot(key)).toMatchObject({ label: 'Bench arm', role: 'standalone', place: onFloor(0.5, 0) });
    // An operation that cannot be made changes nothing: the bench says what it said.
    expect(bench.apply([{ op: 'spin' }])).toEqual(['operation 1: "spin" is not an operation']);
    expect(bench.config).toEqual(kept[2]!.config);
    // Three values, each its own, and none of them reached into by the changes made after it.
    expect(new Set(kept.map((one) => one.config)).size).toBe(3);
    expect(kept.map((one) => JSON.stringify(one.config))).toEqual(kept.map((one) => one.said));
    // Back one, and back to the first: the bench is as it was said then.
    expect(bench.put(kept[1]!.config)).toBe(true);
    expect(bench.robot(key)).toMatchObject({ label: 'Bench arm', role: 'follower', place: onFloor(0.5, 0) });
    expect(bench.put(kept[0]!.config)).toBe(true);
    expect(bench.robot(key)!.label).toBe(before);
    // Forward again is the same: the one that was said after it, put.
    expect(bench.put(kept[1]!.config)).toBe(true);
    expect(bench.robot(key)!.label).toBe('Bench arm');
    // A change made from there leaves what was kept as it was, the one gone back from too.
    expect(bench.apply([{ op: 'set', key, change: { label: 'Other' } }])).toEqual([]);
    expect(kept.map((one) => JSON.stringify(one.config))).toEqual(kept.map((one) => one.said));
    // What is kept for the bench in its store follows what is shown.
    expect([...storage.kept.values()].join()).toContain('Other');
    bench.put(kept[1]!.config);
    expect([...storage.kept.values()].join()).not.toContain('Other');
  });

  it('keeps one bench identity when buses or cameras exist and falls back to DOGZILLA only where a station has neither', () => {
    const storage = memoryStorage();
    const dogzillaEntry = {
      queueId: '/st/yahboom-dogzilla-lite/inference',
      queueType: 'QDT_YAHBOOM_DOGZILLA_LITE_INFERENCE',
      skipped: false,
      error: null,
      data: {
        devices: [
          {
            device: { portName: '/dev/ttyAMA0', serialNumber: 'dog-1', firmwareVersion: 'L3.1.9', model: 2 },
            status: { batteryLevel: 88, servoPositions: Array(15).fill(128), servoAngles: Array(15).fill(0), orientation: { roll: 0, pitch: 0, yaw: 0 } },
            isConnected: true,
          },
        ],
      },
    };

    // Save a bench configuration on a station with buses (and no DOGZILLA yet).
    const before = new Bench(storage);
    before.noteFrame(frame());
    const armKey = robotKey(busAt('/dev/ttyACM4'));
    expect(before.apply([{ op: 'set', key: armKey, change: { label: 'Saved arm' } }])).toEqual([]);
    expect(storage.kept.size).toBe(1);

    // A later connection where the DOGZILLA is present uses the exact same storage key (no split copy).
    const withDogzilla: FrameLike = { ...frame(), entries: [...frame().entries, dogzillaEntry] };
    const after = new Bench(storage);
    after.noteFrame(withDogzilla);
    expect(after.robot(armKey)?.label).toBe('Saved arm');
    expect(after.robot('dogzilla:/dev/ttyAMA0')?.model).toBe('dogzilla-lite');
    expect(after.apply([{ op: 'set', key: 'dogzilla:/dev/ttyAMA0', change: { label: 'Spot' } }])).toEqual([]);
    expect(storage.kept.size).toBe(1);

    // If the DOGZILLA is missing from a later first frame, the same single copy is still loaded.
    const withoutDogAgain = new Bench(storage);
    withoutDogAgain.noteFrame(frame());
    expect(withoutDogAgain.robot(armKey)?.label).toBe('Saved arm');
    expect(withoutDogAgain.config.things['dogzilla:/dev/ttyAMA0']?.label).toBe('Spot');

    // A DOGZILLA-only station (no buses, no cameras) falls back to identifying by the DOGZILLA.
    const dogOnlyStorage = memoryStorage();
    const dogOnlyFrame: FrameLike = { id: 1n, entries: [dogzillaEntry] };
    const firstRun = new Bench(dogOnlyStorage);
    firstRun.noteFrame(dogOnlyFrame);
    expect(firstRun.apply([{ op: 'set', key: 'dogzilla:/dev/ttyAMA0', change: { label: 'Rover' } }])).toEqual([]);
    expect(dogOnlyStorage.kept.size).toBe(1);
    const secondRun = new Bench(dogOnlyStorage);
    secondRun.noteFrame(dogOnlyFrame);
    expect(secondRun.robot('dogzilla:/dev/ttyAMA0')?.label).toBe('Rover');
  });
});
