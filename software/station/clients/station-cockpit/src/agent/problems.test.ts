import { describe, expect, it } from 'vitest';
import type { BusFacts, DogzillaFacts, LampFacts, MotorFacts } from '../bench/facts.ts';
import { DEFAULT_SERVO_ANGLES, DEFAULT_SERVO_POSITIONS } from '../robot/devices.mjs';
import { MOTION } from '../bench/motion.ts';
import type { Panel } from '../console/panels.ts';
import { component, row } from '../layout/tree.ts';
import { narrowed, problemLine, problemsOf, screenProblems, siteProblems, sitesPlacedNowhere, wrongSaid, type Problem, type SiteSeen } from './problems.ts';

const BUS = '5A00000001|/dev/ttyACM0';

/** A servo at rest and well: calibrated, 12 V, cool, a fresh reading. */
const motor = (id: number, change: Partial<Omit<MotorFacts, 'live'>> & { live?: Partial<NonNullable<MotorFacts['live']>> | null } = {}): MotorFacts => ({
  id,
  range: { min: 1000, max: 3000, calibrated: true },
  ageMs: 0,
  error: null,
  ...change,
  live:
    change.live === null
      ? null
      : { position: 2000, velocity: 0, current: 10, voltageDecivolts: 120, voltageMinDecivolts: 110, voltageMaxDecivolts: 140, temperatureC: 34, torque: false, moving: false, status: 0, goal: 2000, ...change.live },
});

const bus = (motors: MotorFacts[]): BusFacts => ({ key: BUS, device: 'st3215', port: '/dev/ttyACM0', adapter: '5A00000001', vid: null, pid: null, baud: null, product: null, motors, listed: motors.map((one) => one.id), voltageDecivolts: 120 });

/** A site where nothing is wrong: its station heard a moment ago, one arm of three joints drawn, one camera placed and live. */
const site = (change: Partial<SiteSeen> = {}): SiteSeen => ({
  id: 'bench-a',
  station: 'connected',
  frameAgeMs: 20,
  fresh: true,
  queues: [{ id: 'st3215/inference', type: 'QDT_ST3215_INFERENCE', state: 'read', error: null }],
  buses: [bus([motor(1), motor(2), motor(3)])],
  robots: [{ key: `bus:${BUS}`, label: 'Arm', jointMotors: [1, 2, 3] }],
  drawn: [{ key: `bus:${BUS}`, label: 'Arm', hidden: false, waiting: null }],
  cameras: [{ key: 'camera:EA0000001', label: 'Camera 1', placed: true, hidden: false, showing: 'live', stream: { state: 'live', reason: null } }],
  notes: [],
  configProblems: [],
  ...change,
});

const said = (problems: readonly Problem[]): string[] => problems.map((problem) => problem.said);

describe('what is wrong on a site', () => {
  it('is nothing where the station is heard, the servos are well and everything is drawn and placed', () => {
    // Catches a judgement that fires on a healthy bench: the list an agent reads first must be empty when all is well.
    expect(siteProblems(site(), () => true)).toEqual([]);
  });

  it('says a station that is not connected, and readings gone stale, in the session\'s own words', () => {
    // Catches a console that describes a station it lost as if it were heard: every reading told is then an old one.
    expect(siteProblems(site({ station: 'reconnecting', fresh: false }))).toEqual([{ site: 'bench-a', said: 'the station is not connected (reconnecting): what is told of it is as the console last heard it' }]);
    expect(said(siteProblems(site({ fresh: false, frameAgeMs: 4210.4 })))).toEqual(["the station's readings are 4210 ms old: not fresh enough to move a joint from"]);
    expect(said(siteProblems(site({ fresh: false, frameAgeMs: null })))).toEqual(['the station is connected and has sent no frame yet']);
  });

  it('says a queue the console could not read, and what was wrong in the configuration kept for the bench', () => {
    // Catches a part of the station that silently is not there: its queue failed to decode, and nothing built from it is shown.
    const problems = siteProblems(
      site({ queues: [{ id: 'usbvideo/EA0000001', type: 'QDT_USB_VIDEO_FRAMES', state: 'failed', error: 'a frame of 3 bytes' }], configProblems: ['"things" names bus:9|9, which the station does not have'] }),
    );
    expect(said(problems)).toEqual([
      "the station's queue usbvideo/EA0000001 (QDT_USB_VIDEO_FRAMES) could not be read: a frame of 3 bytes",
      'the configuration kept for the bench: "things" names bus:9|9, which the station does not have',
    ]);
  });

  it('says the queues of a kind the console cannot decode, as the screen does, in one line', () => {
    // Catches the screen saying "4 queues could not be read" while what is wrong said nothing: a real station sends
    // queues of types no decoder here knows, and the two judged them apart.
    const problems = siteProblems(
      site({
        queues: [
          { id: 'home/lights-a', type: '60', state: 'undecodable', error: 'no decoder for queue type 60' },
          { id: 'home/lights-b', type: '61', state: 'undecodable', error: 'no decoder for queue type 61' },
          { id: 'home/lights-c', type: '60', state: 'undecodable', error: 'no decoder for queue type 60' },
          { id: 'usbvideo/EA0000001', type: 'QDT_USB_VIDEO_FRAMES', state: 'read', error: null },
        ],
      }),
    );
    expect(said(problems)).toEqual(["the station's queues home/lights-a (60), home/lights-b (61) and home/lights-c (60) are of a kind this console cannot decode: what they carry is not shown"]);
    expect(problems[0]).toEqual({ site: 'bench-a', said: expect.any(String) });
  });

  it('names a queue by its address without the device, as the screen does', () => {
    // Catches a notice that only counted: "1 queue is of a kind this console cannot decode" left a person to ask which, twice.
    const device = '/0123456789abcdef';
    const queues = [
      { id: `${device}/st3215/inference`, type: 'QDT_ST3215_INFERENCE', state: 'read' as const, error: null },
      { id: `${device}/desk-fan/rx`, type: 'type 99', state: 'undecodable' as const, error: 'no decoder for data type 99' },
      { id: `${device}/usbvideo/EA0000001`, type: 'QDT_USB_VIDEO_FRAMES', state: 'failed' as const, error: 'a frame of 3 bytes' },
    ];
    expect(said(siteProblems(site({ queues })))).toEqual([
      "the station's queue usbvideo/EA0000001 (QDT_USB_VIDEO_FRAMES) could not be read: a frame of 3 bytes",
      "the station's queue desk-fan/rx (type 99) is of a kind this console cannot decode: what it carries is not shown",
    ]);
  });

  it('says the bench\'s notes that cannot be right or probably are not, about the thing each is about, and none it only assumed', () => {
    // Catches an assumption told as a problem (every default bench would have one), and a warning told without what it is about.
    const problems = siteProblems(
      site({
        notes: [
          { level: 'info', about: 'bench', text: 'the bench is laid out by default' },
          { level: 'warn', about: `bus:${BUS}`, text: 'is taken to be a follower with nothing to say so' },
          { level: 'error', about: 'camera:EA0000001', text: 'Camera 1 is said to be on a link its robot does not have' },
          { level: 'warn', about: 'bench', text: 'two robots stand in one place' },
        ],
      }),
    );
    expect(problems).toEqual([
      { site: 'bench-a', robot: 'Arm', said: 'Arm: is taken to be a follower with nothing to say so' },
      { site: 'bench-a', camera: 'Camera 1', said: 'Camera 1 is said to be on a link its robot does not have' },
      { site: 'bench-a', said: 'two robots stand in one place' },
    ]);
  });

  it('says a robot the console has not drawn, with how far it got, and not one a person hid', () => {
    // Catches an agent aiming a camera at a robot the screen does not show yet, and a hidden robot reported as missing.
    const waiting = 'its description could not be read: 404';
    expect(siteProblems(site({ drawn: [{ key: `bus:${BUS}`, label: 'Arm', hidden: false, waiting }] }))).toEqual([{ site: 'bench-a', robot: 'Arm', said: 'Arm is not drawn: its description could not be read: 404' }]);
    expect(siteProblems(site({ drawn: [{ key: `bus:${BUS}`, label: 'Arm', hidden: true, waiting }] }))).toEqual([]);
  });

  it('says each servo\'s troubles as a move judges them, about its joint, a sentence a joint', () => {
    // Catches a second threshold beside the one a move refuses by: what is said to be wrong is exactly what a move would be refused for.
    // The joint is given as a call takes it, its number here, and said as the console says a joint it has no description of: by its motor.
    const hot = MOTION.temperatureGuardC + 6;
    const problems = siteProblems(site({ buses: [bus([motor(1), motor(2, { live: { status: 8, temperatureC: hot } }), motor(3, { range: { min: 0, max: 4095, calibrated: false } })])] }));
    expect(problems).toEqual([
      { site: 'bench-a', robot: 'Arm', joint: 2, said: `Arm's motor 2: motor 2 has status 8; clear the fault before moving it; motor 2 is ${hot} C, above ${MOTION.temperatureGuardC} C` },
      { site: 'bench-a', robot: 'Arm', joint: 3, said: "Arm's motor 3: motor 3 has no calibrated range; the console will not guess where it may go" },
    ]);
  });

  it('says once of the robot what every servo of its bus shares, and of each servo only what is its own', () => {
    // Catches a sagging bus told six times over, a line a servo, with the one servo that is also hot lost among them.
    const sagging = { voltageDecivolts: 96 };
    const problems = siteProblems(site({ buses: [bus([motor(1, { live: sagging }), motor(2, { live: { ...sagging, voltageDecivolts: 94, temperatureC: MOTION.temperatureGuardC + 1 } }), motor(3, { live: sagging })])] }));
    expect(problems).toEqual([
      { site: 'bench-a', robot: 'Arm', said: 'Arm: all 3 of its servos read below their voltage floor: the lowest 9.4 V, its floor 11.0 V' },
      { site: 'bench-a', robot: 'Arm', joint: 2, said: `Arm's motor 2: motor 2 is ${MOTION.temperatureGuardC + 1} C, above ${MOTION.temperatureGuardC} C` },
    ]);
    // A bus nothing was ever calibrated on, and one the station reads nothing of.
    const raw = { range: { min: 0, max: 4095, calibrated: false } };
    expect(said(siteProblems(site({ buses: [bus([motor(1, raw), motor(2, raw), motor(3, raw)])] })))).toEqual(['Arm: none of its 3 servos has a calibrated range; the console will not guess where they may go']);
    expect(said(siteProblems(site({ buses: [bus([motor(1, { live: null }), motor(2, { live: null }), motor(3, { live: null })])] })))).toEqual(['Arm: the station has no reading for any of its 3 servos']);
  });

  it('does not say a servo draws current while it moves, which the guard is not about', () => {
    // Catches every joint in motion reported as a fault: the guard is of a servo at rest.
    const drawing = { current: MOTION.currentGuardMa + 200 };
    expect(siteProblems(site({ buses: [bus([motor(1, { live: { ...drawing, moving: true } }), motor(2), motor(3)])] }))).toEqual([]);
    expect(said(siteProblems(site({ buses: [bus([motor(1, { live: drawing }), motor(2), motor(3)])] })))).toEqual([`Arm's motor 1: motor 1 draws ${MOTION.currentGuardMa + 200} mA at rest`]);
  });

  it('says a servo of a bus that is no robot of the bench by its bus and motor', () => {
    // Catches a fault on a bus the bench does not know dropped for want of a robot to say it of.
    expect(siteProblems(site({ robots: [], drawn: [], buses: [bus([motor(7, { error: 'a checksum error' }), motor(8)])] }))).toEqual([{ site: 'bench-a', said: `bus ${BUS}, motor 7: motor 7 reports a checksum error` }]);
  });

  it('says a camera nothing places, and one a panel shows that has no frame, with what its stream says', () => {
    // Catches a camera drawn nowhere on the bench taken for one that is, and a black panel with nothing said of why.
    const camera = { key: 'camera:EA0000001', label: 'Camera 1', hidden: false };
    const unplaced = site({ cameras: [{ ...camera, placed: false, showing: 'live', stream: { state: 'live', reason: null } }] });
    expect(siteProblems(unplaced)).toEqual([{ site: 'bench-a', camera: 'Camera 1', said: 'nothing says where Camera 1 is: it is shown live, and is not on the bench' }]);
    const dark = site({ cameras: [{ ...camera, placed: true, showing: 'nothing', stream: { state: 'failed', reason: 'the decoder does not take this format' } }] });
    expect(said(siteProblems(dark, () => true))).toEqual(['Camera 1 shows no frame: its stream is failed (the decoder does not take this format)']);
    expect(said(siteProblems(site({ cameras: [{ ...camera, placed: true, showing: 'nothing', stream: null }] }), () => true))).toEqual(['Camera 1 shows no frame: no stream of it runs yet']);
    // A camera no panel shows has no picture to miss, and one a person hid is left alone.
    expect(siteProblems(dark)).toEqual([]);
    expect(siteProblems(site({ cameras: [{ ...camera, hidden: true, placed: false, showing: 'nothing', stream: null }] }), () => true)).toEqual([]);
  });

  it('names a thing by its key where another has its label, as a call must', () => {
    // Catches a problem that names "Arm" on a bench of two arms called that: the agent's next read is refused as naming two.
    const other = '5A00000002|/dev/ttyACM1';
    const problems = siteProblems(
      site({
        robots: [
          { key: `bus:${BUS}`, label: 'Arm', jointMotors: [1, 2, 3] },
          { key: `bus:${other}`, label: 'Arm', jointMotors: [1] },
        ],
        drawn: [
          { key: `bus:${BUS}`, label: 'Arm', hidden: false, waiting: 'reading its description' },
          { key: `bus:${other}`, label: 'Arm', hidden: false, waiting: null },
        ],
      }),
    );
    expect(problems).toEqual([{ site: 'bench-a', robot: `bus:${BUS}`, said: 'Arm is not drawn: reading its description' }]);
  });
});

describe('what is wrong with a site\'s Wi-Fi lamps', () => {
  const lamp = (address: string, change: Partial<LampFacts> = {}): LampFacts => ({
    id: `wifi-lamp/${address}/rx`,
    device: '',
    address,
    online: true,
    signal: 'state',
    command: null,
    error: null,
    light: { ok: true, mode: 'solid', color: '#ffaa00', brightness: 40, modes: ['off', 'solid'] },
    ...change,
  });

  it('is nothing of a lamp its station reaches, whatever its light is', () => {
    // Catches a lamp that is off, or dark, told as a fault: an unlit lamp is a lamp doing as it was asked.
    expect(siteProblems(site({ lamps: [lamp('192.0.2.10'), lamp('192.0.2.11', { light: { ok: true, mode: 'off', color: '', brightness: 0, modes: [] } })] }))).toEqual([]);
  });

  it('says a lamp the station cannot reach, and one whose light does not work, each about that lamp', () => {
    // Catches a light told as it was hours ago with nothing to say so: a lamp that went away keeps its last reading.
    const problems = siteProblems(
      site({
        lamps: [
          lamp('192.0.2.10', { online: false, signal: 'unreachable', error: 'connection timed out' }),
          lamp('192.0.2.11', { light: { ok: false, mode: 'solid', color: '#ffaa00', brightness: 40, modes: [] } }),
        ],
      }),
    );
    expect(problems).toEqual([
      { site: 'bench-a', lamp: '192.0.2.10', said: 'the station cannot reach Wi-Fi lamp 192.0.2.10 (connection timed out): what is told of it is as it was last read' },
      { site: 'bench-a', lamp: '192.0.2.11', said: 'Wi-Fi lamp 192.0.2.11 says its light does not work' },
    ]);
    // A read of a robot's servos, or of a camera, has nothing of a lamp; a read of the whole site has.
    expect(narrowed(problems, { site: 'bench-a' }, ['robot', 'joint'])).toEqual([]);
    expect(narrowed(problems, { site: 'bench-a', robot: 'Arm' })).toEqual([]);
    expect(narrowed(problems, { site: 'bench-a', camera: 'Camera 1' })).toEqual([]);
    expect(narrowed(problems, { site: 'bench-a' })).toHaveLength(2);
    expect(narrowed(problems, { site: 'bench-a' }, ['lamp'])).toHaveLength(2);
  });
});

describe('what is wrong with a site\'s DOGZILLA robots', () => {
  const dog = (change: Partial<DogzillaFacts> = {}): DogzillaFacts => ({
    id: '/st/yahboom-dogzilla-lite/inference',
    device: 'st',
    port: '/dev/ttyAMA0',
    serial: 'dog-1',
    model: 'dogzilla-lite',
    firmware: 'L3.1.9',
    connected: true,
    battery: 80,
    roll: 0,
    pitch: 0,
    yaw: 0,
    positions: [...DEFAULT_SERVO_POSITIONS],
    angles: [...DEFAULT_SERVO_ANGLES],
    stampMs: 1000,
    ageMs: 20,
    ...change,
  });

  const dogRobot = {
    key: 'dogzilla:/dev/ttyAMA0',
    label: 'DOGZILLA Lite',
    jointMotors: [],
    joints: [
      { name: 'FL_thigh_joint', type: 'revolute' as const, parent: 'FL_hip', child: 'FL_thigh', origin: { xyz: [0, 0, 0] as [number, number, number], rpy: [0, 0, 0] as [number, number, number] }, axis: [0, 1, 0] as [number, number, number], lower: -1.1, upper: 1.1 },
    ],
  };

  it('reports disconnected, stale, and out-of-limits joints, and judges no battery threshold', () => {
    // Low battery produces NO problem: the driver judges none.
    expect(siteProblems(site({ robots: [dogRobot], drawn: [], dogzillas: [dog({ battery: 2 })] }))).toEqual([]);

    // Disconnected
    expect(siteProblems(site({ robots: [dogRobot], drawn: [], dogzillas: [dog({ connected: false })] }))).toEqual([
      { site: 'bench-a', robot: 'DOGZILLA Lite', said: 'DOGZILLA Lite: its driver reports it disconnected; what is told of it is as it was last read' },
    ]);

    // Stale readings
    expect(siteProblems(site({ robots: [dogRobot], drawn: [], dogzillas: [dog({ ageMs: MOTION.oldestReadingMs + 200 })] }))).toEqual([
      { site: 'bench-a', robot: 'DOGZILLA Lite', said: `DOGZILLA Lite: its readings are ${MOTION.oldestReadingMs + 200} ms old, gone stale` },
    ]);

    // Out-of-limits joint
    const extreme = [...DEFAULT_SERVO_ANGLES];
    extreme[1] = 150;
    const problems = siteProblems(site({ robots: [dogRobot], drawn: [], dogzillas: [dog({ angles: extreme })] }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ site: 'bench-a', robot: 'DOGZILLA Lite', joint: 'FL_thigh_joint' });
    expect(problems[0]!.said).toContain('outside the description\'s limits');
  });
});

describe('what is wrong on the screen', () => {
  const panel = (change: Partial<Panel>): Panel => ({ site: 'bench-a', kind: 'bench', name: 'bench', rect: null, empty: null, ...change });
  const tree = row([component('bench'), component('signals')]);

  it('says each panel that shows nothing with why, by the name the line drawing gives it', () => {
    // Catches an empty panel no read admits to: the agent set a tree, the tree is as set, and a tile of it is blank.
    const panels = [panel({}), panel({ kind: 'signals', name: 'signals', empty: 'no signal is shown as a lane' }), panel({ kind: 'robot', key: 'bus:9|9', name: 'robot bus:9|9', empty: 'the site shows no robot bus:9|9' })];
    expect(screenProblems(panels, tree, ['bench-a'])).toEqual([
      { site: 'bench-a', panel: 'signals', said: 'panel signals shows nothing: no signal is shown as a lane' },
      { site: 'bench-a', panel: 'robot bus:9|9', said: 'panel robot bus:9|9 shows nothing: the site shows no robot bus:9|9' },
    ]);
  });

  it('says a site the tree places nowhere, where the console shows several', () => {
    // Catches a second site attached and never seen: the tree made before it names only the first.
    expect(sitesPlacedNowhere(tree, ['bench-a'])).toEqual([]);
    expect(sitesPlacedNowhere(tree, ['bench-a', 'bench-b'])).toEqual(['bench-b']);
    expect(screenProblems([], tree, ['bench-a', 'bench-b'])).toEqual([{ site: 'bench-b', said: 'the tree places none of its components: they are placed with {"site":"bench-b"}' }]);
    const both = row([component('bench'), component('bench', undefined, {}, undefined, 'bench-b')]);
    expect(sitesPlacedNowhere(both, ['bench-a', 'bench-b'])).toEqual([]);
  });

  it('is told with the sites\' own problems as one list, a site at a time, a camera judged dark only where a panel shows it', () => {
    // Catches two lists that disagree: a read of the console and a read of the layout must be narrowing the same one.
    const dark = { key: 'camera:EA0000001', label: 'Camera 1', placed: true, hidden: false, showing: 'nothing' as const, stream: null };
    const sites = [site({ cameras: [dark] }), site({ id: 'bench-b', cameras: [dark], station: 'closed', fresh: false })];
    const panels = [panel({}), panel({ kind: 'camera', key: 'camera:EA0000001', name: 'camera camera:EA0000001' })];
    expect(problemsOf(sites, panels, tree)).toEqual([
      { site: 'bench-a', camera: 'Camera 1', said: 'Camera 1 shows no frame: no stream of it runs yet' },
      { site: 'bench-b', said: 'the station is not connected (closed): what is told of it is as the console last heard it' },
      { site: 'bench-b', said: 'the tree places none of its components: they are placed with {"site":"bench-b"}' },
    ]);
  });
});

describe('the list, narrowed to what a read is about', () => {
  const all: Problem[] = [
    { site: 'bench-a', said: 'the station is not connected (closed)' },
    { site: 'bench-a', robot: 'Arm', said: 'Arm is not drawn' },
    { site: 'bench-a', robot: 'Arm', joint: 2, said: "Arm's joint 2: hot" },
    { site: 'bench-a', robot: 'Arm', joint: 'wrist', said: "Arm's wrist: a fault" },
    { site: 'bench-a', robot: 'Lamp', joint: 1, said: "Lamp's joint 1: a fault" },
    { site: 'bench-a', camera: 'Camera 1', said: 'nothing says where Camera 1 is' },
    { site: 'bench-a', panel: 'signals', said: 'panel signals shows nothing' },
    { site: 'bench-b', robot: 'Arm', said: 'Arm is not drawn' },
  ];

  it('keeps a site\'s problems for the site, and a site\'s own under any robot or joint of it', () => {
    // Catches "nothing is wrong with the arm" said of an arm whose station is away.
    expect(narrowed(all, { site: 'bench-b' })).toEqual([all[7]]);
    expect(narrowed(all, { site: 'bench-a', robot: 'Lamp' })).toEqual([all[0], all[4]]);
    expect(narrowed(all, { site: 'bench-a', robot: 'Arm' })).toEqual([all[0], all[1], all[2], all[3]]);
  });

  it('keeps a robot\'s own problem under any joint of it, and no other joint\'s', () => {
    // Catches a joint read told of its neighbour's fault, and one not told that its robot is not drawn.
    expect(narrowed(all, { site: 'bench-a', robot: 'Arm', joint: 'wrist' })).toEqual([all[0], all[1], all[3]]);
    expect(narrowed(all, { site: 'bench-a', robot: 'Arm', joint: 2 })).toEqual([all[0], all[1], all[2]]);
  });

  it('keeps only the kinds of thing a read tells of, and always the site\'s own', () => {
    // Catches a read of the servos that lists a camera's place and a panel's emptiness, which it tells nothing of.
    expect(narrowed(all, { site: 'bench-a' }, ['robot', 'joint'])).toEqual([all[0], all[1], all[2], all[3], all[4]]);
    expect(narrowed(all, { site: 'bench-a' }, ['panel'])).toEqual([all[0], all[6]]);
    expect(narrowed(all, {}, [])).toEqual([all[0]]);
    expect(narrowed(all, {})).toEqual(all);
  });
});

describe('what is wrong, in words', () => {
  const problems: Problem[] = [
    { site: 'bench-a', robot: 'Arm', said: 'Arm is not drawn: reading its description' },
    { site: 'bench-b', said: 'the station is not connected (closed)' },
  ];

  it('is a line a problem, with its site where the list is of several', () => {
    // Catches two sites' problems told in one list with nothing to tell them apart.
    expect(problemLine(problems[0]!, false)).toBe('Arm is not drawn: reading its description');
    expect(wrongSaid(problems, 'on the console', true)).toBe('What is wrong on the console:\n- [bench-a] Arm is not drawn: reading its description\n- [bench-b] the station is not connected (closed)');
    expect(wrongSaid(problems.slice(0, 1), 'on site bench-a', false)).toBe('What is wrong on site bench-a:\n- Arm is not drawn: reading its description');
  });

  it('says that nothing is wrong in a line, and how many more things are wrong outside what was read', () => {
    // Catches an agent told nothing is wrong with one robot taking it that nothing is wrong.
    expect(wrongSaid([], 'on the console', false)).toBe('Nothing is wrong on the console.');
    expect(wrongSaid([], 'with Arm on site bench-a', false, 1)).toBe('Nothing is wrong with Arm on site bench-a. 1 more thing is wrong elsewhere: console.describe with "detail": "problems" lists it.');
    expect(wrongSaid(problems.slice(0, 1), 'on site bench-a', false, 2).split('\n').at(-1)).toBe('2 more things are wrong elsewhere: console.describe with "detail": "problems" lists them.');
  });
});
