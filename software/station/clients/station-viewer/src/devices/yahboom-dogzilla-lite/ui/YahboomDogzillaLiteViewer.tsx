import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import URDFLoader, { type URDFRobot } from 'urdf-loader';
import { yahboom_dogzilla_lite } from '@/api/proto.js';
import { useTheme } from '@/hooks/useTheme';
import { appendHash } from '@/utils/asset-hashes';
import { getRendererThemeColors } from '@/utils/theme-colors';
import {
  DEFAULT_SERVO_ANGLES,
  DEFAULT_SERVO_POSITIONS,
  ROBOT_URDF,
  applyDogzillaLook,
  applyServoState,
  bodyHeightAboveGround,
  type DogzillaLook
} from './robot-model';

const STANDING_HEIGHT = 0.1;

type CameraPreset = 'top' | 'front' | 'side' | 'iso';

interface YahboomDogzillaLiteViewerProps {
  status?: yahboom_dogzilla_lite.IYahboomDogzillaLiteStatus | null;
  servoPositions?: number[] | null;
  servoAngles?: number[] | null;
  cameraPreset?: CameraPreset;
  refreshToken?: number;
  className?: string;
  fullscreenFraming?: boolean;
}

function applyCameraPreset(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  cameraPreset: CameraPreset,
  fullscreenFraming: boolean
) {
  const distance = fullscreenFraming ? 0.52 : 0.4;
  const targetY = fullscreenFraming ? STANDING_HEIGHT + 0.035 : STANDING_HEIGHT;

  switch (cameraPreset) {
    case 'top':
      camera.position.set(0, distance, 0.001);
      break;
    case 'front':
      camera.position.set(distance, fullscreenFraming ? 0.2 : 0.15, 0);
      break;
    case 'side':
      camera.position.set(0, fullscreenFraming ? 0.2 : 0.15, distance);
      break;
    case 'iso':
    default:
      camera.position.set(
        fullscreenFraming ? 0.42 : 0.3,
        fullscreenFraming ? 0.32 : 0.25,
        fullscreenFraming ? 0.42 : 0.3
      );
      break;
  }

  controls.target.set(0, targetY, 0);
  controls.update();
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      material.dispose();
    }
  });
}

class YahboomDogzillaLiteRobot {
  group: THREE.Group;
  body: THREE.Group;
  robot: URDFRobot | null;
  look: DogzillaLook | null;
  servoPositions: number[];
  servoAngles: number[];

  constructor() {
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.body.position.y = STANDING_HEIGHT;
    this.group.add(this.body);
    this.robot = null;
    this.look = null;
    this.servoPositions = DEFAULT_SERVO_POSITIONS.slice();
    this.servoAngles = DEFAULT_SERVO_ANGLES.slice();
  }

  attach(robot: URDFRobot) {
    robot.rotation.set(-Math.PI / 2, 0, 0);
    for (const joint of Object.values(robot.joints)) {
      joint.ignoreLimits = true;
    }
    this.robot = robot;
    this.body.add(robot);
    this.updateJoints();
  }

  applyLook() {
    if (!this.robot || this.look) return;
    this.look = applyDogzillaLook(this.robot);
  }

  setServoPositions(positions: number[]) {
    if (positions.length >= 15) {
      this.servoPositions = positions.slice(0, 15);
      this.updateJoints();
    }
  }

  setServoAngles(angles: number[]) {
    if (angles.length >= 15) {
      this.servoAngles = angles.slice(0, 15);
      this.updateJoints();
    }
  }

  updateJoints() {
    if (!this.robot) return;
    applyServoState(this.robot, this.servoPositions, this.servoAngles);
    this.body.position.y = bodyHeightAboveGround(this.robot);
  }

  setOrientation(roll: number, pitch: number, yaw: number) {
    const pitchRad = -pitch * Math.PI / 180;
    const yawRad = yaw * Math.PI / 180;
    const rollRad = roll * Math.PI / 180;
    this.body.rotation.set(rollRad, yawRad, pitchRad, 'YXZ');
  }

  dispose() {
    this.look?.dispose();
    this.look = null;
    disposeTree(this.group);
    this.robot = null;
  }
}

export default function YahboomDogzillaLiteViewer({
  status,
  servoPositions,
  servoAngles,
  cameraPreset = 'iso',
  refreshToken,
  className = 'h-full min-h-[280px] w-full overflow-hidden',
  fullscreenFraming = false
}: YahboomDogzillaLiteViewerProps) {
  const { theme } = useTheme();
  const initialThemeRef = useRef(theme);
  const containerRef = useRef<HTMLDivElement>(null);
  const robotRef = useRef<YahboomDogzillaLiteRobot | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const animationIdRef = useRef<number>(0);
  const requestRenderRef = useRef<() => void>(() => {});
  const targetOrientationRef = useRef<{ roll: number; pitch: number; yaw: number } | null>(null);
  const currentOrientationRef = useRef<{ roll: number; pitch: number; yaw: number } | null>(null);

  const ORIENTATION_LERP = 0.12;
  const ORIENTATION_DEADBAND_DEG = 1;
  const ORIENTATION_SETTLED_DEG = 0.05;
  const MAX_PIXEL_RATIO = 2;

  const lerpAngleDeg = (current: number, target: number, t: number) => {
    let diff = target - current;
    while (diff > 180) diff -= 360;
    while (diff < -180) diff += 360;
    return current + diff * t;
  };

  const disposeGrid = (grid: THREE.GridHelper | null) => {
    if (!grid) return;
    grid.geometry.dispose();
    if (Array.isArray(grid.material)) {
      grid.material.forEach((material) => material.dispose());
    } else {
      grid.material.dispose();
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Scene
    const scene = new THREE.Scene();
    scene.background = getRendererThemeColors(initialThemeRef.current).sceneBackground;
    sceneRef.current = scene;

    // Camera
    const camera = new THREE.PerspectiveCamera(60, container.clientWidth / container.clientHeight, 0.01, 100);
    camera.position.set(0.3, 0.25, 0.3);
    cameraRef.current = camera;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = environment.texture;

    const hemisphereLight = new THREE.HemisphereLight(0xcfd8ff, 0x20242c, 0.5);
    scene.add(hemisphereLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 2.2);
    directionalLight.position.set(0.4, 0.9, 0.5);
    scene.add(directionalLight);

    const robot = new YahboomDogzillaLiteRobot();
    scene.add(robot.group);
    robotRef.current = robot;

    let disposed = false;
    const manager = new THREE.LoadingManager();
    manager.onLoad = () => {
      if (disposed) return;
      robot.applyLook();
      requestRender();
    };
    const loader = new URDFLoader(manager);
    loader.loadMeshCb = (path, meshManager, done) => {
      new STLLoader(meshManager).load(
        appendHash(path),
        (geometry) => {
          if (disposed) {
            geometry.dispose();
            done(new THREE.Object3D());
            return;
          }
          done(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x4a4e55 })));
        },
        undefined,
        (error) => {
          console.error('Failed to load DOGZILLA mesh', path, error);
          done(new THREE.Object3D(), error instanceof Error ? error : new Error(String(error)));
        }
      );
    };
    loader.load(appendHash(ROBOT_URDF), (loaded) => {
      if (disposed) {
        disposeTree(loaded);
        return;
      }
      robot.attach(loaded);
      requestRender();
    });

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.1;
    controls.minDistance = 0.15;
    controls.maxDistance = 2;
    controls.target.set(0, STANDING_HEIGHT, 0);
    controls.update();
    controlsRef.current = controls;

    const requestRender = () => {
      if (animationIdRef.current === 0) animationIdRef.current = requestAnimationFrame(renderFrame);
    };
    const renderFrame = () => {
      animationIdRef.current = 0;
      const target = targetOrientationRef.current;
      if (target) {
        const current = currentOrientationRef.current ?? target;
        let next = {
          roll: THREE.MathUtils.lerp(current.roll, target.roll, ORIENTATION_LERP),
          pitch: THREE.MathUtils.lerp(current.pitch, target.pitch, ORIENTATION_LERP),
          yaw: lerpAngleDeg(current.yaw, target.yaw, ORIENTATION_LERP)
        };
        const remaining = Math.max(
          Math.abs(target.roll - next.roll),
          Math.abs(target.pitch - next.pitch),
          Math.abs(lerpAngleDeg(next.yaw, target.yaw, 1) - next.yaw)
        );
        if (remaining > ORIENTATION_SETTLED_DEG) {
          requestRender();
        } else {
          next = target;
        }
        currentOrientationRef.current = next;
        robot.setOrientation(next.roll, next.pitch, next.yaw);
      }
      controls.update();
      renderer.render(scene, camera);
    };
    controls.addEventListener('change', requestRender);
    requestRenderRef.current = requestRender;
    requestRender();

    const resizeRenderer = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;

      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      requestRender();
    };
    const resizeObserver = new ResizeObserver(resizeRenderer);
    resizeObserver.observe(container);
    window.addEventListener('resize', resizeRenderer);
    resizeRenderer();

    return () => {
      window.removeEventListener('resize', resizeRenderer);
      resizeObserver.disconnect();
      cancelAnimationFrame(animationIdRef.current);
      animationIdRef.current = 0;
      controls.removeEventListener('change', requestRender);
      requestRenderRef.current = () => {};
      if (gridRef.current) {
        scene.remove(gridRef.current);
        disposeGrid(gridRef.current);
        gridRef.current = null;
      }
      disposed = true;
      robot.dispose();
      robotRef.current = null;
      environment.dispose();
      pmrem.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const colors = getRendererThemeColors(theme);
    scene.background = colors.sceneBackground;

    if (gridRef.current) {
      scene.remove(gridRef.current);
      disposeGrid(gridRef.current);
    }

    const grid = new THREE.GridHelper(2, 20, colors.gridPrimary, colors.gridSecondary);
    gridRef.current = grid;
    scene.add(grid);
    requestRenderRef.current();
  }, [theme]);

  // Update robot when status changes
  useEffect(() => {
    if (!robotRef.current || !status) return;

    if (status.orientation) {
      const next = {
        roll: status.orientation.roll || 0,
        pitch: status.orientation.pitch || 0,
        yaw: status.orientation.yaw || 0
      };
      const prevTarget = targetOrientationRef.current;
      if (
        !prevTarget ||
        Math.abs(next.roll - prevTarget.roll) >= ORIENTATION_DEADBAND_DEG ||
        Math.abs(next.pitch - prevTarget.pitch) >= ORIENTATION_DEADBAND_DEG ||
        Math.abs(next.yaw - prevTarget.yaw) >= ORIENTATION_DEADBAND_DEG
      ) {
        targetOrientationRef.current = next;
        requestRenderRef.current();
      }
    }
  }, [status]);

  useEffect(() => {
    if (!robotRef.current) return;
    const positions = servoPositions ?? status?.servoPositions;
    if (positions && positions.length >= 15) {
      robotRef.current.setServoPositions(positions as number[]);
    }
    const angles = servoAngles ?? status?.servoAngles;
    if (angles && angles.length >= 15) {
      robotRef.current.setServoAngles(angles as number[]);
    }
    requestRenderRef.current();
  }, [servoPositions, servoAngles, status?.servoPositions, status?.servoAngles]);

  useEffect(() => {
    if (!cameraRef.current || !controlsRef.current) return;
    applyCameraPreset(cameraRef.current, controlsRef.current, cameraPreset, fullscreenFraming);
    requestRenderRef.current();
  }, [cameraPreset, fullscreenFraming]);

  useEffect(() => {
    if (!containerRef.current || !cameraRef.current || !controlsRef.current || !rendererRef.current) return;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const renderer = rendererRef.current;

    applyCameraPreset(camera, controls, cameraPreset, fullscreenFraming);
    camera.aspect = containerRef.current.clientWidth / containerRef.current.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    requestRenderRef.current();
  }, [refreshToken, cameraPreset, fullscreenFraming]);

  return <div ref={containerRef} className={className} />;
}
