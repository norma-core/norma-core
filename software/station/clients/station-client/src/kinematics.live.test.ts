import { describe, expect, it } from 'vitest';
import { StationClient, poseKinematics, readKinematicsModels, solveKinematics, type KinematicsStation } from './index.js';

/**
 * Against a real station, when `COCKPIT_LIVE_STATION` names one:
 *
 *   COCKPIT_LIVE_STATION=localhost:8889 npm test -- kinematics.live
 *
 * It writes solve commands to the station's queue, which move nothing. This
 * is the only place the queue names, the first entry of the models log and
 * the station's own answers are seen over a WebSocket.
 */
const address = process.env.COCKPIT_LIVE_STATION;

describe.skipIf(!address)('a live station\'s inverse kinematics', () => {
  it(
    'lists its models and solves for one, with and without a checked motion',
    async () => {
      const client = new StationClient({ reconnect: false });
      client.connect(address!);
      await new Promise<void>((resolve, reject) => {
        client.on('problem', (problem) => problem.fatal && reject(new Error(problem.message)));
        client.on('status', (status) => status === 'connected' && resolve());
      });
      const station: KinematicsStation = { enqueue: (queueId, packets) => client.enqueue(queueId, packets), entriesAfter: (queueId, after) => client.history.entriesAfter(queueId, after) };
      try {
        const models = await readKinematicsModels(station);
        expect(models.length).toBeGreaterThan(0);
        const lamp = models.find((model) => model.id === 'nc-lamp');
        if (lamp) {
          const outcome = await solveKinematics(station, { model: lamp.id, position: [0.29909, 0, 0.23013] });
          // A solve without a starting pose has no motion path to check.
          expect(outcome).toMatchObject({ ok: true, result: { status: 'converged', collisionChecked: lamp.collisionChecked, pathChecked: false } });
          // The pose asked at the joints it answered is the pose it answered with them.
          if (outcome.ok) {
            const pose = await poseKinematics(station, { model: lamp.id, joints: outcome.result.joints });
            expect(pose).toMatchObject({ ok: true, result: { status: 'pose', positionM: outcome.result.positionM, quaternionXyzw: outcome.result.quaternionXyzw } });
          }
        }
        const arm = models.find((model) => model.collisionChecked);
        if (arm) {
          const start = arm.joints.map(() => 0);
          const outcome = await solveKinematics(station, { model: arm.id, position: [0, 0.25, 0.15], start, toolOffset: [0.0018, 0.104, 0.0003] });
          expect(outcome.ok, JSON.stringify(outcome)).toBe(true);
          if (outcome.ok && outcome.result.status === 'converged') {
            expect(outcome.result.joints).toHaveLength(arm.joints.length);
            expect(outcome.result.pathChecked).toBe(true);
          }
        }
      } finally {
        client.disconnect();
      }
    },
    30_000,
  );
});
