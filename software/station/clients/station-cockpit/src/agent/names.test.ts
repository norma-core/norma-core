import { describe, expect, it } from 'vitest';
import elrobotFollower from '../../../station-viewer/public/devices/elrobot/elrobot_follower.urdf?raw';
import so101Follower from '../../../station-viewer/public/devices/so101/so101_robot_follower.urdf?raw';
import lampUrdf from '../../../../../../hardware/lamp/simulation/nc_lamp.urdf?raw';
import { EMPTY_BENCH, resolveBench } from '../bench/document.ts';
import type { BusFacts, StationFacts } from '../bench/facts.ts';
import { jointTurnings, type PosedRobot, type Turning } from '../bench/frames.ts';
import { placeOf } from '../bench/place.ts';
import { servoNorm } from '../bench/servo.ts';
import type { Orbit } from '../layout/orbit.ts';
import { driveOf } from '../robot/pose.ts';
import { parseUrdf } from '../robot/urdf.ts';
import {
  angleOf,
  anglesBeside,
  degreesOfStep,
  degreesSaid,
  jointNamed,
  jointOfMotor,
  jointsOf,
  linkNamed,
  nameFor,
  placeSaid,
  positionOf,
  readingNamed,
  readingOf,
  robotNamed,
  robotOfBus,
  servoLine,
  signalLabel,
  stationCameraNamed,
  stepBeside,
  targetsNamed,
  thingNamed,
  ticksOfStep,
  travelSaid,
  turnsSaid,
  type NamedJoint,
  type NamedRobot,
  type SeenSignal,
} from './names.ts';

const SITE = 'bench-a';
const QUEUE = 'st3215/inference';

/** A servo bus as a frame reports it: every motor in the middle of a calibrated range of 2,000 ticks, free. */
function bus(adapter: string, port: string, ids: readonly number[]): BusFacts {
  return {
    key: `${adapter}|${port}`,
    device: 'st3215',
    port,
    adapter,
    vid: null,
    pid: null,
    baud: null,
    product: null,
    motors: ids.map((id) => ({
      id,
      range: { min: 1000, max: 3000, calibrated: true },
      live: { position: 2000, velocity: 0, current: 0, voltageDecivolts: 120, voltageMinDecivolts: null, voltageMaxDecivolts: null, temperatureC: 30, torque: false, moving: false, status: 0, goal: 2000 },
      ageMs: 0,
      error: null,
    })),
    listed: [...ids],
    voltageDecivolts: 120,
  };
}

/** The lamp's motors are 11 to 15, so a joint's number is never its motor's; three servos match no model the console knows. */
const LAMP = '5A00000001|/dev/ttyACM0';
const ARM = '5A00000002|/dev/ttyACM1';
const ELROBOT = '5A00000003|/dev/ttyACM2';
const UNKNOWN = '5A00000004|/dev/ttyACM3';
const CAMERA = 'camera:usbvideo/EA0000001/frames';
const THERMAL = 'camera:hikmicro-thermal/EA0000002';

const facts: StationFacts = {
  frameId: '1',
  run: null,
  timeMs: 0,
  servoDevices: [
    {
      id: 'st3215',
      buses: [
        bus('5A00000001', '/dev/ttyACM0', [11, 12, 13, 14, 15]),
        bus('5A00000002', '/dev/ttyACM1', [1, 2, 3, 4, 5, 6]),
        bus('5A00000003', '/dev/ttyACM2', [1, 2, 3, 4, 5, 6, 7, 8]),
        bus('5A00000004', '/dev/ttyACM3', [1, 2, 3]),
      ],
    },
  ],
  dogzillas: [],
  jointQueues: [],
  mirroring: [],
  cameras: [
    { id: 'usbvideo/EA0000001/frames', device: 'usbvideo', type: 'QDT_USB_VIDEO_FRAMES', pointer: null },
    { id: 'hikmicro-thermal/EA0000002', device: 'hikmicro-thermal', type: 'QDT_HIKMICRO_THERMAL', pointer: null },
  ],
  lamps: [],
  queues: [],
};

/** The bench as the console resolves it: a Lamp, an SO-101 follower, an ElRobot follower and an arm of no known model, each as the bench labels it. */
const bench = resolveBench(facts, { ...EMPTY_BENCH, things: { [`bus:${LAMP}`]: { jointMotors: [11, 12, 13, 14, 15] } } });
const resolved: readonly NamedRobot[] = bench.robots;
const [lampUnread, armUnread, elrobotUnread, unknown] = [resolved[0]!, resolved[1]!, resolved[2]!, resolved[3]!];
/** The same robots once the description the station serves has been read. */
const lamp: NamedRobot = { ...lampUnread, joints: parseUrdf(lampUrdf).joints };
const arm: NamedRobot = { ...armUnread, joints: parseUrdf(so101Follower).joints };
const elrobot: NamedRobot = { ...elrobotUnread, joints: parseUrdf(elrobotFollower).joints };
const robots = [lamp, arm, elrobot, unknown];

/** No model the console knows has two joints or two links that differ in case only: a robot made up to have them. */
const twin: NamedRobot = { key: 'bus:5A00000005|/dev/ttyACM4', label: 'Twin', jointMotors: [1, 2], device: { motors: [[{ name: 'Elbow' }], [{ name: 'elbow' }]], links: ['Arm', 'arm'] } };

/** Which way more ticks move a joint, as the bench finds it for a robot drawn: what a line is given to say, and a summary's line. */
const BACK: Turning = { said: 'tip the head back', brief: 'tip the head back' };

const jointOf = (said: unknown, robot: NamedRobot): NamedJoint => {
  const found = jointNamed(said, robot);
  if ('problem' in found) {
    throw new Error(found.problem);
  }
  return found.joint;
};
const shoulder = jointOf('shoulder', lamp);
const gripper = jointOf('rev_motor_08', elrobot);

/** A servo's reading as the catalogue has it. */
const reading = (onBus: string, motor: number, field: string): SeenSignal => ({
  id: `${QUEUE}#buses[${onBus}].motors[${motor}].${field}`,
  path: `buses[${onBus}].motors[${motor}].${field}`,
  label: `${onBus.split('/').at(-1)} · ${motor} · ${field}`,
  servo: { bus: onBus, motor, field },
});
const CPU: SeenSignal = { id: 'system#cpu[0].usage', path: 'cpu[0].usage' };
const seen: SeenSignal[] = [
  CPU,
  ...[11, 12, 13, 14, 15].flatMap((motor) => [reading(LAMP, motor, 'position'), reading(LAMP, motor, 'current')]),
  ...[1, 2, 3, 4, 5, 6].map((motor) => reading(ARM, motor, 'position')),
  ...[1, 2, 3].map((motor) => reading(UNKNOWN, motor, 'position')),
];

describe('a robot by what was said', () => {
  /** The key of the robot found, or the refusal. */
  const named = (said: unknown, among: readonly NamedRobot[] = robots): string => {
    const found = robotNamed(said, among, SITE);
    return 'robot' in found ? found.robot.key : found.problem;
  };

  it('is the bench\'s own: each robot is named as the bench labels it', () => {
    // The rest of this file stands on these labels.
    expect(robots.map((robot) => robot.label)).toEqual(['Lamp', 'SO-101 follower', 'ElRobot follower', 'Arm 1']);
  });

  it('finds it by its label, exactly and then without regard to case', () => {
    expect(named('Lamp')).toBe(`bus:${LAMP}`);
    expect(named(' lamp ')).toBe(`bus:${LAMP}`);
    expect(named('so-101 FOLLOWER')).toBe(`bus:${ARM}`);
    // Catches the wrong one of two robots that differ in case only: said exactly, it is the one so written.
    const twins = [lamp, { ...arm, label: 'lamp' }];
    expect(named('Lamp', twins)).toBe(`bus:${LAMP}`);
    expect(named('lamp', twins)).toBe(`bus:${ARM}`);
  });

  it('goes on finding it by its key, as calls name it today', () => {
    // Catches a call that worked yesterday refused today: the key whole, with "bus:" left off, and qualified with its site.
    expect(named(`bus:${LAMP}`)).toBe(`bus:${LAMP}`);
    expect(named(LAMP)).toBe(`bus:${LAMP}`);
    expect(named(`${SITE}:bus:${LAMP}`)).toBe(`bus:${LAMP}`);
    // A key is its robot's even where another robot is labelled with it.
    expect(named(`bus:${LAMP}`, [lamp, { ...arm, label: `bus:${LAMP}` }])).toBe(`bus:${LAMP}`);
  });

  it('refuses a label two robots share, with the key of each', () => {
    // Catches the first of two Lamps answered, or moved, where the other was meant.
    const twins = [lamp, { ...arm, label: 'Lamp' }, elrobot];
    expect(named('Lamp', twins)).toBe(`more than one robot on site bench-a is called "Lamp"; name it by its key: bus:${LAMP} (Lamp), bus:${ARM} (Lamp)`);
    // Without regard to case two robots may be meant where neither is written so.
    expect(named('LAMP', [lamp, { ...arm, label: 'lamp' }])).toBe(`more than one robot on site bench-a is called "LAMP"; name it by its key: bus:${LAMP} (Lamp), bus:${ARM} (lamp)`);
  });

  it('refuses what names none, with the labels there are', () => {
    expect(named('Lmap')).toBe('there is no robot "Lmap" on site bench-a; its robots are Lamp, SO-101 follower, ElRobot follower, Arm 1');
    expect(named('Lamp', [])).toBe('there is no robot "Lamp" on site bench-a; its robots are none');
    expect(named(42)).toBe('42 is no robot: a robot is its label on the screen ("Lamp"), or its key ("bus:…", "dogzilla:…")');
    expect(named('  ')).toBe('"  " is no robot: a robot is its label on the screen ("Lamp"), or its key ("bus:…", "dogzilla:…")');
  });

  it('is found again by its bus', () => {
    expect(robotOfBus(LAMP, robots)).toBe(lamp);
    expect(robotOfBus('5A00000009|/dev/ttyACM9', robots)).toBeNull();
  });
});

describe('a joint by what was said', () => {
  const named = (said: unknown, robot: NamedRobot): string => {
    const found = jointNamed(said, robot);
    return 'joint' in found ? `${found.joint.name} (joint ${found.joint.number}, motor ${found.joint.motor})` : found.problem;
  };

  it('finds it by its name in the description, with its motor and what degrees need', () => {
    // Catches a joint's number taken for its motor: the lamp's shoulder is joint 2 and motor 12.
    expect(shoulder).toEqual({
      robot: 'Lamp',
      key: `bus:${LAMP}`,
      name: 'shoulder',
      number: 2,
      bus: LAMP,
      motor: 12,
      mirror: false,
      drive: expect.objectContaining({ lower: 0.610865, upper: 1.832596, prismatic: false }),
      range: { min: 1000, max: 3000, calibrated: true },
    });
    expect(named('Shoulder', lamp)).toBe('shoulder (joint 2, motor 12)');
    expect(named('rev_motor_03', elrobot)).toBe('rev_motor_03 (joint 3, motor 3)');
  });

  it('goes on finding it by its number, counted from 1 at the base', () => {
    expect(jointOf(2, lamp)).toEqual(shoulder);
    // The SO-101's joints are named by numbers in its description: the name and the number are the same joint.
    expect(jointOf('3', arm)).toEqual(jointOf(3, arm));
    expect(named('3', arm)).toBe('3 (joint 3, motor 3)');
  });

  it('names a servo that drives several joints by the first, which the others follow', () => {
    // Catches the ElRobot's jaws being taken for joints of their own: one servo closes both and turns the gear, mirrored.
    expect(gripper).toMatchObject({ name: 'rev_motor_08', number: 8, motor: 8, mirror: true });
    expect(jointOf('rev_motor_08_2', elrobot)).toEqual(gripper);
    expect(jointsOf(elrobot).map((joint) => joint.name)).toEqual(['rev_motor_01', 'rev_motor_02', 'rev_motor_03', 'rev_motor_04', 'rev_motor_05', 'rev_motor_06', 'rev_motor_07', 'rev_motor_08']);
  });

  it('refuses a name the description has not, with the names there are', () => {
    expect(named('sholder', lamp)).toBe('Lamp\'s description has no joint "sholder"; its joints are base_yaw, shoulder, elbow, wrist, head_roll');
    // Text is a name and never a number: the lamp has no joint called "2".
    expect(named('2', lamp)).toBe('Lamp\'s description has no joint "2"; its joints are base_yaw, shoulder, elbow, wrist, head_roll');
    for (const number of [0, 6, 1.5]) {
      expect(named(number, lamp)).toBe(`Lamp (bus:${LAMP}) has 5 joints, counted from 1 at the base: base_yaw, shoulder, elbow, wrist, head_roll`);
    }
    expect(named(null, lamp)).toBe('null is no joint: a joint is its name in its robot\'s description ("shoulder"), or its number counted from 1 at the base');
  });

  it('takes numbers only for a robot the console has no description of, and says why', () => {
    // Three servos match no model: its joints have no names, and a number or a motor still finds one.
    expect(named('shoulder', unknown)).toBe(
      `the console has no description of Arm 1 (bus:${UNKNOWN}), so its joints have no names; name one by its number, counted from 1 at the base, or its servo by "bus" and "motor"`,
    );
    expect(jointOf(2, unknown)).toEqual({ robot: 'Arm 1', key: `bus:${UNKNOWN}`, name: null, number: 2, bus: UNKNOWN, motor: 2, mirror: null, drive: null, range: { min: 1000, max: 3000, calibrated: true } });
    expect(named(4, unknown)).toBe(`Arm 1 (bus:${UNKNOWN}) has 3 joints, counted from 1 at the base`);
    // The little a call has of a robot today is such a robot.
    expect(named(1, { key: `bus:${LAMP}`, label: 'Lamp', jointMotors: [11, 12] })).toBe('null (joint 1, motor 11)');
  });

  it('has a name before the description is read, and its limits after', () => {
    expect(jointOf('shoulder', lampUnread)).toEqual({ ...shoulder, drive: null });
  });

  it('is found again by its motor', () => {
    expect(jointOfMotor(12, lamp)).toEqual(shoulder);
    expect(jointOfMotor(2, lamp)).toBeNull();
  });

  it('is the one written so where two differ in case only, and neither where it is written as neither', () => {
    expect(named('elbow', twin)).toBe('elbow (joint 2, motor 2)');
    expect(named('ELBOW', twin)).toBe('more than one joint of Twin is called "ELBOW"; name it as its description writes it: Elbow, elbow');
  });
});

describe('a link by what was said', () => {
  const named = (said: unknown, robot: NamedRobot): string => {
    const found = linkNamed(said, robot);
    return 'link' in found ? found.link : found.problem;
  };

  it('finds it by its name in the description, as the description writes it', () => {
    // Catches a place given a link as it was typed, which the bench then has no frame for.
    expect(named('head', lamp)).toBe('head');
    expect(named('HEAD', lamp)).toBe('head');
    expect(named('joint_01_1', elrobot)).toBe('Joint_01_1');
  });

  it('refuses a name the description has not, with the links there are', () => {
    expect(named('hed', lamp)).toBe('Lamp\'s description has no link "hed"; its links are base_link, turntable, upper_arm, forearm, neck, head');
    expect(named('head', unknown)).toBe(`the console has no description of Arm 1 (bus:${UNKNOWN}), so it knows no link of it`);
    expect(named(3, lamp)).toBe('3 is no link: a link is its name in its robot\'s description ("head")');
    expect(named('arm', twin)).toBe('arm');
    expect(named('ARM', twin)).toBe('more than one link of Twin is called "ARM"; name it as its description writes it: Arm, arm');
  });
});

describe('what an orbit looks at, by what was said', () => {
  const orbit = (points: Orbit['points']): Orbit => ({ points, dwell: 10, travel: 4, loop: true, repeat: 'forever' });
  const point = (target: NonNullable<Orbit['points'][number]['target']>, name?: string): Orbit['points'][number] => ({ ...(name === undefined ? {} : { name }), azimuth: 0, elevation: 20, distance: 1, target });
  /** The site's robots as its station lists them: the arm is hidden on the bench. */
  const listed = robots.map((robot) => ({ key: robot.key, label: robot.label, hidden: robot === arm }));

  it('gives a robot named by its label its key, and a link the spelling of the description', () => {
    // Catches a label kept as the target: the scene finds a robot by its key, and looked at the middle of the bench.
    const looks = targetsNamed(orbit([point({ robot: 'lamp', link: 'HEAD' }), point({ robot: `${SITE}:bus:${LAMP}` }), point({ at: { x: 0, y: 0, z: 0 } }), point({ robot: 'ElRobot follower' })]), listed, robots, SITE);
    expect(looks.problems).toEqual([]);
    expect(looks.orbit.points.map((one) => one.target)).toEqual([{ robot: `bus:${LAMP}`, link: 'head' }, { robot: `bus:${LAMP}` }, { at: { x: 0, y: 0, z: 0 } }, { robot: `bus:${ELROBOT}` }]);
  });

  it('says a point whose robot is not on the bench, or hidden on it, and what the camera looks at in its place', () => {
    // Catches a target naming no robot becoming the middle of the bench with nothing said.
    const looks = targetsNamed(orbit([point({ robot: 'Lamp' }), point({ robot: 'SO-101 follower' }, 'side'), point({ robot: 'bus:Z|9' })]), listed, robots, SITE);
    expect(looks.problems).toEqual([
      'point 2 (side) looks at the middle of the bench: SO-101 follower is hidden on the bench',
      'point 3 looks at the middle of the bench: there is no robot "bus:Z|9" on site bench-a; its robots are Lamp, SO-101 follower, ElRobot follower, Arm 1',
    ]);
    // The orbit is kept whole: a robot that comes to the bench, or is shown again, is looked at then.
    expect(looks.orbit.points.map((one) => one.target)).toEqual([{ robot: `bus:${LAMP}` }, { robot: `bus:${ARM}` }, { robot: 'bus:Z|9' }]);
  });

  it('says a link the robot has not, and looks at the robot', () => {
    const looks = targetsNamed(orbit([point({ robot: 'Lamp', link: 'shade' }), point({ robot: 'Arm 1', link: 'base' })]), listed, robots, SITE);
    expect(looks.problems).toEqual([
      'point 1 looks at Lamp as a whole: Lamp\'s description has no link "shade"; its links are base_link, turntable, upper_arm, forearm, neck, head',
      `point 2 looks at Arm 1 as a whole: the console has no description of Arm 1 (bus:${UNKNOWN}), so it knows no link of it`,
    ]);
    expect(looks.orbit.points.map((one) => one.target)).toEqual([{ robot: `bus:${LAMP}` }, { robot: `bus:${UNKNOWN}` }]);
  });
});

describe('a station camera by what was said', () => {
  const named = (said: unknown, among = bench.cameras): string => {
    const found = stationCameraNamed(said, among, SITE);
    return 'camera' in found ? found.camera.key : found.problem;
  };

  it('finds it by its label, exactly and then without regard to case, and by its key', () => {
    // Catches a camera's key, which a call names it by today, refused once its label is taken too.
    expect(named('Camera 1')).toBe(CAMERA);
    expect(named('thermal 1')).toBe(THERMAL);
    expect(named(CAMERA)).toBe(CAMERA);
  });

  it('refuses a label two cameras share, and what names none', () => {
    const twins = [bench.cameras[0]!, { ...bench.cameras[1]!, label: 'Camera 1' }];
    expect(named('Camera 1', twins)).toBe(`more than one station camera on site bench-a is called "Camera 1"; name it by its key: ${CAMERA} (Camera 1), ${THERMAL} (Camera 1)`);
    expect(named('Camera 9')).toBe('there is no station camera "Camera 9" on site bench-a; its station cameras are Camera 1, Thermal 1');
    expect(named(undefined)).toBe('undefined is no station camera: a station camera is its label on the screen ("Camera 1"), or its key ("camera:…")');
  });
});

describe('a thing on the bench by what was said', () => {
  const named = (said: unknown, among: { robots?: typeof robots; cameras?: typeof bench.cameras } = {}): string => {
    const found = thingNamed(said, among.robots ?? robots, among.cameras ?? bench.cameras, SITE);
    return 'thing' in found ? `${found.thing} ${found.key}` : found.problem;
  };

  it('finds a robot and a station camera the one way: by its label, and by its key', () => {
    // Catches a camera that has to be named another way than a robot is, which was two operations for the one act.
    expect(named('Lamp')).toBe(`robot bus:${LAMP}`);
    expect(named('lamp')).toBe(`robot bus:${LAMP}`);
    expect(named('camera 1')).toBe(`camera ${CAMERA}`);
    expect(named(`bus:${ARM}`)).toBe(`robot bus:${ARM}`);
    expect(named(ARM)).toBe(`robot bus:${ARM}`);
    expect(named(`${SITE}:bus:${ARM}`)).toBe(`robot bus:${ARM}`);
    expect(named(THERMAL)).toBe(`camera ${THERMAL}`);
  });

  it('takes what is written as a key and is not on the bench as it is written', () => {
    // A thing may be said of before its station shows it.
    expect(named('bus:5A00000009|/dev/ttyACM9')).toBe('robot bus:5A00000009|/dev/ttyACM9');
    expect(named('camera:usbvideo/EA0000009/frames')).toBe('camera camera:usbvideo/EA0000009/frames');
    // A prefix alone is no key.
    expect(named('bus:')).toBe('there is no robot or station camera "bus:" on site bench-a; its robots are Lamp, SO-101 follower, ElRobot follower, Arm 1, and its station cameras Camera 1, Thermal 1');
  });

  it('refuses a label a robot and a camera share, and what names none', () => {
    const twins = [bench.cameras[0]!, { ...bench.cameras[1]!, label: 'Lamp' }];
    expect(named('Lamp', { cameras: twins })).toBe(`more than one thing on site bench-a's bench is called "Lamp"; name it by its key: bus:${LAMP} (Lamp), ${THERMAL} (Lamp)`);
    // The key still finds the one.
    expect(named(THERMAL, { cameras: twins })).toBe(`camera ${THERMAL}`);
    expect(named('Crane')).toBe('there is no robot or station camera "Crane" on site bench-a; its robots are Lamp, SO-101 follower, ElRobot follower, Arm 1, and its station cameras Camera 1, Thermal 1');
    expect(named(7)).toBe('7 is no thing on the bench: a thing on the bench is a robot or a station camera, by its label on the screen ("Lamp", "Camera 1") or its key ("bus:…", "dogzilla:…", "camera:…")');
  });
});

describe('a servo\'s reading by robot, joint and field', () => {
  const named = (said: { robot?: unknown; joint?: unknown; field?: unknown }): string => {
    const found = readingNamed(said, robots, seen, SITE);
    return 'id' in found ? found.id : found.problem;
  };

  it('is the id calls take a signal by today', () => {
    // Catches a reading named in the bench's words that is another signal than the one a lane and a read take by id.
    expect(named({ robot: 'Lamp', joint: 'shoulder' })).toBe(`${QUEUE}#buses[${LAMP}].motors[12].position`);
    expect(named({ robot: 'lamp', joint: 'Shoulder', field: 'current' })).toBe(`${QUEUE}#buses[${LAMP}].motors[12].current`);
    expect(readingNamed({ robot: 'Lamp', joint: 'shoulder', field: 'current' }, robots, seen, SITE)).toMatchObject({ joint: shoulder, field: 'current' });
  });

  it('goes on taking a robot\'s key and a joint\'s number, and a bus and a motor', () => {
    // Catches today's two forms of a servo's reading landing on another signal than they did.
    expect(named({ robot: `bus:${LAMP}`, joint: 2 })).toBe(`${QUEUE}#buses[${LAMP}].motors[12].position`);
    expect(named({ robot: LAMP, joint: 2 })).toBe(`${QUEUE}#buses[${LAMP}].motors[12].position`);
    expect(readingOf(LAMP, 12, 'position', seen)).toEqual({ id: `${QUEUE}#buses[${LAMP}].motors[12].position` });
    expect(named({ robot: 'Arm 1', joint: 3 })).toBe(`${QUEUE}#buses[${UNKNOWN}].motors[3].position`);
  });

  it('refuses in the words of what was wrong', () => {
    expect(named({ robot: 'Lamp', joint: 'shoulder', field: 'torque' })).toBe('"field" is what is read off the servo: position, place, goal, speed, current, voltage, temperature');
    expect(named({ robot: 'Lmap', joint: 'shoulder' })).toBe('there is no robot "Lmap" on site bench-a; its robots are Lamp, SO-101 follower, ElRobot follower, Arm 1');
    expect(named({ robot: 'Lamp', joint: 'knee' })).toBe('Lamp\'s description has no joint "knee"; its joints are base_yaw, shoulder, elbow, wrist, head_roll');
    expect(named({ robot: 'SO-101 follower', joint: 3, field: 'current' })).toBe(`the console has seen no current of motor 3 on bus ${ARM}; the motors it has seen there are 1, 2, 3, 4, 5, 6`);
    expect(named({ robot: 'ElRobot follower', joint: 'rev_motor_01' })).toBe(`the console has seen no position of motor 1 on bus ${ELROBOT}; it has seen no motor report there`);
  });

  it('is shown on a lane in the bench\'s words', () => {
    expect(signalLabel(reading(LAMP, 12, 'position'), robots)).toBe('Lamp shoulder');
    expect(signalLabel(reading(LAMP, 12, 'current'), robots)).toBe('Lamp shoulder · current');
    // A joint the description names by a number is said as one, or it would read as the third follower.
    expect(signalLabel(reading(ARM, 3, 'position'), robots)).toBe('SO-101 follower joint 3');
    // Without a description, and for a motor that drives no joint, the motor is what there is to say.
    expect(signalLabel(reading(UNKNOWN, 2, 'temperature'), robots)).toBe('Arm 1 motor 2 · temperature');
    expect(signalLabel(reading(LAMP, 2, 'position'), robots)).toBe('Lamp motor 2');
  });

  it('leaves any other signal the name it has', () => {
    expect(signalLabel(CPU, robots)).toBe('cpu[0].usage');
    expect(signalLabel({ id: 'system#load' }, robots)).toBe('system#load');
    expect(signalLabel(reading('5A00000009|/dev/ttyACM9', 1, 'position'), robots)).toBe('ttyACM9 · 1 · position');
  });
});

describe('degrees beside ticks', () => {
  /** What a function answered, or its refusal. */
  const said = (answer: object): unknown => ('problem' in answer ? answer.problem : Object.values(answer)[0]);

  it('makes a step in degrees the servo\'s ticks, signed by the description', () => {
    expect(ticksOfStep(10, shoulder)).toEqual({ ticks: 114 });
    expect(degreesOfStep(64, shoulder)).toEqual({ degrees: 5.625 });
    // The ElRobot's gripper is mirrored: more degrees by its description are fewer ticks.
    expect(ticksOfStep(10, gripper)).toEqual({ ticks: -114 });
    expect(degreesOfStep(64, gripper)).toEqual({ degrees: -5.625 });
    // The sign is the description's alone, and is known before the description's limits are read.
    expect(ticksOfStep(10, jointOf('shoulder', lampUnread))).toEqual({ ticks: 114 });
  });

  it('brings a step of ticks back as the ticks it was', () => {
    for (const joint of [shoulder, gripper]) {
      for (let ticks = -64; ticks <= 64; ticks += 1) {
        expect(said(ticksOfStep(said(degreesOfStep(ticks, joint)) as number, joint))).toBe(ticks);
      }
    }
  });

  it('gives a position its angle by the description, and the angle its position', () => {
    // Every motor of the bench sits in the middle of its range: the shoulder half way from 35 to 105 degrees.
    expect(said(angleOf(2000, shoulder))).toBeCloseTo(70, 3);
    expect(positionOf(70, shoulder)).toEqual({ position: 2000 });
    expect(said(angleOf(1000, gripper))).toBeCloseTo(126.211, 2);
    expect(positionOf(0, gripper)).toEqual({ position: 3000 });
    for (const joint of [shoulder, gripper]) {
      for (let position = 1000; position <= 3000; position += 37) {
        expect(positionOf(said(angleOf(position, joint)) as number, joint)).toEqual({ position });
      }
    }
  });

  it('refuses an angle outside the joint\'s range, with the range', () => {
    // Catches a joint sent to its limit in silence when asked for an angle it has not.
    expect(said(positionOf(120, shoulder))).toBe('Lamp\'s shoulder goes from 35.0° to 105.0° by the description; 120.0° is outside that');
    expect(said(positionOf(130, gripper))).toBe('ElRobot follower\'s rev_motor_08 goes from 0.0° to 126.2° by the description; 130.0° is outside that');
    // An end as an answer writes it is that end.
    expect(positionOf(105, shoulder)).toEqual({ position: 3000 });
    expect(positionOf(35, shoulder)).toEqual({ position: 1000 });
  });

  it('says why a joint has no angle or no direction', () => {
    const second = jointOf(2, unknown);
    expect(said(ticksOfStep(10, second))).toBe('the console has no description of Arm 1\'s joint 2, so it does not know which way more ticks turn it; say a step there in ticks');
    expect(said(degreesOfStep(64, second))).toBe('the console has no description of Arm 1\'s joint 2, so it does not know which way more ticks turn it; a step there is said in ticks');
    expect(said(angleOf(2000, second))).toBe('Arm 1\'s motor 2 has no angle by the description: the console has no description of Arm 1\'s joint 2');
    expect(said(positionOf(70, jointOf('shoulder', lampUnread)))).toBe('Lamp\'s shoulder has no angle by the description: the console has not read where the description has it begin and end');
    expect(said(angleOf(2000, { ...shoulder, range: { min: 0, max: 4095, calibrated: false } }))).toBe('Lamp\'s shoulder has no angle by the description: its servo has no calibrated range');
    expect(said(angleOf(2000, { ...shoulder, range: null }))).toBe('Lamp\'s shoulder has no angle by the description: the station shows no motor 12 on its bus');
    // A jaw of the ElRobot slides: laid out by its own joint of the description, it has a distance.
    const jaw = { name: 'rev_motor_08_1' };
    const sliding = { ...gripper, name: jaw.name, mirror: false, drive: driveOf(elrobot.joints!.find((joint) => joint.name === jaw.name), jaw) };
    expect(said(angleOf(2000, sliding))).toBe('ElRobot follower\'s rev_motor_08_1 has no angle by the description: it slides, and has a distance in place of an angle');
    // Its line says which way it slides, and no angles it goes between.
    expect(servoLine(sliding, { position: 2000, torque: false }, { said: 'slide the jaw to the robot\'s left', brief: 'slide it left' })).toBe(
      "rev_motor_08_1: 2000 ticks, no angle by the description (it slides, and has a distance in place of an angle); free; more ticks and degrees slide the jaw to the robot's left, from where it stands now",
    );
  });

  it('says which way more ticks move a joint on the bench, as the bench found it from where the robot stands, or why that is not known', () => {
    // Catches "toward its upper limit", which an agent had to turn into a direction on the bench by itself, and got wrong.
    expect(turnsSaid(shoulder, BACK)).toBe('more ticks and degrees tip the head back, from where it stands now');
    // Where the servo is mirrored to its joint, more degrees are fewer ticks: said, so a step in degrees needs no sum.
    expect(turnsSaid(gripper, BACK)).toBe('more ticks (fewer degrees) tip the head back, from where it stands now');
    expect(turnsSaid(shoulder, { why: "the console has not read Lamp's description yet" })).toBe(
      "which way more ticks move it on the bench is not known: the console has not read Lamp's description yet",
    );
    expect(turnsSaid(jointOf(2, unknown), BACK)).toBe('which way more ticks move it is not known: the console has no description of Arm 1\'s joint 2');
  });

  it('writes degrees to a tenth, and never a negative nothing', () => {
    expect(degreesSaid(61.25)).toBe('61.3°');
    expect(degreesSaid(-12)).toBe('-12.0°');
    expect(degreesSaid(-0.04)).toBe('0.0°');
  });
});

describe('what an answer names a robot or a station camera by', () => {
  it('is its label where no other of its site has the same, and its key where one has or the bench has no such thing', () => {
    const things = [{ key: 'bus:a', label: 'Lamp' }, { key: 'bus:b', label: 'Arm' }, { key: 'bus:c', label: 'Arm' }];
    expect(nameFor('bus:a', things)).toBe('Lamp');
    expect(nameFor('bus:b', things)).toBe('bus:b');
    expect(nameFor('bus:z', things)).toBe('bus:z');
    // Either is what a call takes the robot by.
    expect(robotNamed(nameFor(lamp.key, robots), robots, SITE)).toEqual({ robot: lamp });
  });
});

describe('degrees beside ticks, as an answer gives them', () => {
  it('gives a step in the servo\'s own degrees, to a thousandth, and none where the console does not know which way the joint goes', () => {
    expect(stepBeside(2000, 2064, shoulder)).toBe(5.625);
    expect(stepBeside(2000, 2057, shoulder)).toBe(5.01);
    expect(stepBeside(2000, 2064, gripper)).toBe(-5.625);
    // A step of nothing on a mirrored joint is nothing, and never a negative nothing.
    expect(stepBeside(2000, 2000, gripper)).toBe(0);
    // Across the end of the servo's turn, the step is the short way round, as the motion counts it.
    expect(stepBeside(4090, 10, shoulder)).toBe(1.406);
    expect(stepBeside(2000, 2064, jointOf(2, unknown))).toBeNull();
  });

  it('gives each position its angle by the description under the position\'s own name, or why the joint has none', () => {
    expect(anglesBeside({ from: 2000, settled: 3000 }, shoulder)).toEqual({ fromDeg: 70, settledDeg: 105 });
    expect(anglesBeside({ angle: 1500 }, gripper)).toEqual({ angleDeg: 94.658 });
    expect(anglesBeside({ angle: 2000 }, jointOf('shoulder', lampUnread))).toEqual({
      why: 'Lamp\'s shoulder has no angle by the description: the console has not read where the description has it begin and end',
    });
  });

  it('says where a joint is, in ticks and in degrees by the description, or in ticks alone', () => {
    expect(placeSaid(shoulder, 2000)).toBe('2000 ticks, 70.0° by the description');
    expect(placeSaid(jointOf('shoulder', lampUnread), 2000)).toBe('2000 ticks, no angle by the description (the console has not read where the description has it begin and end)');
    expect(placeSaid(jointOf(2, unknown), 2000)).toBe('2000 ticks');
  });

  it('says how far a joint went: the ticks, the step in the servo\'s degrees, and the angles it left and came to', () => {
    expect(travelSaid(shoulder, 2000, 2064)).toBe('went 64 ticks, a step of 5.6°: from 70.0° to 72.2° by the description');
    // A mirrored joint goes up by its description as its ticks go down.
    expect(travelSaid(gripper, 2000, 1936)).toBe('went -64 ticks, a step of 5.6°: from 63.1° to 67.1° by the description');
    expect(travelSaid(shoulder, 2000, 2001)).toBe('went 1 tick, a step of 0.1°: from 70.0° to 70.0° by the description');
    expect(travelSaid(shoulder, 2000, 2000)).toBe('stayed at 2000 ticks, 70.0° by the description');
    // What the console cannot say is left out, with why where the joint has a description.
    expect(travelSaid(jointOf('shoulder', lampUnread), 2000, 2064)).toBe('went 64 ticks, a step of 5.6°; no angle by the description (the console has not read where the description has it begin and end)');
    expect(travelSaid(jointOf(2, unknown), 2000, 2064)).toBe('went 64 ticks');
    // Across the end of the servo's turn, the ticks are the short way round.
    expect(travelSaid(jointOf(2, unknown), 4090, 10)).toBe('went 16 ticks');
  });
});

describe('a joint\'s line in a summary of servos', () => {
  it('says its name, ticks, degrees by the description, whether it holds, which way more ticks move it on the bench, and the angles it goes between', () => {
    expect(servoLine(shoulder, { position: 2000, torque: true }, BACK)).toBe(
      'shoulder: 2000 ticks, 70.0° by the description; holding; more ticks and degrees tip the head back, from where it stands now; it goes from 35.0° to 105.0° by the description',
    );
    // A mirrored joint's angles are the lesser first all the same.
    expect(servoLine(gripper, { position: 1500, torque: false }, { said: 'tip the jaw down', brief: 'tip the jaw down' })).toBe(
      'rev_motor_08: 1500 ticks, 94.7° by the description; free; more ticks (fewer degrees) tip the jaw down, from where it stands now; it goes from 0.0° to 126.2° by the description',
    );
    expect(servoLine(shoulder, null, BACK)).toBe('shoulder: no reading; more ticks and degrees tip the head back, from where it stands now; it goes from 35.0° to 105.0° by the description');
  });

  it('says what it cannot, and why', () => {
    expect(servoLine(jointOf('shoulder', lampUnread), { position: 2000, torque: false }, { why: "the console has not read Lamp's description yet" })).toBe(
      "shoulder: 2000 ticks, no angle by the description (the console has not read where the description has it begin and end); free; which way more ticks move it on the bench is not known: the console has not read Lamp's description yet",
    );
    expect(servoLine(jointOf(2, unknown), { position: 2000, torque: false }, BACK)).toBe('motor 2: 2000 ticks; free; no name, angle or direction: the console has no description of Arm 1\'s joint 2');
    expect(servoLine(jointOf(2, unknown), null, BACK)).toBe('motor 2: no reading; no name, angle or direction: the console has no description of Arm 1\'s joint 2');
  });

  it('is shorter in a summary, with the same ticks, angle, hold and direction, and no range', () => {
    // Catches the short line losing what the long one tells: the angle, whether the joint holds, and which way more ticks move it.
    const turn: Turning = { said: "turn the turntable and all it carries to the robot's left (counterclockwise seen from above)", brief: 'turn it left' };
    expect(servoLine(shoulder, { position: 2000, torque: true }, turn, true)).toBe('shoulder: 2000 ticks, 70.0°; holding; more ticks turn it left');
    expect(servoLine(shoulder, null, BACK, true)).toBe('shoulder: no reading; more ticks tip the head back');
    // Where its list says once that every joint holds, the line does not.
    expect(servoLine(shoulder, { position: 2000, torque: null }, BACK, true)).toBe('shoulder: 2000 ticks, 70.0°; more ticks tip the head back');
    // A joint whose degrees go against its ticks says so, in a summary too: the sign of a step in degrees is read, not worked out.
    expect(servoLine(gripper, { position: 1500, torque: null }, { said: 'tip the jaw down', brief: 'tip the jaw down' }, true)).toBe('rev_motor_08: 1500 ticks, 94.7°; more ticks (fewer degrees) tip the jaw down');
    // What it cannot say it says with why, as the long line does.
    expect(servoLine(jointOf('shoulder', lampUnread), { position: 2000, torque: false }, { why: "the console has not read Lamp's description yet" }, true)).toBe(
      "shoulder: 2000 ticks, no angle (the console has not read where the description has it begin and end); free; which way more ticks move it on the bench is not known: the console has not read Lamp's description yet",
    );
    expect(servoLine(jointOf(2, unknown), { position: 2000, torque: false }, BACK, true)).toBe('motor 2: 2000 ticks; free; no name, angle or direction: the console has no description of Arm 1\'s joint 2');
  });

  it('is made for every motor of a bus from what the bench holds of it, each turning as the bench finds it', () => {
    // A robot as the bench resolved it is all a caller hands over: its bus's motors give each line its reading, and the robot drawn at those readings which way each joint goes.
    const onBench = bench.robots[0]!;
    const described: NamedRobot = { ...onBench, joints: lamp.joints };
    const drawn: PosedRobot = {
      key: onBench.key,
      label: onBench.label,
      place: placeOf({}),
      device: onBench.device,
      joints: lamp.joints!,
      pose: onBench.bus!.motors.map((motor) => servoNorm(motor.live!.position, motor.range)),
    };
    const turnings = (jointTurnings([drawn]).get(drawn.key) as { joints: Turning[] }).joints;
    // Every servo at the middle of its range: the shoulder at 70° leans the Lamp forward, the elbow at -20° and the wrist at 35° bend it on.
    expect(onBench.bus!.motors.map((motor, index) => servoLine(jointOfMotor(motor.id, described)!, motor.live, turnings[index]!))).toEqual([
      "base_yaw: 2000 ticks, 0.0° by the description; free; more ticks and degrees turn the turntable and all it carries to the robot's left (counterclockwise seen from above), from where it stands now; it goes from -90.0° to 90.0° by the description",
      'shoulder: 2000 ticks, 70.0° by the description; free; more ticks and degrees tip the head back and a little up, from where it stands now; it goes from 35.0° to 105.0° by the description',
      'elbow: 2000 ticks, -20.0° by the description; free; more ticks and degrees tip the head back and a little up, from where it stands now; it goes from -80.0° to 40.0° by the description',
      'wrist: 2000 ticks, 35.0° by the description; free; more ticks and degrees tip the head back, from where it stands now; it goes from -30.0° to 100.0° by the description',
      "head_roll: 2000 ticks, 0.0° by the description; free; more ticks and degrees turn the head to the robot's left (counterclockwise seen from above), from where it stands now; it goes from -80.0° to 80.0° by the description",
    ]);
  });
});
