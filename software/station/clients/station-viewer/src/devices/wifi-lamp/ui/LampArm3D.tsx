import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import URDFLoader, { type URDFRobot } from 'urdf-loader';
import { wifi_lamp } from '@/api/proto.js';
import { useTheme } from '@/hooks/useTheme';
import { appendHash } from '@/utils/asset-hashes';
import { getRendererThemeColors } from '@/utils/theme-colors';
import { LAMP_PRINT_LOOK, ringGlow, urdfJointAngles } from '../arm';

// Copy of hardware/lamp/simulation/nc_lamp.urdf and its meshes.
const LAMP_URDF = 'devices/lamp/nc_lamp.urdf';

interface Scene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  grid: THREE.GridHelper | null;
  robot: URDFRobot | null;
  /** The window disc's material, lit with the ring's colour. */
  disc: THREE.MeshStandardMaterial | null;
  /** Pending animation frame, 0 when none. */
  frame: number;
  /** Draws the scene on the next frame; the view only redraws when something changes. */
  requestRender: () => void;
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((m) => m.dispose());
    else material?.dispose();
  });
}

/** Swaps the URDF's plain colours for the printed lamp's; returns the disc material. */
function applyPrintLook(robot: URDFRobot): THREE.MeshStandardMaterial | null {
  const made = new Map<string, THREE.MeshStandardMaterial>();
  robot.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const name = mesh.material?.name ?? '';
    const look = LAMP_PRINT_LOOK[name];
    if (!look) return;
    let material = made.get(name);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        name,
        color: look.color,
        metalness: look.metalness,
        roughness: look.roughness,
        transparent: look.opacity !== undefined,
        opacity: look.opacity ?? 1,
      });
      made.set(name, material);
    }
    mesh.material.dispose();
    mesh.material = material;
  });
  return made.get('clear') ?? null;
}

/**
 * The lamp arm drawn from its URDF at the joint angles the lamp reports. The
 * firmware's degrees follow the URDF convention (shoulder 90 = pointing up), so
 * they go in unchanged; limits are ignored so the drawing shows what the lamp
 * says even where the firmware's limits are wider than the URDF's.
 */
export default function LampArm3D({ joints, pixels }: { joints: wifi_lamp.IJoint[]; pixels?: Uint8Array | null }) {
  const { theme } = useTheme();
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const jointsRef = useRef(joints);
  jointsRef.current = joints;
  const pixelsRef = useRef(pixels);
  pixelsRef.current = pixels;

  const applyGlow = () => {
    const disc = sceneRef.current?.disc;
    if (!disc) return;
    const glow = ringGlow(pixelsRef.current);
    disc.emissive.setRGB(...(glow ?? [0, 0, 0]));
    disc.emissiveIntensity = glow ? 0.9 : 0;
    sceneRef.current?.requestRender();
  };

  const applyJoints = () => {
    const robot = sceneRef.current?.robot;
    if (!robot) return;
    for (const [name, angle] of Object.entries(urdfJointAngles(jointsRef.current))) {
      robot.joints[name]?.setJointValue(angle);
    }
    sceneRef.current?.requestRender();
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, mount.clientWidth / Math.max(1, mount.clientHeight), 0.01, 10);
    camera.position.set(0.55, 0.42, 0.55);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    mount.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(1, 2, 1.5);
    scene.add(sun);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.17, 0);
    controls.enableDamping = true;
    controls.minDistance = 0.25;
    controls.maxDistance = 2;
    controls.update();

    const current: Scene = {
      renderer,
      scene,
      camera,
      controls,
      grid: null,
      robot: null,
      disc: null,
      frame: 0,
      requestRender: () => {
        if (current.frame === 0) current.frame = requestAnimationFrame(render);
      },
    };
    // Damping keeps sending 'change' from update() until the camera settles.
    const render = () => {
      current.frame = 0;
      controls.update();
      renderer.render(scene, camera);
    };
    controls.addEventListener('change', current.requestRender);
    sceneRef.current = current;

    // urdf-loader puts the URDF's material on each mesh as it arrives, after the
    // robot itself is handed over, so the print look goes on once all are in.
    const manager = new THREE.LoadingManager();
    manager.onLoad = () => {
      if (sceneRef.current !== current || !current.robot) return;
      current.disc = applyPrintLook(current.robot);
      applyGlow();
    };
    const loader = new URDFLoader(manager);
    loader.loadMeshCb = (path, meshManager, done) => {
      new STLLoader(meshManager).load(
        appendHash(path),
        // The URDF's own material replaces this one once the mesh is in place.
        (geometry) => {
          if (sceneRef.current !== current) {
            geometry.dispose();
            done(new THREE.Object3D());
            return;
          }
          done(new THREE.Mesh(geometry, new THREE.MeshPhongMaterial({ color: 0x888888 })));
        },
        undefined,
        (error) => {
          console.error('Failed to load lamp mesh', path, error);
          done(new THREE.Object3D(), error instanceof Error ? error : new Error(String(error)));
        },
      );
    };
    loader.load(appendHash(LAMP_URDF), (robot) => {
      if (sceneRef.current !== current) {
        disposeTree(robot);
        return;
      }
      // URDF is Z-up with base_link on the desk; the scene is Y-up.
      robot.rotation.set(-Math.PI / 2, 0, 0);
      for (const joint of Object.values(robot.joints)) {
        joint.ignoreLimits = true;
      }
      scene.add(robot);
      current.robot = robot;
      applyJoints();
    });

    current.requestRender();

    const resize = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = mount;
      renderer.setSize(clientWidth, clientHeight);
      camera.aspect = clientWidth / Math.max(1, clientHeight);
      camera.updateProjectionMatrix();
      current.requestRender();
    });
    resize.observe(mount);

    return () => {
      resize.disconnect();
      cancelAnimationFrame(current.frame);
      controls.removeEventListener('change', current.requestRender);
      disposeTree(scene);
      scene.clear();
      controls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const current = sceneRef.current;
    if (!current) return;
    const colors = getRendererThemeColors(theme);
    current.scene.background = colors.sceneBackground;
    if (current.grid) {
      current.scene.remove(current.grid);
      current.grid.dispose();
    }
    current.grid = new THREE.GridHelper(1, 20, colors.gridPrimary, colors.gridSecondary);
    current.scene.add(current.grid);
    current.requestRender();
  }, [theme]);

  useEffect(applyJoints, [joints]);
  useEffect(applyGlow, [pixels]);

  return <div ref={mountRef} className="h-56 w-full overflow-hidden rounded" aria-label="Lamp arm 3D view" />;
}
