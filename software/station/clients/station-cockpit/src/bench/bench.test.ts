import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Bench, type BenchStorage } from './bench.ts';
import { defaultLabel, defaultPlacements, guessBus } from './defaults.ts';
import { applyOperations, describeBench, EMPTY_BENCH, parseBench, resolveBench, robotKey, type ResolvedRobot } from './document.ts';
import { readFacts, type BusFacts, type FrameLike, type StationFacts } from './facts.ts';
import { servoNorm } from './servo.ts';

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
      a: { x: -0.8, z: -0.35, yaw: 0 },
      c: { x: 0, z: -0.35, yaw: 0 },
      f: { x: 0.8, z: -0.35, yaw: 0 },
      b: { x: -0.4, z: 0.35, yaw: 0 },
      d: { x: 0.4, z: 0.35, yaw: 0 },
      e: { x: 0, z: -0.8, yaw: 0 },
    });
  });
});

describe('the bench put together', () => {
  const bench = resolveBench(facts, EMPTY_BENCH);
  const byPort = (port: string) => bench.robots.find((robot) => robot.bus.port === port)!;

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
    expect(byPort('/dev/ttyACM4').place).toEqual({ x: -0.4, z: -0.35, yaw: 0 });
    expect(byPort('/dev/ttyACM0').place).toEqual({ x: 0.4, z: -0.35, yaw: 0 });
    expect(byPort('/dev/ttyACM2').place).toEqual({ x: -0.4, z: 0.35, yaw: 0 });
    expect(byPort('/dev/ttyACM1').place).toEqual({ x: 0, z: -0.8, yaw: 0 });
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
    expect(text).toContain('bus /dev/ttyACM4 on adapter ADAPTER-A: 8 servos, ids 1 2 3 4 5 6 7 8, 12.2 V; read from 8 servos on 12.2 V. at x -0.40 m, z -0.35 m, turned 0.00 rad.');
    expect(text).toContain('joints: 1 <- motor 1, 2 <- motor 2, 3 <- motor 3, 4 <- motor 4, 5 <- motor 5, 6 <- motor 6, 7 <- motor 7, 8 <- motor 8.');
    expect(text).toContain('Assumed:\n- 33 servos report no range of their own; each is taken to run over its whole turn');
    expect(text).not.toContain('Worth a look');
  });

  it('lets the configuration win, and remembers that it did', () => {
    const key = robotKey(busAt('/dev/ttyACM4'));
    const { config, problems } = applyOperations(EMPTY_BENCH, [{ op: 'set', key, change: { label: 'Bench arm', place: { x: 0.5, z: 0, yaw: 1.57 }, jointMotors: [1, 2, 3, 4, 5, 6, 7, 8] } }]);
    expect(problems).toEqual([]);
    const said = resolveBench(facts, config).robots.find((robot) => robot.key === key)!;
    expect(said).toMatchObject({ label: 'Bench arm', place: { x: 0.5, z: 0, yaw: 1.57 }, origins: { model: 'default', role: 'default', label: 'config', place: 'config' } });
    expect(describeBench(resolveBench(facts, config), facts)).toContain('1. Bench arm: ElRobot follower; model by default, role by default, named as configured, placed as configured');
  });

  it('takes a role from the station where its mirroring names the bus, over what the voltage says', () => {
    const configured: StationFacts = { ...facts, mirroring: [{ uniqueId: '/dev/ttyACM0', mode: 'leader', busType: 2 }] };
    const robot = resolveBench(configured, EMPTY_BENCH).robots.find((entry) => entry.bus.port === '/dev/ttyACM0')!;
    expect(robot).toMatchObject({ role: 'leader', origins: { role: 'station' } });
    expect(describeBench(resolveBench(configured, EMPTY_BENCH), configured)).toContain('mirroring for 1 bus');
  });

  it('says what cannot be right and what probably is not', () => {
    const key = robotKey(busAt('/dev/ttyACM4'));
    const lamp = robotKey(busAt('/dev/ttyACM1'));
    const { config } = applyOperations(EMPTY_BENCH, [
      { op: 'set', key: 'bus:gone|/dev/ttyUSB9', change: { label: 'Old arm' } },
      { op: 'link', from: key, to: 'bus:nobody|/dev/x' },
      { op: 'setCamera', key: 'camera:/d/usbvideo/1', change: { mountedOn: 'bus:nobody|/dev/x' } },
    ]);
    const withCamera: StationFacts = { ...facts, cameras: [{ id: '/d/usbvideo/1', device: 'd', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }] };
    const resolved = resolveBench(withCamera, config);
    expect(resolved.links).toEqual([]);
    expect(resolved.cameras[0]).toMatchObject({ label: 'Camera 1', mountedOn: 'bus:nobody|/dev/x', place: null, mount: { link: null } });
    expect(resolved.notes.map((note) => [note.level, note.text])).toEqual([
      ['error', 'the link from bus:ADAPTER-A|/dev/ttyACM4 to bus:nobody|/dev/x names a robot that is not on the bench'],
      ['warn', 'the configuration describes a robot the station does not report; it is kept for when it does'],
      ['error', 'Camera 1 is said to be mounted on bus:nobody|/dev/x, which is not a robot on the bench'],
      ['info', '33 servos report no range of their own; each is taken to run over its whole turn'],
    ]);
    const text = describeBench(resolved, withCamera);
    expect(text).toContain('Worth a look:\n- cannot be right: the link from');
    expect(text).toContain('- probably not right: the configuration describes a robot');
    expect(text).toContain(
      "1. Camera 1: QDT_USB_VIDEO_FRAMES in /d/usbvideo/1; mounted on bus:nobody|/dev/x (as configured), about where on it nothing can say, the console having no description of that robot; named by default.",
    );
    void lamp;
    // A camera nothing places is said to be nowhere, each on its own, and is not on the bench.
    const { config: bare } = applyOperations(EMPTY_BENCH, []);
    const nowhere = resolveBench(withCamera, bare);
    expect(nowhere.cameras[0]).toMatchObject({ mountedOn: null, place: null, origins: { mountedOn: 'default', mount: 'default', place: 'default', height: 'default', pitch: 'default' } });
    expect(nowhere.notes.map((note) => note.text)).toContain('nothing says where Camera 1 is: it is shown live, and is not on the bench');
    expect(describeBench(nowhere, withCamera)).toContain('1. Camera 1: QDT_USB_VIDEO_FRAMES in /d/usbvideo/1; nowhere anything says: shown live, and not on the bench; named by default.');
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
      { op: 'set', key: 'bus:a|1', change: { place: { x: Number.NaN, z: 0, yaw: 0 } } },
      { op: 'set', key: 'bus:a|1', change: { place: { x: 0, z: 40, yaw: 0 } } },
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
      'operation 2: "colour" is not something a robot is described by',
      'operation 3: "so100" is not a robot the console knows',
      'operation 4: a place\'s x is not a number',
      'operation 5: a place\'s z is further than 20 m from the middle of the bench',
      'operation 6: jointMotors is a list of motor ids, whole numbers above zero, none twice',
      'operation 7: "boss" is not a role: leader, follower or standalone',
      'operation 8: nothing is said about it',
      'operation 9: "key" is not the key of a robot',
      'operation 11: "breathe" is not an operation',
      'operation 12 is not an operation',
      'operation 13: a link goes from one robot\'s key to another\'s',
    ]);
  });

  it('mount a camera on a link of a robot, or stand it on the bench, and refuse what is not there', () => {
    const camera = 'camera:/d/usbvideo/1';
    const lamp = robotKey(busAt('/dev/ttyACM1'));
    const LAMP_LINKS = ['base_link', 'turntable', 'upper_arm', 'forearm', 'neck', 'head'];
    const linksOf = (robot: string) => (robot === lamp ? LAMP_LINKS : null);
    // What a mount is, field by field; one wrong field costs the operation.
    const refused = applyOperations(EMPTY_BENCH, [
      { op: 'setCamera', key: camera, change: { mount: 'head' } },
      { op: 'setCamera', key: camera, change: { mount: { link: 5 } } },
      { op: 'setCamera', key: camera, change: { mount: { at: { x: 0, y: 0 } } } },
      { op: 'setCamera', key: camera, change: { mount: { at: { x: 0, y: 0, z: 30 } } } },
      { op: 'setCamera', key: camera, change: { mount: { rpy: { roll: 0, pitch: 0 } } } },
      { op: 'setCamera', key: camera, change: { mount: { colour: 1 } } },
    ]);
    expect(refused.config).toEqual(EMPTY_BENCH);
    expect(refused.problems).toEqual([
      'operation 1: a mount is described by an object: { "link", "at", "rpy" }',
      'operation 2: a mount\'s "link" is the name of a link of the robot\'s description',
      'operation 3: a mount\'s "at" needs x, y, z, each a number no further from zero than 5',
      'operation 4: a mount\'s "at" needs x, y, z, each a number no further from zero than 5',
      'operation 5: a mount\'s "rpy" needs roll, pitch, yaw, each a number no further from zero than 6.5',
      'operation 6: "colour" is not something a mount is described by',
    ]);
    // A mount is about where on a robot a camera is: with no robot, it is nowhere; and the link has to be one the robot has.
    expect(applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { mount: { link: 'head' } } }], linksOf)).toMatchObject({
      config: EMPTY_BENCH,
      problems: ['operation 1: a mount says where on a robot the camera is; say "mountedOn" with it, or before it'],
    });
    expect(applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { mountedOn: lamp, mount: { link: 'wrist', at: { x: 1, y: 1, z: 1 } } } }], linksOf)).toEqual({
      config: EMPTY_BENCH,
      problems: [`operation 1: ${lamp}'s description has no link "wrist"; its links are ${LAMP_LINKS.join(', ')}`],
    });
    // Where the console has no description of the robot, nothing can say whether the link is one of its links.
    const arm = robotKey(busAt('/dev/ttyACM0'));
    expect(applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { mountedOn: arm, mount: { link: 'anything' } } }]).problems).toEqual([]);

    // On the lamp's head, turned to look down at what is in front of it; the robot named in an operation before.
    const { config, problems } = applyOperations(
      EMPTY_BENCH,
      [
        { op: 'setCamera', key: camera, change: { label: 'Head camera', mountedOn: lamp } },
        { op: 'setCamera', key: camera, change: { mount: { link: 'head', at: { x: 0.02, y: 0.03, z: -0.01 }, rpy: { roll: 0, pitch: 0.5, yaw: 1.5 } } } },
      ],
      linksOf,
    );
    expect(problems).toEqual([]);
    const withCamera: StationFacts = { ...facts, cameras: [{ id: '/d/usbvideo/1', device: 'd', type: 'QDT_USB_VIDEO_FRAMES', pointer: null }] };
    const onHead = resolveBench(withCamera, config).cameras[0];
    expect(onHead).toMatchObject({
      label: 'Head camera',
      mountedOn: lamp,
      mount: { link: 'head', at: { x: 0.02, y: 0.03, z: -0.01 }, rpy: { roll: 0, pitch: 0.5, yaw: 1.5 } },
      place: null,
      origins: { label: 'config', mountedOn: 'config', mount: 'config', place: 'default', height: 'default', pitch: 'default' },
    });
    // It survives being written down and read back.
    expect(parseBench(JSON.parse(JSON.stringify(config)))).toEqual({ config, problems: [] });

    // Named for a robot alone, whereabouts nothing says: the base link, at its origin, turned as the link is, and said to be the console's default.
    const { config: baseOnly } = applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { mountedOn: lamp } }], linksOf);
    const onBase = resolveBench(withCamera, baseOnly).cameras[0];
    expect(onBase).toMatchObject({ mount: { link: 'base_link', at: { x: 0, y: 0, z: 0 }, rpy: { roll: 0, pitch: 0, yaw: 0 } }, origins: { mountedOn: 'config', mount: 'default' } });
    // And `null` takes back what was said about where on the robot.
    const { config: unsaid } = applyOperations(config, [{ op: 'setCamera', key: camera, change: { mount: null } }], linksOf);
    expect(resolveBench(withCamera, unsaid).cameras[0]).toMatchObject({ mount: { link: 'base_link' }, origins: { mount: 'default' } });

    // Standing on the bench: how high, and how far tilted, are the console's defaults where nothing says.
    const stand = applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { place: { x: 1.1, z: 0.7, yaw: -2.4 } } }]).config;
    expect(resolveBench(withCamera, stand).cameras[0]).toMatchObject({
      mountedOn: null,
      place: { x: 1.1, z: 0.7, yaw: -2.4, y: 0.3, pitch: 0 },
      origins: { mountedOn: 'default', mount: 'default', place: 'config', height: 'default', pitch: 'default' },
    });
    const said = applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { place: { x: 1.1, z: 0.7, yaw: -2.4, y: 0.5, pitch: 0.45 } } }]).config;
    expect(resolveBench(withCamera, said).cameras[0]).toMatchObject({ place: { y: 0.5, pitch: 0.45 }, origins: { place: 'config', height: 'config', pitch: 'config' } });
    expect(applyOperations(EMPTY_BENCH, [
      { op: 'setCamera', key: camera, change: { place: { x: 0, z: 0, yaw: 0, y: -1 } } },
      { op: 'setCamera', key: camera, change: { place: { x: 0, z: 0, yaw: 0, pitch: 'down' } } },
    ]).problems).toEqual([
      'operation 1: a camera\'s "y" is its height above the floor, in metres, from 0 to 20',
      'operation 2: a camera\'s "pitch" is how far it is tilted down, in radians, from -6.5 to 6.5',
    ]);

    // Said to be on a robot and to stand on the bench: it is on the robot, and that is probably not what was meant.
    const both = resolveBench(withCamera, applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { mountedOn: lamp, place: { x: 0, z: 0, yaw: 0 } } }], linksOf).config);
    expect(both.cameras[0]).toMatchObject({ mountedOn: lamp, place: null });
    expect(both.notes.map((note) => note.text)).toContain('Camera 1 is said to stand on the bench and to be mounted on Lamp: it is taken to be on the robot');

    // A mount kept from before may name a link the robot turned out not to have.
    const stray = applyOperations(EMPTY_BENCH, [{ op: 'setCamera', key: camera, change: { mountedOn: lamp, mount: { link: 'wrist' } } }]).config;
    const strayNotes = resolveBench(withCamera, stray).notes.map((note) => [note.level, note.text]);
    expect(strayNotes).toEqual(
      expect.arrayContaining([['error', 'Camera 1 is said to be mounted on Lamp\'s link "wrist", which its description does not have; its links are base_link, turntable, upper_arm, forearm, neck, head']]),
    );

    // In words.
    const words = describeBench(both, withCamera);
    expect(words).toContain(
      `1. Camera 1: QDT_USB_VIDEO_FRAMES in /d/usbvideo/1; mounted on ${lamp} (as configured), on its link base_link (by default), at the link's origin, turned as the link is; named by default.`,
    );
    expect(describeBench(resolveBench(withCamera, config), withCamera)).toContain(
      `1. Head camera: QDT_USB_VIDEO_FRAMES in /d/usbvideo/1; mounted on ${lamp} (as configured), on its link head (as configured), x 0.020 m, y 0.030 m, z -0.010 m from the link's origin, turned 0.00, 0.50, 1.50 rad from the link; named as configured.`,
    );
    expect(describeBench(resolveBench(withCamera, said), withCamera)).toContain(
      'standing on the bench at x 1.10 m, z 0.70 m, turned -2.40 rad (as configured), 0.50 m up (as configured), tilted 0.45 rad down (as configured); named by default.',
    );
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
      { op: 'set', key: 'bus:a|1', change: { label: 'Left arm', place: { x: 0.25, z: -0.1, yaw: 3 } } },
      { op: 'link', from: 'bus:a|1', to: 'bus:b|2' },
      { op: 'setCamera', key: 'camera:/d/usbvideo/1', change: { mountedOn: 'bus:a|1' } },
    ]);
    expect(parseBench(JSON.parse(JSON.stringify(config)))).toEqual({ config, problems: [] });
    const handWritten = parseBench({
      version: 2,
      things: { 'bus:a|1': { label: 'Left arm', model: 'so101', speed: 9 }, 'queue:x': { label: 'No' }, 'bus:b|2': 'nothing' },
      cameras: { 'camera:/d/usbvideo/1': { label: 'Wrist', mountedOn: 5 } },
      links: [{ from: 'bus:a|1', to: 'bus:b|2' }, { from: 'bus:a|1', to: 'bus:a|1' }],
    });
    expect(handWritten.config).toEqual({
      version: 1,
      things: { 'bus:a|1': { label: 'Left arm', model: 'so101' } },
      cameras: { 'camera:/d/usbvideo/1': { label: 'Wrist' } },
      links: [{ from: 'bus:a|1', to: 'bus:b|2' }],
    });
    expect(handWritten.problems).toEqual([
      'the configuration is not version 1',
      '"speed" is not something a robot is described by',
      '"queue:x" is not the key of a robot',
      'a robot is described by an object',
      'mountedOn is the key of a robot, or null',
      'operation 2: a link goes from one robot\'s key to another\'s',
    ]);
    expect(parseBench(null)).toEqual({ config: EMPTY_BENCH, problems: ['the configuration is not an object'] });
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
    const motor = robot.bus.motors.find((entry) => entry.id === 1)!;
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
    expect(bench.resolved.robots.find((entry) => entry.key === key)!.bus.motors.find((entry) => entry.id === 1)!.live!.position).toBe(ticks);
  });

  it('gives a robot\'s pose joint by joint from its servos, and holds a joint whose servo is silent', () => {
    const bench = new Bench();
    bench.noteFrame(frame());
    const robot = bench.robot(robotKey(busAt('/dev/ttyACM4'))) as ResolvedRobot;
    const motor4 = robot.bus.motors.find((motor) => motor.id === 4)!;
    const pose = bench.poseOf(robot);
    expect(pose).toHaveLength(8);
    expect(pose[3]).toBeCloseTo(motor4.live!.position / 4095, 6);
    const eighth = robot.bus.motors.find((motor) => motor.id === 8)!.live!.position / 4095;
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
    expect(JSON.parse(storage.kept.get('normacore-cockpit.bench.8759c2e6')!)).toEqual({ version: 1, things: { 'bus:ADAPTER-A|/dev/ttyACM4': { label: 'The red one' } }, cameras: {}, links: [] });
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

  it('checks a mount against the links of the robot as the bench knows it', () => {
    const bench = new Bench();
    // The recorded frame has no camera: one is listed alongside its buses.
    bench.noteFrame(frame());
    const withCamera: FrameLike = { ...frame(), entries: [...frame().entries, { queueId: '/d/usbvideo/1', queueType: 'QDT_USB_VIDEO_FRAMES', skipped: true }] };
    bench.noteFrame(withCamera);
    const lamp = robotKey(busAt('/dev/ttyACM1'));
    const camera = 'camera:/d/usbvideo/1';
    // The lamp is known for what it is, so its links are known: a mount on one of them is made, and on another is not.
    expect(bench.apply([{ op: 'setCamera', key: camera, change: { mountedOn: lamp, mount: { link: 'head' } } }])).toEqual([]);
    expect(bench.robot(lamp)!.device!.links).toContain('head');
    expect(bench.apply([{ op: 'setCamera', key: camera, change: { mount: { link: 'wrist' } } }])).toEqual([
      `operation 1: ${lamp}'s description has no link "wrist"; its links are base_link, turntable, upper_arm, forearm, neck, head`,
    ]);
    expect(bench.resolved.cameras[0].mount.link).toBe('head');
    // Taken back, the camera is on no robot, and so on no link.
    expect(bench.undo()).toBe(true);
    expect(bench.resolved.cameras[0]).toMatchObject({ mountedOn: null, mount: { link: null, at: { x: 0, y: 0, z: 0 } } });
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
    expect(bench.resolved.cameras[0]).toMatchObject({ label: 'Camera 1', mountedOn: null, place: null });
  });
});

describe('what was said about a bench, over time', () => {
  it('keeps what the bench was, so that what was said can be taken back and put again', () => {
    const storage = memoryStorage();
    const bench = new Bench(storage);
    bench.noteFrame(frame());
    const key = robotKey(busAt('/dev/ttyACM4'));
    const before = bench.robot(key)!.label;
    expect(bench.canUndo).toBe(false);
    expect(bench.undo()).toBe(false);
    expect(bench.apply([{ op: 'set', key, change: { label: 'Bench arm', place: { x: 0.5, z: 0, yaw: 0 } } }])).toEqual([]);
    expect(bench.apply([{ op: 'set', key, change: { role: 'standalone' } }])).toEqual([]);
    expect(bench.robot(key)).toMatchObject({ label: 'Bench arm', role: 'standalone', place: { x: 0.5, z: 0, yaw: 0 } });
    // An operation that cannot be made changes nothing, and is nothing to take back.
    expect(bench.apply([{ op: 'spin' }])).toEqual(['operation 1: "spin" is not an operation']);
    expect(bench.undo()).toBe(true);
    expect(bench.robot(key)).toMatchObject({ label: 'Bench arm', role: 'follower', place: { x: 0.5, z: 0, yaw: 0 } });
    expect(bench.undo()).toBe(true);
    expect(bench.robot(key)!.label).toBe(before);
    expect(bench.canUndo).toBe(false);
    expect(bench.redo()).toBe(true);
    expect(bench.robot(key)!.label).toBe('Bench arm');
    // A new way forward closes the old one.
    bench.undo();
    expect(bench.apply([{ op: 'set', key, change: { label: 'Other' } }])).toEqual([]);
    expect(bench.canRedo).toBe(false);
    expect(bench.redo()).toBe(false);
    // What is kept for the bench follows what is shown.
    expect([...storage.kept.values()].join()).toContain('Other');
    bench.undo();
    expect([...storage.kept.values()].join()).not.toContain('Other');
  });
});
