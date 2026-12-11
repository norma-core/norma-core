// @vitest-environment happy-dom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import BaseRobotRenderer from './BaseRobotRenderer';
import NormvlaRobotRenderer from '../NormvlaRobotRenderer';

const state = vi.hoisted(() => ({
  loads: [] as Array<(robot: THREE.Object3D) => void>,
  theme: 'dark',
  backgrounds: [] as string[],
  models: [1, 2].map(count => ({
    urdfPath: count === 1 ? '/devices/elrobot/elrobot_follower.urdf' : '/devices/so101/so101_robot_follower.urdf',
    jointNames: Array.from({ length: count }, (_, i) => `joint-${i + 1}`),
    basePos: [0, 0, 0], baseRpy: [0, 0, 0],
  })),
}));

vi.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ theme: state.theme }) }));
vi.mock('@/devices/st3215-models', () => ({
  resolveSt3215Kinematics: (count: number) => state.models[count - 1],
}));
vi.mock('urdf-loader', () => ({ default: class {
  load(_url: string, complete: (robot: THREE.Object3D) => void) { state.loads.push(complete); }
} }));
vi.mock('three/examples/jsm/controls/OrbitControls.js', () => ({ OrbitControls: class {
  update() {}
  dispose() {}
} }));
vi.mock('three', async (importOriginal) => ({
  ...await importOriginal<typeof import('three')>(),
  WebGLRenderer: class {
    domElement = document.createElement('canvas');
    shadowMap = {};
    renderLists = { dispose() {} };
    setSize() {}
    setPixelRatio() {}
    render(scene: THREE.Scene) { state.backgrounds.push((scene.background as THREE.Color).getHexString()); }
    dispose() {}
    forceContextLoss() {}
  },
}));

let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    text: async () => '<robot name="test"><link name="base"/><link name="arm"/><joint name="joint-1" type="fixed"><parent link="base"/><child link="arm"/></joint></robot>',
  }));
  state.loads = [];
  state.backgrounds = [];
  state.theme = 'dark';
  root = createRoot(document.createElement('div'));
});

afterEach(async () => { await act(async () => root.unmount()); });

function makeRobot() {
  const setJointValue = vi.fn();
  const robot = Object.assign(new THREE.Group(), {
    joints: { 'joint-1': { limit: { lower: 0, upper: 1 }, setJointValue } },
  });
  const geometry = new THREE.BoxGeometry();
  const dispose = vi.spyOn(geometry, 'dispose');
  robot.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
  return { robot, setJointValue, dispose };
}

async function renderBus(position: number) {
  const registers = new Uint8Array(0x47);
  registers[0x38] = position;
  await act(async () => root.render(createElement(BaseRobotRenderer, {
    busSerialNumber: 'test-bus', urdfPath: '/devices/elrobot/elrobot_follower.urdf', jointNames: ['joint-1'],
    bus: { motors: [{ id: 1, state: registers, rangeMin: 0, rangeMax: 100 }] },
  })));
}

describe('robot scene lifecycle', () => {
  it('uses the latest motor state when a model finishes loading without reloading on theme changes', async () => {
    await renderBus(20);
    await renderBus(80);
    const background = state.backgrounds.at(-1);
    state.theme = 'light';
    await renderBus(80);
    expect(state.loads).toHaveLength(1);
    expect(state.backgrounds.at(-1)).not.toBe(background);
    const { robot, setJointValue } = makeRobot();
    await act(async () => state.loads[0](robot));
    expect(setJointValue).toHaveBeenLastCalledWith(0.8);
  });

  it('disposes a model arriving after NormVLA switches to another robot', async () => {
    await act(async () => root.render(createElement(NormvlaRobotRenderer, {
      joints: [{ positionNorm: 0.25 }],
    })));
    await act(async () => root.render(createElement(NormvlaRobotRenderer, {
      joints: [{ positionNorm: 0.75 }, { positionNorm: 0.5 }],
    })));
    expect(state.loads).toHaveLength(2);
    const stale = makeRobot();
    await act(async () => state.loads[0](stale.robot));
    expect(stale.dispose).toHaveBeenCalledOnce();
    expect(stale.robot.parent).toBeNull();
  });
});
