import { StationClient, type Frame, type StationProblem } from '@normacore/station-client';
import { describe, expect, it } from 'vitest';
import { Bench } from './bench.ts';

/**
 * Against a real station, read-only, when `COCKPIT_LIVE_STATION` names one:
 *
 *   COCKPIT_LIVE_STATION=robot.local:8889 npm test -- bench/live
 *
 * It follows the station for a few seconds, reads what it has into a bench, checks that nothing in the wiring
 * gives way on real data, and prints the bench in words. Without the variable it is skipped, as in CI.
 */
const address = process.env.COCKPIT_LIVE_STATION;
const SECONDS = 8;

function follow(seconds: number): Promise<{ bench: Bench; frames: number; problems: StationProblem[] }> {
  return new Promise((resolve, reject) => {
    const bench = new Bench();
    const client = new StationClient({ reconnect: false });
    const problems: StationProblem[] = [];
    let frames = 0;
    client.on('problem', (problem) => {
      problems.push(problem);
      if (problem.fatal) {
        clearTimeout(timer);
        client.disconnect();
        reject(new Error(problem.message));
      }
    });
    client.on('frame', (frame: Frame) => {
      frames += 1;
      bench.noteFrame(frame);
    });
    const timer = setTimeout(() => {
      client.disconnect();
      resolve({ bench, frames, problems });
    }, seconds * 1000);
    client.connect(address!);
  });
}

describe.skipIf(!address)('a live station', () => {
  it(
    'is read into a bench without anything giving way',
    async () => {
      const { bench, frames, problems } = await follow(SECONDS);
      const text = bench.describe();
      console.log(`\n${frames} frames in ${SECONDS} s from ${address}:\n\n${text}\n`);
      const { facts, resolved } = bench;

      expect(frames).toBeGreaterThan(0);
      expect(problems.map((problem) => problem.message)).toEqual([]);
      // Nothing is left unreadable: what the console does not read, it skips on purpose.
      expect(facts.queues.filter((queue) => queue.state === 'failed' || queue.state === 'undecodable').map((queue) => `${queue.id}: ${queue.error}`)).toEqual([]);
      expect(resolved.notes.filter((note) => note.level === 'error')).toEqual([]);

      // Every servo on every bus answered with a register table that decodes, and its readings are within a servo's world.
      const motors = facts.servoDevices.flatMap((device) => device.buses).flatMap((bus) => bus.motors);
      for (const motor of motors) {
        expect(motor.live, `motor ${motor.id}`).not.toBeNull();
        expect(motor.error).toBeNull();
        expect(motor.live!.position).toBeGreaterThanOrEqual(0);
        expect(motor.live!.position).toBeLessThanOrEqual(4095);
        expect(motor.live!.voltageDecivolts).toBeGreaterThan(0);
        expect(motor.live!.voltageDecivolts).toBeLessThan(150);
        expect(motor.live!.temperatureC).toBeGreaterThan(0);
        expect(motor.live!.temperatureC).toBeLessThan(100);
        expect(motor.ageMs).toBeGreaterThanOrEqual(0);
      }
      // Each bus reads one voltage: a servo does not float far from the others on its bus.
      for (const bus of facts.servoDevices.flatMap((device) => device.buses)) {
        const volts = bus.motors.map((motor) => motor.live!.voltageDecivolts);
        expect(Math.max(...volts) - Math.min(...volts), bus.port).toBeLessThan(15);
      }

      // Every robot with a description has a pose for each of its joints, inside the servo's turn.
      const drawn = resolved.robots.filter((robot) => robot.device && !robot.hidden);
      expect(drawn.length).toBeGreaterThan(0);
      for (const robot of drawn) {
        const pose = bench.poseOf(robot);
        expect(pose).toHaveLength(robot.jointMotors.length);
        for (const value of pose) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
      }
      // A camera that is there is listed, and its queue is left alone.
      for (const camera of resolved.cameras) {
        expect(facts.queues.find((queue) => queue.id === camera.camera.id)?.state).toBe('skipped');
        expect(bench.cameraFlow(camera.key)).not.toBeNull();
      }
      // What is said about the bench can be said, and comes back the same.
      const first = resolved.robots[0]!;
      expect(bench.apply([{ op: 'set', key: first.key, change: { label: 'Said by a test' } }])).toEqual([]);
      expect(bench.robot(first.key)?.label).toBe('Said by a test');
      expect(bench.apply([{ op: 'set', key: first.key, change: { model: 'spaceship' } }])).toEqual(['operation 1: "spaceship" is not a robot the console knows']);
      expect(bench.robot(first.key)?.label).toBe('Said by a test');
    },
    (SECONDS + 15) * 1000,
  );
});
