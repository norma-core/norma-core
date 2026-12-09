import * as THREE from 'three';
import type { URDFRobot } from 'urdf-loader';

export const ROBOT_URDF = 'devices/yahboom-dogzilla-lite/lite3.urdf';

export const DEFAULT_SERVO_POSITIONS = [
  128, 200, 110, 128, 200, 110, 128, 200, 110, 128, 200, 110,
  0, 255, 0
];

export const DEFAULT_SERVO_ANGLES = [
  -10, 55, 0, -10, 55, 0, -10, 55, 0, -10, 55, 0,
  0, 70, -85
];

const LEGS = [
  { prefix: 'FL', hipSign: -1 },
  { prefix: 'FR', hipSign: 1 },
  { prefix: 'RR', hipSign: 1 },
  { prefix: 'RL', hipSign: -1 }
];

const FOREARM_SERVO_INDEX = 13;
const MAIN_ARM_SERVO_INDEX = 14;
const GRIPPER_SERVO_INDEX = 12;

const GRIPPER_MIN_OPENING = 0.0144;
const GRIPPER_MAX_OPENING = 0.0536;
const GRIPPER_MESH_OPENING = 0.0303;

const FOOT_CENTER_X = 0.0675;
const FOOT_CENTER_Y = 0.0167;
const FOOT_RADIUS = 0.0083;
const BODY_BELLY_HEIGHT = 0.022;

const SCREEN_WIDTH = 0.0408;
const SCREEN_HEIGHT = 0.0306;
const SCREEN_X = 0.1102;
const SCREEN_Z = 0.004;
const POWER_RING_POSITION = new THREE.Vector3(-0.041, 0, 0.0212);

type MaterialName = 'frame' | 'servo' | 'foot' | 'silver' | 'head';
type MaterialRule = (center: THREE.Vector3, normal: THREE.Vector3) => MaterialName;

const DEG_TO_RAD = Math.PI / 180;

function createMaterials(): Record<MaterialName, THREE.MeshStandardMaterial> {
  return {
    frame: new THREE.MeshStandardMaterial({ color: 0x4a4e55, metalness: 0.85, roughness: 0.42 }),
    servo: new THREE.MeshStandardMaterial({ color: 0x17181b, metalness: 0.1, roughness: 0.55 }),
    foot: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, metalness: 0, roughness: 0.22 }),
    silver: new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 0.95, roughness: 0.28 }),
    head: new THREE.MeshStandardMaterial({ color: 0x121315, metalness: 0.05, roughness: 0.5 })
  };
}

function materialRule(linkName: string): MaterialRule {
  if (linkName === 'body') {
    return (center, normal) => {
      if (center.x > 0.094) return 'head';
      if (Math.abs(center.y) > 0.0335 && Math.abs(normal.y) > 0.9 && Math.abs(center.x) < 0.065) return 'silver';
      return 'frame';
    };
  }
  if (linkName.endsWith('_hip')) return () => 'servo';
  if (linkName.endsWith('_thigh')) {
    return (center) => {
      const side = Math.abs(center.y);
      return side > 0.0045 && side < 0.0305 && center.z < -0.006 && center.z > -0.05 ? 'servo' : 'frame';
    };
  }
  if (linkName.endsWith('_shank')) return (center) => (center.x > 0.034 ? 'foot' : 'frame');
  return () => 'frame';
}

function splitGeometry(
  source: THREE.BufferGeometry,
  rule: MaterialRule
): { geometry: THREE.BufferGeometry; names: MaterialName[] } {
  const flat = source.index ? source.toNonIndexed() : source;
  const position = flat.getAttribute('position');
  const normal = flat.getAttribute('normal');
  const buckets = new Map<MaterialName, number[]>();
  const center = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();

  for (let i = 0; i < position.count; i += 3) {
    center.set(0, 0, 0);
    for (let k = 0; k < 3; k++) {
      center.x += position.getX(i + k) / 3;
      center.y += position.getY(i + k) / 3;
      center.z += position.getZ(i + k) / 3;
    }
    faceNormal.set(normal.getX(i), normal.getY(i), normal.getZ(i));
    const name = rule(center, faceNormal);
    const bucket = buckets.get(name);
    if (bucket) {
      bucket.push(i);
    } else {
      buckets.set(name, [i]);
    }
  }

  const names = [...buckets.keys()];
  const positions = new Float32Array(position.count * 3);
  const normals = new Float32Array(position.count * 3);
  const geometry = new THREE.BufferGeometry();
  let written = 0;

  names.forEach((name, groupIndex) => {
    const start = written;
    for (const i of buckets.get(name) ?? []) {
      for (let k = 0; k < 3; k++) {
        positions[written * 3] = position.getX(i + k);
        positions[written * 3 + 1] = position.getY(i + k);
        positions[written * 3 + 2] = position.getZ(i + k);
        normals[written * 3] = normal.getX(i + k);
        normals[written * 3 + 1] = normal.getY(i + k);
        normals[written * 3 + 2] = normal.getZ(i + k);
        written++;
      }
    }
    geometry.addGroup(start, written - start, groupIndex);
  });

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (flat !== source) flat.dispose();
  return { geometry, names };
}

function createFaceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 240;
  const context = canvas.getContext('2d');
  if (context) {
    const ellipse = (x: number, y: number, rx: number, ry: number, fill: string) => {
      context.fillStyle = fill;
      context.beginPath();
      context.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      context.fill();
    };
    context.fillStyle = '#0b0b2a';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const x of [100, 220]) {
      ellipse(x, 105, 42, 46, '#ffffff');
      ellipse(x, 108, 33, 37, '#5a3fe0');
      ellipse(x, 112, 20, 23, '#1b1150');
      ellipse(x - 12, 92, 10, 11, '#ffffff');
      ellipse(x + 12, 126, 6, 6, '#c9b8ff');
    }
    ellipse(160, 190, 9, 12, '#ffffff');
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export interface DogzillaLook {
  dispose: () => void;
}

export function applyDogzillaLook(robot: URDFRobot): DogzillaLook {
  const materials = createMaterials();
  const disposables: { dispose: () => void }[] = Object.values(materials);

  for (const [linkName, link] of Object.entries(robot.links)) {
    const rule = materialRule(linkName);
    for (const visual of link.children) {
      if (!('isURDFVisual' in visual)) continue;
      visual.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const previousMaterial = mesh.material;
        const { geometry, names } = splitGeometry(mesh.geometry, rule);
        mesh.geometry.dispose();
        mesh.geometry = geometry;
        mesh.material = names.map((name) => materials[name]);
        disposables.push(geometry);
        for (const material of Array.isArray(previousMaterial) ? previousMaterial : [previousMaterial]) {
          material.dispose();
        }
      });
    }
  }

  const body = robot.links.body;
  if (body) {
    const faceTexture = createFaceTexture();
    const screenGeometry = new THREE.PlaneGeometry(SCREEN_WIDTH, SCREEN_HEIGHT);
    const screenMaterial = new THREE.MeshBasicMaterial({ map: faceTexture, toneMapped: false });
    const screen = new THREE.Mesh(screenGeometry, screenMaterial);
    screen.rotation.set(Math.PI / 2, Math.PI / 2, 0);
    screen.position.set(SCREEN_X, 0, SCREEN_Z);
    body.add(screen);

    const ringGeometry = new THREE.TorusGeometry(0.0048, 0.0009, 12, 40);
    const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x35a7ff, toneMapped: false });
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.position.copy(POWER_RING_POSITION);
    body.add(ring);

    disposables.push(faceTexture, screenGeometry, screenMaterial, ringGeometry, ringMaterial);
  }

  return {
    dispose: () => {
      for (const item of disposables) item.dispose();
    }
  };
}

export function applyServoState(robot: URDFRobot, positions: number[], angles: number[]) {
  LEGS.forEach((leg, legIndex) => {
    const base = legIndex * 3;
    robot.setJointValue(`${leg.prefix}_shank_joint`, -angles[base] * DEG_TO_RAD);
    robot.setJointValue(`${leg.prefix}_thigh_joint`, angles[base + 1] * DEG_TO_RAD);
    robot.setJointValue(`${leg.prefix}_hip_joint`, leg.hipSign * angles[base + 2] * DEG_TO_RAD);
  });
  robot.setJointValue('mainarm_joint', angles[MAIN_ARM_SERVO_INDEX] * DEG_TO_RAD);
  robot.setJointValue('forearm_joint', angles[FOREARM_SERVO_INDEX] * DEG_TO_RAD);

  const raw = Math.min(255, Math.max(0, positions[GRIPPER_SERVO_INDEX]));
  const opening = GRIPPER_MIN_OPENING + (1 - raw / 255) * (GRIPPER_MAX_OPENING - GRIPPER_MIN_OPENING);
  const jawOffset = (opening - GRIPPER_MESH_OPENING) / 2;
  const leftClaw = robot.links.L_calw;
  const rightClaw = robot.links.R_claw;
  if (leftClaw) leftClaw.position.y = jawOffset;
  if (rightClaw) rightClaw.position.y = -jawOffset;
}

const footPoint = new THREE.Vector3();

export function bodyHeightAboveGround(robot: URDFRobot): number {
  robot.updateMatrixWorld(true);
  let lowest = -BODY_BELLY_HEIGHT;
  for (const leg of LEGS) {
    const shank = robot.links[`${leg.prefix}_shank`];
    if (!shank) continue;
    footPoint.set(FOOT_CENTER_X, leg.hipSign * FOOT_CENTER_Y, 0);
    shank.localToWorld(footPoint);
    robot.worldToLocal(footPoint);
    lowest = Math.min(lowest, footPoint.z - FOOT_RADIUS);
  }
  return -lowest;
}
