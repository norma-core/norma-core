import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import URDFLoader, { type URDFRobot } from 'urdf-loader';
import { wifi_lamp } from '@/api/proto.js';
import { useTheme } from '@/hooks/useTheme';
import { appendHash } from '@/utils/asset-hashes';
import { getRendererThemeColors } from '@/utils/theme-colors';
import { urdfJointAngles } from '../arm';

// Copy of hardware/lamp/simulation/nc_lamp.urdf and its meshes (shared with the
// USB servo-bus Lamp model).
const LAMP_URDF = 'devices/lamp/nc_lamp.urdf';

interface Scene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  grid: THREE.GridHelper | null;
  robot: URDFRobot | null;
  frame: number;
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

/**
 * The lamp arm drawn from its URDF at the joint angles the lamp reports. The
 * firmware's degrees follow the URDF convention (shoulder 90 = pointing up), so
 * they go in unchanged; limits are ignored so the drawing shows what the lamp
 * says even where the firmware's limits are wider than the URDF's.
 */
export default function LampArm3D({ joints }: { joints: wifi_lamp.IJoint[] }) {
  const { theme } = useTheme();
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const jointsRef = useRef(joints);
  jointsRef.current = joints;

  const applyJoints = () => {
    const robot = sceneRef.current?.robot;
    if (!robot) return;
    for (const [name, angle] of Object.entries(urdfJointAngles(jointsRef.current))) {
      robot.joints[name]?.setJointValue(angle);
    }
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

    scene.add(new THREE.AmbientLight(0xffffff, 0.7));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(1, 2, 1.5);
    scene.add(sun);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.17, 0);
    controls.enableDamping = true;
    controls.minDistance = 0.25;
    controls.maxDistance = 2;
    controls.update();

    const current: Scene = { renderer, scene, camera, controls, grid: null, robot: null, frame: 0 };
    sceneRef.current = current;

    const loader = new URDFLoader();
    loader.loadMeshCb = (path, manager, done) => {
      new STLLoader(manager).load(
        appendHash(path),
        // The URDF's own material replaces this one once the mesh is in place.
        (geometry) => done(new THREE.Mesh(geometry, new THREE.MeshPhongMaterial({ color: 0x888888 }))),
        undefined,
        (error) => {
          console.error('Failed to load lamp mesh', path, error);
          done(null as unknown as THREE.Object3D, error as Error);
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

    const animate = () => {
      current.frame = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const resize = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = mount;
      renderer.setSize(clientWidth, clientHeight);
      camera.aspect = clientWidth / Math.max(1, clientHeight);
      camera.updateProjectionMatrix();
    });
    resize.observe(mount);

    return () => {
      resize.disconnect();
      cancelAnimationFrame(current.frame);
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
  }, [theme]);

  useEffect(applyJoints, [joints]);

  return <div ref={mountRef} className="h-56 w-full overflow-hidden rounded" aria-label="Lamp arm 3D view" />;
}
