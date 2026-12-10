import { AmbientLight, Container3D, CubeGeometry, DirectionalLight, Geometry3D, Material3D, Matrix4, Mesh3D, Quaternion, View3D, type BaseMaterial3D, type Box, type Camera3D, type Pass3D } from '@pixi/3d';
import { BloomEffect, OutlinePass, ToonMaterial, solidMeshDescriptor } from '@pixi/3d/extras';
import { bodyTurn, type RobotBody } from '../robot/dogzilla.ts';
import { frameTurn, fromRollPitchYaw, send, undo, type Quat, type Vec3 } from '../robot/kinematics.ts';
import type { MeshGeometry } from '../robot/stl.ts';
import { smoothNormals } from '../robot/smooth.ts';
import { meshFiles, rootLink, type Joint, type RobotDescription, type Visual } from '../robot/urdf.ts';
import type { Drives, Stand } from '../robot/identify.ts';
import { Follow } from '../robot/follow.ts';
import type { Solid } from './behind.ts';
import { driveOf, localFrame, type Drive } from '../robot/pose.ts';
import { fitDistance, sightOf } from './fit.ts';
import { REVEAL_MS, rise } from './reveal.ts';
import { ghostOf, type GhostMesh } from '../robot/ghosts.ts';
import { sameRobotStyle, type RobotStyle } from './theme.ts';
import { colourOf, lightnessOf, lightnessOfLight, linearOf, luminanceOf, mixed, type Linear } from './colour.ts';
import { partMaterial, type Material, type Materials, type Part } from '../bench/materials.ts';

/** How much of a ghost shows before it fades out: enough to be read as an arm, not as the robot itself. */
const GHOST_ALPHA = 0.34;
/** How thick a bone is, in metres: a link of a model the console has no ghost of. */
const BONE = 0.012;

/** A robot as the view needs it: its description, which servo moves which of its joints, and how it stands. */
export interface RobotSpec {
  id: string;
  /** Where the robot's description is, on the station: robots described in one place have the same meshes. */
  model?: string;
  description: RobotDescription;
  motors: Drives;
  /** How the robot stands in its description's frame: where its base is, which way is up, and which way it faces. */
  stand: Stand;
  /**
   * What the camera keeps in view: the robot's whole reach, so that it never
   * leaves the view as it moves (the default), or only the pose it is in.
   */
  framing?: 'reach' | 'pose';
}

/** A joint a servo drives, and the node it moves. The maths is `robot/pose.ts`, where it can be tested. */
interface Moved {
  drive: Drive;
  node: Container3D;
}

/**
 * How far a toon outline stands out from a part, in metres: on a tile, and on
 * a bench. A pass's own width is in each mesh's own units, and the meshes are
 * not all in the same ones (an SO-101's are metres, an ElRobot's millimetres),
 * so every part says its own outline, the same on every robot (`materialFor`).
 */
export const INK = { tile: 0.002, bench: 0.002 } as const;

/**
 * Light is shown as it falls, with no film curve after it: a curve made for
 * photographs pales a strong colour and turns its hue (an orange arm came out
 * apricot), and a part is lit to be the colour it is said to be (`lightingOf`).
 */
export const AS_LIT = 'none' as const;

/**
 * Where the light comes from, from what it shines on: above, and to the right
 * and the front, so that the faces turned up and the faces turned to someone
 * looking from the front are both lit. Stood higher, it lit the tops a little
 * more squarely and left the sides people look at in a toon part's shade.
 */
export const SUN_FROM = { x: 1.5, y: 3, z: 2.4 } as const;

/** The toon shader takes the sun whole and this much of the flat fill; the lit one gives back a π-th of both. */
const TOON_FILL = 0.4;

/**
 * Where a robot is lit: alone on a tile, or on the bench. The bench gives
 * half of its fill to the sun instead, so that shadows show on its floor.
 * `sky` is how strongly the sky is there, for metal to reflect: it tints what
 * it lights, so it is kept to a part of the fill.
 */
export const LIT = { tile: { fill: 1, sky: 0.5 }, bench: { fill: 0.5, sky: 0.3 } } as const;

/**
 * The lights a style asks for, as the library's lights take them. A face
 * turned squarely to the light is drawn `style.light` times its own colour:
 * at 1, the colour it is said to be. `style.fill` of that reaches every face,
 * turned to the light or not: the sky's light on a face turned up, and a flat
 * fill for what the sky leaves short. The light from above gives the rest.
 */
export function lightingOf(style: RobotStyle, where: keyof typeof LIT): { sun: number; fill: number; sky: number } {
  const share = Math.min(1, Math.max(0, style.fill * LIT[where].fill));
  const fromAllRound = style.light * share;
  const fromAbove = style.light * (1 - share);
  if (style.style === 'toon') {
    // A toon part takes nothing from the sky.
    return { sun: fromAbove, fill: fromAllRound / TOON_FILL, sky: LIT[where].sky };
  }
  const above = luminanceOf(linearOf(style.sky));
  const sky = above > 0 ? Math.min(LIT[where].sky, fromAllRound / above) : LIT[where].sky;
  return { sun: fromAbove * Math.PI, fill: Math.max(0, fromAllRound - above * sky) * Math.PI, sky };
}

/**
 * The halo round a hologram: what is bright spreads a little of its light
 * about it. On the dark floor a little is plenty, and a soft edge of light is
 * what makes a thing look lit from within; on the part itself the same light
 * is added to what is already bright, and more of it would wash every face to
 * one white. So it is weak and wide.
 */
export const HALO = { threshold: 0.7, intensity: 0.55, radius: 0.65 } as const;

/** The passes a style draws with: an ink outline for the toon style, bloom for the hologram. */
function passesFor(style: RobotStyle): Pass3D[] {
  if (style.style === 'toon') {
    return [new OutlinePass({ width: INK.tile, color: style.outline })];
  }
  if (style.style === 'hologram') {
    return [new BloomEffect(HALO)];
  }
  return [];
}

/** Where the camera looks at the robot from: a three-quarter view from the front right, from above, so that an arm reaching out does not loom. */
const VANTAGE: Vec3 = [0.9, 0.95, 1.15];
/** A long lens: flatter than the default, as a technical illustration is. Vertical, in degrees. */
const LENS = 38;
/** Room left around the robot, as a share of its size. */
const MARGIN = 1.12;
/** The places each servo is put in, across its range, to measure the robot's reach: by servo. */
type Reach = (servo: number) => number;
const REACH: readonly Reach[] = [
  () => 0.5,
  () => 0,
  () => 1,
  (servo) => servo % 2,
  (servo) => 1 - (servo % 2),
];

/**
 * The geometry of a mesh file, shared by every robot of one model. A leader
 * and its follower are the same meshes, and each robot's were parsed, kept on
 * the processor's side and put into the drawing's geometry store separately:
 * four arms were drawn with the data of four. A geometry is made once for a
 * model and a file, and let go when the last robot using it is gone.
 */
export class MeshGeometries {
  private readonly shared = new Map<string, { geometry: Geometry3D; users: number }>();

  /** The geometry of one of a model's mesh files, made by `make` where there is none yet. */
  take(model: string | undefined, file: string, make: () => Geometry3D): Geometry3D {
    const key = `${model ?? ''}\n${file}`;
    const held = this.shared.get(key);
    if (held) {
      held.users += 1;
      return held.geometry;
    }
    const geometry = make();
    this.shared.set(key, { geometry, users: 1 });
    return geometry;
  }

  /** One robot using the geometry is gone; with the last of them the geometry goes. */
  release(model: string | undefined, file: string): void {
    const key = `${model ?? ''}\n${file}`;
    const held = this.shared.get(key);
    if (!held) {
      return;
    }
    held.users -= 1;
    if (held.users === 0) {
      this.shared.delete(key);
      held.geometry.destroy(true);
    }
  }
}

/**
 * A robot as a scene needs it: its links and joints, posed by its servos,
 * and the measure of its reach. It belongs in a scene that lights it, alone
 * on a tile (`RobotView`) or among others on a bench (`BenchView`). Meshes
 * arrive one at a time; each part appears as its mesh does.
 */
export class RobotModel {
  /**
   * The robot's own frame: its origin at the base's underside (or on the floor
   * under a quadruped's body), y up and z the way the robot faces. Where the
   * robot is, is its parent's place in the scene.
   */
  readonly root = new Container3D();
  /** Lifts and tilts the root link inside the robot's own frame (e.g. a quadruped's legs and IMU). */
  private readonly base = new Container3D({ parent: this.root });
  /** The description's own frame, with `stand` undone inside `base`. */
  private readonly urdf = new Container3D({ parent: this.base });
  private readonly nodes = new Map<string, Container3D>();
  /** By servo: the joints it drives. */
  private readonly motors: Array<Moved[]> = [];
  private readonly waiting: Array<{ node: Container3D; link: string; visual: Visual }> = [];
  private readonly geometries = new Map<string, Geometry3D>();
  /** The station's own parts as drawn: each mesh, the link it is on, and whether it is a printed part or a servo. */
  private readonly parts: Array<{ mesh: Mesh3D; link: string; part: 'body' | 'servos'; unit: number }> = [];
  /** Each part's box in its own frame, measured the first time a name asks what it is behind (`solids`). */
  private readonly partBoxes = new WeakMap<Mesh3D, Box>();
  /** Meshes that are not the robot's own but are drawn in one of its parts' materials: the plate a bench stands it on. */
  private readonly painted: Array<{ mesh: Mesh3D; part: Part }> = [];
  /** The style and the materials it is drawn in, and the materials made of them: one for each that differs, shared by every part drawn in it. */
  private drawnStyle: RobotStyle | null = null;
  private materials: Materials = {};
  private readonly made = new Map<string, BaseMaterial3D>();
  /** The shape a robot comes in with, before its own meshes: a low-poly copy of each part, or its bones. */
  private readonly ghostMeshes: Mesh3D[] = [];
  private readonly ghostGeometries = new Map<string, Geometry3D>();
  private ghostMaterial: Material3D | null = null;
  private boneGeometry: Geometry3D | null = null;
  /** When the ghost began to fade, over the robot's rise into its place; null while it stands in full. */
  private ghostFading: number | null = null;
  private ghostsGone = false;
  /** Whether the station's own parts are seen: they are held out of sight until the robot can be shown whole. */
  private partsShown = false;
  private remaining = 0;
  /** Whether the robot was last measured whole, with every part of it drawn. */
  private measured = false;
  /** The servo places it was last drawn in, to be put back in after its reach is measured. */
  private pose: number[] | null = null;
  /** Its joints as drawn, following the station's readings from one to the next (`robot/follow.ts`). */
  private readonly follow = new Follow();
  /** Whether the joints are on their way to the newest reading, to be drawn again on each tick. */
  private following = false;
  /** Its body lift and IMU tilt as drawn, following readings smoothly as joints do. */
  private readonly bodyFollow = new Follow();
  private bodyFollowing = false;
  /** The centre of the box that holds the robot in every pose, in the scene's space, and half of each of its sides: what a camera keeps in view. */
  centre: Vec3 = [0, 0, 0];
  half: Vec3 = [0.6, 0.4, 0.6];

  constructor(
    readonly spec: RobotSpec,
    style: RobotStyle,
    /** The geometries shared with every other robot of the model. */
    private readonly shared: MeshGeometries,
    /** How far a toon outline stands out from its parts, in metres: a robot on a bench is seen from further off than one on a tile. */
    private readonly ink: number = INK.tile,
  ) {
    // The stand is the robot's own frame said in the description's; the description's frame in the robot's is the stand undone.
    const { stand } = spec;
    const turn = undo(frameTurn(stand.up, stand.front));
    const at = send(turn, stand.at);
    this.urdf.position.set(-at[0], -at[1], -at[2]);
    this.turn(this.urdf, turn);
    this.nodes.set(rootLink(spec.description).name, this.urdf);
    this.build(spec.description, spec.motors);
    this.buildGhosts();
    this.remaining = meshFiles(spec.description).length;
    this.setStyle(style);
    this.drawPose(spec.motors.map(() => 0.5));
  }

  /** Whether every mesh of the robot has arrived: it can be shown whole. */
  get whole(): boolean {
    return this.measured && this.remaining <= 0;
  }

  /** Whether a ghost of it is still standing: its own shape, or its bones, before its meshes are drawn. */
  get ghosted(): boolean {
    return this.ghostMeshes.length > 0 && !this.ghostsGone;
  }

  /**
   * Lets the station's own parts be seen, where they were held out of sight
   * until the robot could be shown whole. The ghost stays until it is put
   * away or fades.
   */
  showParts(): void {
    if (this.partsShown) {
      return;
    }
    this.partsShown = true;
    for (const { mesh } of this.parts) {
      mesh.visible = true;
    }
  }

  /** Begins the ghost's fade, over the robot's rise into its place. */
  fadeGhosts(now: number): void {
    if (this.ghostMeshes.length > 0) {
      this.ghostFading = now;
    }
  }

  /** Puts the ghost away at once, where the robot appears whole. */
  hideGhosts(): void {
    this.ghostsGone = true;
    for (const mesh of this.ghostMeshes) {
      mesh.visible = false;
    }
    if (this.ghostMaterial) {
      this.ghostMaterial.alpha = 0;
    }
  }

  /** Whether the ghost is fading out as the robot comes into it. */
  get fading(): boolean {
    return !this.ghostsGone && this.ghostFading !== null && this.ghostMaterial !== null;
  }

  /** Carries the fade on; says whether the ghost is still fading, since then the view is drawn again. */
  tickGhost(now: number): boolean {
    if (this.ghostsGone || this.ghostFading === null || !this.ghostMaterial) {
      return false;
    }
    const along = Math.min(1, (now - this.ghostFading) / REVEAL_MS);
    this.ghostMaterial.alpha = GHOST_ALPHA * (1 - along);
    if (along >= 1) {
      this.hideGhosts();
      return false;
    }
    return true;
  }

  /**
   * Puts the servos where the station says they are. Each value runs from 0,
   * at its joint's lower limit, to 1 at its upper. A reading `live` is
   * followed: the joints go to it from where they are drawn, over about as
   * long as the readings come apart, on the ticks that follow (`tickPose`).
   * Any other is drawn at once: the first, and one the paused timeline is
   * held at.
   */
  setPose(pose: readonly number[], live = false, now: number = performance.now()): void {
    this.follow.aim(pose, now, live);
    this.following = this.follow.moving(now);
    this.drawPose(this.follow.at(now)!);
  }

  /**
   * Lifts and tilts the robot's body inside its own frame (between the floor
   * and its root link), following `live` readings smoothly as joints do.
   * Undefined resets to no lift and no tilt.
   */
  setBody(body: RobotBody | undefined, live = false, now: number = performance.now()): void {
    if (!body) {
      this.bodyFollowing = false;
      this.base.position.set(0, 0, 0);
      this.base.quaternion.set(0, 0, 0, 1);
      return;
    }
    this.bodyFollow.aim([body.liftM, body.rollDeg, body.pitchDeg], now, live);
    this.bodyFollowing = this.bodyFollow.moving(now);
    this.drawBody(this.bodyFollow.at(now)!);
  }

  /** Draws the joints and body where they have got to on their way to the newest reading; says whether either moved. */
  tickPose(now: number): boolean {
    let moved = false;
    if (this.following) {
      // The last tick of a step draws the reading itself.
      this.following = this.follow.moving(now);
      this.drawPose(this.follow.at(now)!);
      moved = true;
    }
    if (this.bodyFollowing) {
      this.bodyFollowing = this.bodyFollow.moving(now);
      this.drawBody(this.bodyFollow.at(now)!);
      moved = true;
    }
    return moved;
  }

  private drawBody(values: readonly number[]): void {
    const [liftM = 0, rollDeg = 0, pitchDeg = 0] = values;
    this.base.position.set(0, liftM, 0);
    this.turn(this.base, bodyTurn(rollDeg, pitchDeg));
  }

  /** Puts the servos in a pose at once: each value from 0, at its joint's lower limit, to 1 at its upper. */
  private drawPose(pose: readonly number[]): void {
    this.pose = [...pose];
    this.motors.forEach((moved, servo) => {
      for (const { drive: joint, node } of moved) {
        const frame = localFrame(joint, pose[servo] ?? 0.5);
        node.position.set(frame.position[0], frame.position[1], frame.position[2]);
        this.turn(node, frame.rotation);
      }
    });
  }

  /**
   * The top of the robot as it stands now, over the middle of what is drawn
   * of it, in the scene's space: where a name goes. Null until a part of it is
   * drawn; until then its reach stands in for it.
   */
  crown(): Vec3 | null {
    if (this.parts.length === 0) {
      return null;
    }
    const bounds = this.root.getLocalBounds().applyMatrix4(this.root.getGlobalTransform());
    const middle = bounds.getCenter();
    return [middle.x, bounds.max.y, middle.z];
  }

  /**
   * The parts drawn now, each as its box in its own frame and that frame in the
   * scene's space: what a name behind the robot is hidden by (`hud/behind.ts`).
   * The station's own parts once they are seen, and the ghost while it stands
   * in. Written into `out` from `from` on, reusing what is there; says where
   * they end.
   */
  solids(out: Solid[], from = 0): number {
    let count = from;
    const add = (mesh: Mesh3D): void => {
      if (!mesh.visible) {
        return;
      }
      // A part's shape does not change, only where it is: its box is measured once.
      let box = this.partBoxes.get(mesh);
      if (!box) {
        box = mesh.getLocalBounds();
        this.partBoxes.set(mesh, box);
      }
      const solid = (out[count] ??= { box, world: new Matrix4(), inverse: new Matrix4() });
      solid.box = box;
      mesh.getGlobalTransform(solid.world);
      solid.inverse.getInverse(solid.world);
      count += 1;
    };
    if (this.partsShown) {
      for (const { mesh } of this.parts) {
        add(mesh);
      }
    }
    if (this.ghosted) {
      for (const mesh of this.ghostMeshes) {
        add(mesh);
      }
    }
    return count;
  }

  /** The node of one of the robot's links, which moves with it: what something placed on that link hangs from. Undefined where the description has no link of that name. */
  link(name: string): Container3D | undefined {
    return this.nodes.get(name);
  }

  /** Measures the robot again, as after it was moved or stood on a floor: its reach is measured where it stands. */
  remeasure(): void {
    const whole = this.measured;
    this.measured = false;
    this.measure();
    this.measured = whole;
  }

  /** Adds a mesh; every part of the robot drawn from it appears. Resolves once the robot was measured again. */
  /** A mesh file of the robot: read where no robot of its model has brought it yet, and drawn from by every part made of it. */
  addMesh(file: string, read: () => MeshGeometry): void {
    let geometry = this.geometries.get(file);
    if (!geometry) {
      geometry = this.shared.take(this.spec.model, file, () => {
        const mesh = read();
        // An STL brings its triangles in order and no index buffer; one is added, vertex by vertex.
        const indices = Uint32Array.from({ length: mesh.positions.length / 3 }, (_, vertex) => vertex);
        // A curve saved as flat strips is one surface again: lit as one, and outlined by one line.
        return new Geometry3D({ positions: mesh.positions, normals: smoothNormals(mesh.positions, mesh.normals), indices });
      });
      this.geometries.set(file, geometry);
    }
    for (let index = this.waiting.length - 1; index >= 0; index -= 1) {
      const part = this.waiting[index]!;
      if (part.visual.mesh === file) {
        this.waiting.splice(index, 1);
        this.draw(part, geometry);
      }
    }
    this.remaining -= 1;
    // Framed again as it grows, and for the last time when the last part is in.
    this.measure();
  }

  /**
   * How the robot is drawn: in the direction's style, each part in what it is
   * said to be made of, over the style's own colours. Changed only when one of
   * them is; the materials it was drawn in before are let go of.
   */
  setStyle(style: RobotStyle, materials: Materials = this.materials): void {
    const key = JSON.stringify([style, materials]);
    if (key === this.styleKey) {
      return;
    }
    this.styleKey = key;
    this.drawnStyle = style;
    this.materials = materials;
    const before = [...this.made.values()];
    this.made.clear();
    for (const part of this.parts) {
      part.mesh.material = this.material(part.part, part.link, part.unit);
    }
    for (const { mesh, part } of this.painted) {
      mesh.material = this.material(part);
    }
    for (const material of before) {
      material.destroy();
    }
    if (this.ghostMaterial) {
      this.ghostMaterial.baseColor = style.body;
    }
  }

  private styleKey = '';

  /**
   * What one of the robot's parts is drawn in, on a link or the robot as a
   * whole: made the first time a part wants it, and shared by every part said
   * alike. `unit` is how many metres one of the mesh's own units is: a toon
   * outline is drawn in those, so parts of meshes in other units are drawn in
   * a material of their own, the same but for that.
   */
  material(part: Part, link: string | null = null, unit = 1): BaseMaterial3D {
    const said = partMaterial(this.materials, part, link);
    const kind = part === 'body' ? 'body' : 'servos';
    const style = this.drawnStyle ?? FALLBACK_STYLE;
    const key = `${kind}:${style.style === 'toon' ? unit : ''}:${JSON.stringify(said)}`;
    let material = this.made.get(key);
    if (!material) {
      material = materialFor(style, kind, said, this.ink / unit);
      this.made.set(key, material);
    }
    return material;
  }

  /** Keeps a mesh that is not the robot's own in one of its parts' materials, as the robot is drawn again: the plate a bench stands it on. */
  paint(mesh: Mesh3D, part: Part): Mesh3D {
    mesh.material = this.material(part);
    this.painted.push({ mesh, part });
    return mesh;
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.nodes.clear();
    for (const file of this.geometries.keys()) {
      this.shared.release(this.spec.model, file);
    }
    this.geometries.clear();
    for (const geometry of this.ghostGeometries.values()) {
      geometry.destroy(true);
    }
    this.ghostGeometries.clear();
    this.boneGeometry?.destroy(true);
    this.boneGeometry = null;
    this.ghostMaterial?.destroy();
    this.ghostMaterial = null;
    for (const material of this.made.values()) {
      material.destroy();
    }
    this.made.clear();
  }

  /**
   * The shape the robot comes in with, before its own meshes: a translucent
   * low-poly copy of every part the console has a ghost of, hung from the same
   * link nodes and at the same visual origins as the real parts, so it is
   * posed and placed as the robot is. A link with no ghost of it is a bone
   * from its parent's frame, and a model the console has no ghost of is all
   * bones.
   */
  private buildGhosts(): void {
    this.ghostMaterial = new Material3D({ baseColor: 0x8899aa, roughness: 0.85, metallic: 0, flatShading: true, alphaMode: 'blend', alpha: GHOST_ALPHA });
    for (const link of this.spec.description.links) {
      const node = this.nodes.get(link.name);
      if (!node) {
        continue;
      }
      for (const visual of link.visuals) {
        if (visual.mesh === '') {
          continue;
        }
        const ghost = ghostOf(this.spec.model, visual.mesh);
        if (ghost) {
          this.addGhost(node, visual, ghost);
        }
      }
    }
    for (const joint of this.spec.description.joints) {
      const child = this.spec.description.links.find((link) => link.name === joint.child);
      const hasGhost = child?.visuals.some((visual) => visual.mesh !== '' && ghostOf(this.spec.model, visual.mesh) !== null) ?? false;
      const parent = this.nodes.get(joint.parent);
      if (!hasGhost && parent) {
        this.addBone(parent, joint);
      }
    }
  }

  private addGhost(node: Container3D, visual: Visual, ghost: GhostMesh): void {
    const geometry = this.ghostGeometry(visual.mesh, ghost);
    const turn = fromRollPitchYaw(visual.origin.rpy);
    const mesh = new Mesh3D({
      geometry,
      material: this.ghostMaterial!,
      position: { x: visual.origin.xyz[0], y: visual.origin.xyz[1], z: visual.origin.xyz[2] },
      quaternion: { x: turn[0], y: turn[1], z: turn[2], w: turn[3] },
      scale: { x: visual.scale[0], y: visual.scale[1], z: visual.scale[2] },
      castShadow: false,
      receiveShadow: false,
      parent: node,
    });
    this.ghostMeshes.push(mesh);
  }

  private ghostGeometry(file: string, ghost: GhostMesh): Geometry3D {
    let geometry = this.ghostGeometries.get(file);
    if (!geometry) {
      geometry = new Geometry3D({ positions: ghost.positions, normals: normalsOf(ghost.positions, ghost.indices), indices: ghost.indices });
      this.ghostGeometries.set(file, geometry);
    }
    return geometry;
  }

  /** A link from its parent's frame to the joint that hangs it there, where there is no ghost of it. */
  private addBone(parent: Container3D, joint: Joint): void {
    const [dx, dy, dz] = joint.origin.xyz;
    const length = Math.hypot(dx, dy, dz);
    if (length < BONE * 2) {
      return;
    }
    this.boneGeometry ??= new CubeGeometry({ width: 1, height: 1, depth: 1 });
    const turn = new Quaternion().setFromUnitVectors({ x: 1, y: 0, z: 0 }, { x: dx / length, y: dy / length, z: dz / length });
    const mesh = new Mesh3D({
      geometry: this.boneGeometry,
      material: this.ghostMaterial!,
      position: { x: dx / 2, y: dy / 2, z: dz / 2 },
      quaternion: { x: turn.x, y: turn.y, z: turn.z, w: turn.w },
      scale: { x: length, y: BONE, z: BONE },
      castShadow: false,
      receiveShadow: false,
      parent,
    });
    this.ghostMeshes.push(mesh);
  }

  private build(description: RobotDescription, motors: Drives): void {
    // A joint is placed once its parent link is, whatever order the description lists them in.
    let pending = description.joints;
    while (pending.length > 0) {
      const rest = pending.filter((joint) => !this.place(joint));
      if (rest.length === pending.length) {
        break;
      }
      pending = rest;
    }
    for (const link of description.links) {
      const node = this.nodes.get(link.name);
      for (const visual of link.visuals) {
        if (node && visual.mesh !== '') {
          this.waiting.push({ node, link: link.name, visual });
        }
      }
    }
    const byName = new Map(description.joints.map((joint) => [joint.name, joint]));
    this.motors.length = motors.length;
    motors.forEach((driven, index) => {
      for (const joint of driven) {
        const described = byName.get(joint.name);
        const node = described ? this.nodes.get(described.child) : undefined;
        if (!node) {
          continue;
        }
        const moved = driveOf(described, joint);
        if (moved) {
          (this.motors[index] ??= []).push({ drive: moved, node });
        }
      }
    });
  }

  /** Hangs a joint's child link under its parent, at the joint's origin. False while the parent is missing. */
  private place(joint: Joint): boolean {
    const parent = this.nodes.get(joint.parent);
    if (!parent) {
      return false;
    }
    const node = new Container3D({ parent, position: { x: joint.origin.xyz[0], y: joint.origin.xyz[1], z: joint.origin.xyz[2] } });
    this.turn(node, fromRollPitchYaw(joint.origin.rpy));
    this.nodes.set(joint.child, node);
    return true;
  }

  private turn(node: Container3D, turn: Quat): void {
    node.quaternion.set(turn[0], turn[1], turn[2], turn[3]);
  }

  private draw(part: { node: Container3D; link: string; visual: Visual }, geometry: Geometry3D): void {
    const { visual, node, link } = part;
    const turn = fromRollPitchYaw(visual.origin.rpy);
    const [r, g, b] = visual.color;
    // The descriptions paint their servos black and their printed parts anything else.
    const servo = r + g + b < 0.2;
    // How many metres one of the mesh's own units is, as the description scales it.
    const unit = Math.cbrt(Math.abs(visual.scale[0] * visual.scale[1] * visual.scale[2])) || 1;
    const mesh = new Mesh3D({
      geometry,
      material: this.material(servo ? 'servos' : 'body', link, unit),
      position: { x: visual.origin.xyz[0], y: visual.origin.xyz[1], z: visual.origin.xyz[2] },
      quaternion: { x: turn[0], y: turn[1], z: turn[2], w: turn[3] },
      scale: { x: visual.scale[0], y: visual.scale[1], z: visual.scale[2] },
      castShadow: true,
      receiveShadow: true,
      visible: this.partsShown,
      parent: node,
    });
    this.parts.push({ mesh, link, part: servo ? 'servos' : 'body', unit });
  }

  /**
   * Measures the robot's reach: the box that holds it in every pose of a few
   * spread across its range, where it stands. A camera keeps that box in
   * view, so the arm never leaves it as it moves.
   */
  private measure(): void {
    // Measured for as long as parts are still arriving. Measured once, from a robot half loaded, the view
    // would hold one part of it at the distance of the whole: the finished arm, as a close-up of its base.
    // A ghost is measured as the parts are: it is the robot's shape, and it rests on the floor while it stands in.
    if (this.measured || this.parts.length + this.ghostMeshes.length === 0) {
      return;
    }
    const drawn = this.pose;
    let box: Box | null = null;
    // Only the pose it is in, where that is all the view has to hold: no pose is put on it.
    const poses: readonly (Reach | null)[] = this.spec.framing === 'pose' ? [null] : REACH;
    for (const reach of poses) {
      if (reach) {
        this.drawPose(this.spec.motors.map((_, servo) => reach(servo)));
      }
      // In the scene's space, not the robot's own frame: the camera looks at the scene.
      const bounds = this.root.getLocalBounds().applyMatrix4(this.root.getGlobalTransform());
      box = box ? box.union(bounds) : bounds;
    }
    this.measured = this.remaining <= 0;
    // Put back where it was: the stretch is the measure's, and to leave it there showed the robot
    // snapped into a pose of full reach for a frame or two each time a part arrived.
    if (drawn) {
      this.drawPose(drawn);
    }
    const centre = box!.getCenter();
    const size = box!.getSize();
    this.centre = [centre.x, centre.y, centre.z];
    this.half = [size.x / 2 || 0.01, size.y / 2 || 0.01, size.z / 2 || 0.01];
  }
}

/**
 * One robot drawn in 3D from its description and posed by its servos, on a
 * `View3D`: a 3D view that sits on the stage like a sprite, so it is drawn by
 * the same renderer as the rest of the HUD and under the same 2D text. This
 * is a robot on its own, filling a tile; the bench puts several in one view.
 */
export class RobotView {
  readonly view: View3D;
  private readonly model: RobotModel;
  private lights: Container3D[] = [];
  private passes: Pass3D[] = [];
  /** The style drawn with now; the scene sends the same object until the direction changes. */
  private style: RobotStyle | null = null;
  /** What its parts were last said to be made of, as written, to be compared with what a scene says. */
  private materialsSaid = '';
  /** When the robot began to be shown; null while its parts are held back for it to be shown whole, and again once it has risen. */
  private showing: number | null = null;
  /** Shown already, and so to be kept in sight: it rises once. */
  private shown = false;
  /** Where the robot's root stands when it has risen. */
  private baseY = 0;
  /** Out of its tile, its GPU state freed until a scene places it again (`hud/parking.ts`); not ticked meanwhile. */
  parked = false;

  constructor(readonly spec: RobotSpec, style: RobotStyle, shared: MeshGeometries) {
    // The passes are given at construction: the view builds its render graph around them.
    this.passes = passesFor(style);
    this.view = new View3D({ width: 1, height: 1, cull: 'off', toneMapping: AS_LIT, passes: this.passes });
    this.view.camera.fov = LENS;
    // The HUD takes the pointer; the robot is only looked at.
    this.view.eventMode = 'none';
    this.view.root.addChild((this.model = new RobotModel(spec, style, shared)).root);
    this.setStyle(style);
    this.frame();
  }

  /** Frees the view's GPU state while it is out of its tile; the next frame that draws it builds it again. */
  park(): void {
    this.parked = true;
    this.view.unload();
  }

  /** Places the view in the HUD, and keeps the robot the same size in it. */
  setRect(rect: { x: number; y: number; w: number; h: number }): void {
    this.view.position.set(rect.x, rect.y);
    if (this.view.width !== rect.w || this.view.height !== rect.h) {
      this.view.width = rect.w;
      this.view.height = rect.h;
      this.frame();
    }
  }

  /** Puts the servos where the station says they are, following a `live` reading from where they are drawn (`RobotModel.setPose`). */
  setPose(pose: readonly number[], live = false): void {
    this.model.setPose(pose, live);
  }

  /** Lifts and tilts the robot's body inside its own frame, following a `live` reading smoothly. */
  setBody(body: RobotBody | undefined, live = false): void {
    this.model.setBody(body, live);
  }

  /** Whether the robot is being shown: it stays out of sight, parts held back, until it can be shown whole. */
  get arrived(): boolean {
    return this.shown;
  }

  /** Adds a mesh; every part of the robot drawn from it appears, out of sight until the robot is whole. */
  addMesh(file: string, read: () => MeshGeometry, now = performance.now()): void {
    this.model.addMesh(file, read);
    this.frame();
    if (this.model.whole) {
      this.show(now);
    }
  }

  /** That nothing more of the robot will arrive: what has is shown, as it is. */
  settle(now = performance.now()): void {
    this.show(now);
  }

  /** Whether it is rising into its tile, or waiting for more of itself to arrive before it can. */
  get moving(): boolean {
    return this.showing !== null;
  }

  /**
   * Goes on with the robot's rise into its place, for as long as it takes, and with its joints' way to the newest
   * reading; says whether either moved it, since then it is not as it was last drawn.
   */
  tick(now: number): boolean {
    const posed = this.model.tickPose(now);
    if (this.showing === null) {
      return posed;
    }
    const at = rise(now - this.showing);
    this.model.root.scale.set(at.scale, at.scale, at.scale);
    this.model.root.y = this.baseY - at.below;
    if (at.done) {
      this.showing = null;
    }
    return true;
  }

  /** Shows the robot from now, if anything of it is there to show; it rises once. */
  private show(now: number): void {
    if (this.shown || this.model.crown() === null) {
      return;
    }
    this.shown = true;
    this.model.showParts();
    this.model.hideGhosts();
    this.baseY = this.model.root.position.y;
    this.showing = now;
    this.tick(now);
  }

  /**
   * How the robot is lit and coloured, by the direction's style, and what its
   * parts are made of. Changed only when what either says is.
   */
  setStyle(style: RobotStyle, materials: Materials = {}): void {
    // Scenes come thirty times a second, each a copy: the same style is never the same object, so it is read.
    const said = JSON.stringify(materials);
    const restyled = !this.style || !sameRobotStyle(this.style, style);
    if (!restyled && said === this.materialsSaid) {
      return;
    }
    this.materialsSaid = said;
    this.model.setStyle(style, materials);
    if (!restyled) {
      return;
    }
    this.style = style;

    for (const light of this.lights) {
      light.removeFromParent();
      light.destroy();
    }
    const lit = lightingOf(style, 'tile');
    const sun = new DirectionalLight({ intensity: lit.sun, position: { ...SUN_FROM } });
    sun.lookAt({ x: 0, y: 0, z: 0 });
    const fill = new AmbientLight({ intensity: lit.fill });
    this.view.root.addChild(sun, fill);
    this.lights = [sun, fill];
    this.view.environment = { skyColor: style.sky, groundColor: style.ground, intensity: lit.sky };

    // The passes belong to the style, so they go with it.
    if (this.view.passes.length !== this.passes.length || this.view.passes.some((pass) => !this.passes.includes(pass))) {
      for (const pass of this.passes) {
        pass.destroy();
      }
      this.passes = passesFor(style);
      this.view.passes = this.passes;
    }
  }

  destroy(): void {
    this.view.passes = [];
    for (const pass of this.passes) {
      pass.destroy();
    }
    this.view.destroy({ children: true });
    this.model.destroy();
  }

  /** Aims the camera so the whole robot fits the view, from every side it is seen. */
  private frame(): void {
    aimCamera(this.view.camera, [this.model], LENS, this.view.width, this.view.height);
  }
}

/**
 * Aims `camera` so that everything given fits the view, from a three-quarter
 * vantage, and says how far back it put the camera. `room` widens what is
 * fitted, for a floor that should show around it. The robots are measured
 * where they stand, so the fit is in the scene's own space.
 */
export function aimCamera(camera: Camera3D, robots: readonly RobotModel[], lens: number, width: number, height: number, vantage: Vec3 = VANTAGE, room = MARGIN): number {
  const sight = sightOf(robots);
  const { centre } = sight;
  const distance = room * fitDistance(sight, vantage, lens, width, height);
  const length = Math.hypot(...vantage) || 1;
  camera.near = Math.max(0.005, distance / 500);
  camera.far = distance * 40;
  camera.position.set(
    centre[0] + (vantage[0] / length) * distance,
    centre[1] + (vantage[1] / length) * distance,
    centre[2] + (vantage[2] / length) * distance,
  );
  camera.lookAt({ x: centre[0], y: centre[1], z: centre[2] });
  return distance;
}

/**
 * The materials of a style. A hologram is a faceted body that glows from
 * within, which bloom lifts: drawn as lines, a mesh took the whole 3D view
 * down with it in `@pixi/3d` 0.1.0, with no error to show for it.
 */
/** The normals a ghost's triangles imply, averaged where a vertex is shared: the shape's own light. */
function normalsOf(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let at = 0; at < indices.length; at += 3) {
    const a = indices[at]! * 3;
    const b = indices[at + 1]! * 3;
    const c = indices[at + 2]! * 3;
    const ux = positions[b]! - positions[a]!;
    const uy = positions[b + 1]! - positions[a + 1]!;
    const uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!;
    const vy = positions[c + 1]! - positions[a + 1]!;
    const vz = positions[c + 2]! - positions[a + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const vertex of [a, b, c]) {
      normals[vertex]! += nx;
      normals[vertex + 1]! += ny;
      normals[vertex + 2]! += nz;
    }
  }
  for (let at = 0; at < normals.length; at += 3) {
    const length = Math.hypot(normals[at]!, normals[at + 1]!, normals[at + 2]!) || 1;
    normals[at]! /= length;
    normals[at + 1]! /= length;
    normals[at + 2]! /= length;
  }
  return normals;
}

/** What a robot is drawn with before any style is given: the bench gives one as soon as it has one. */
const FALLBACK_STYLE: RobotStyle = { style: 'solid', body: 0x888888, servos: 0x222222, light: 1, fill: 0.6, sky: 0x9fb4c8, ground: 0x141a21, floor: 0x1a2232, floorLine: 0x4a6688, outline: 0, wire: 0, glow: 0 };

/**
 * The size of a toon highlight on a part said to be a mirror, as the share of
 * the way round from facing the light that still shines; a matte part has
 * none. A highlight is how a drawing says gloss, and it says it by being
 * there, small and sharp: one that covers a face is read as another colour.
 */
const TOON_HIGHLIGHT = 0.2;

/**
 * The light a toon part catches at its edge, added to its colour: little on a
 * light part, which it would only pale, and more the darker the part, which
 * has no shading to show its shape by and is seen by its edge instead.
 */
const TOON_RIM = { light: 0.06, dark: 0.3 } as const;

/** A part darker than this is outlined in the lighter line: ink does not show on it. */
const DARK_PART = 0.45;

/** How each style draws a printed part and a servo where nothing is said of it: the style's own colour, and these. */
const AS_DRAWN = {
  solid: { body: { roughness: 0.5, metallic: 0.05 }, servos: { roughness: 0.35, metallic: 0.6 } },
  hologram: { body: { roughness: 0.4, metallic: 0 }, servos: { roughness: 0.3, metallic: 0 } },
  toon: { body: { roughness: 0.6 }, servos: { roughness: 0.4 } },
} as const;

/**
 * A hologram is made of light. A part gives off a share of its colour from
 * every face (the style's `glow`), and the light on it adds the rest where it
 * faces the light: its lit side is the colour it is said to be, its far side
 * that share of it, and no side of it is dark.
 *
 * A colour too dark to be seen as light (black gives none off) is made up
 * with the theme's own light until it looks as light as `least`, by OKLab's
 * lightness: dim, of the theme's hue, and still there. A full blue or red is
 * lighter than that, and is left as it is said.
 */
const HOLOGRAM = { least: 0.45 } as const;

/** The light a hologram part of a colour is seen in: its own, made up with the theme's where it is too dark to be seen. */
function seenAs(colour: number, wire: number): Linear {
  const own = linearOf(colour);
  const theme = linearOf(wire);
  const madeUp = (more: number): Linear => [own[0] + theme[0] * more, own[1] + theme[1] * more, own[2] + theme[2] * more];
  if (lightnessOfLight(own) >= HOLOGRAM.least || lightnessOfLight(theme) <= HOLOGRAM.least) {
    return own;
  }
  // How light it looks rises with every bit of the theme's light added, so the least that is enough is found by halving.
  let low = 0;
  let high = 1;
  for (let step = 0; step < 16; step += 1) {
    const middle = (low + high) / 2;
    if (lightnessOfLight(madeUp(middle)) < HOLOGRAM.least) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return madeUp(high);
}

/**
 * The line a toon part is outlined in: the style's ink, and on a part too
 * dark for ink to show on, a line half-way from the ink to the style's own
 * body, so that dark parts side by side are still told apart.
 */
function lineOn(part: number, style: RobotStyle): number {
  return lightnessOf(part) < DARK_PART ? mixed(style.outline, style.body, 0.5) : style.outline;
}

/**
 * A part as the style draws it, made of what it is said to be made of. What
 * is said is drawn as said; what is not is the style's, by a rule short
 * enough to say (`shared/materials.ts` tells an agent what each style shows):
 *
 * - every style lights a part so that the side of it turned to the light is
 *   the colour it is said to be (`lightingOf`);
 * - `toon` steps from that to one darker band inside an ink line, with a
 *   highlight the smaller the rougher the part, and on a dark part a lighter
 *   line and more light at its edge, since shading does not show on it;
 * - `hologram` gives off a share of the part's colour from every face, so
 *   that no side of it is dark, and makes a colour too dark to be seen as
 *   light up with the theme's.
 */
function materialFor(style: RobotStyle, kind: 'body' | 'servos', said: Material, ink: number = INK.tile): BaseMaterial3D {
  const baseColor = said.baseColor ?? style[kind];
  const seeThrough = said.opacity !== undefined && said.opacity < 1;
  const seen = seeThrough ? { alphaMode: 'blend' as const, alpha: said.opacity } : {};
  if (style.style === 'toon') {
    const dark = 1 - lightnessOf(baseColor);
    // The ink outline is the part's back faces, grown and drawn solid before anything see-through is: a part
    // that lets what is behind it show would show its own ink instead, and be drawn grey. It goes without.
    // `ink` is in the mesh's own units, so that the line is as wide on every robot whatever its meshes are in.
    const outline = seeThrough ? false : { shaderDescriptor: solidMeshDescriptor({ color: lineOn(baseColor, style), extrude: ink }) };
    return new ToonMaterial({
      baseColor,
      bands: 2,
      specularSize: TOON_HIGHLIGHT * (1 - (said.roughness ?? AS_DRAWN.toon[kind].roughness)),
      rimIntensity: TOON_RIM.light + (TOON_RIM.dark - TOON_RIM.light) * dark * dark,
      outline: !seeThrough,
      passes: { outline },
      ...seen,
    });
  }
  const light = said.emissive === undefined ? null : { color: said.emissive, strength: 1 };
  if (style.style === 'hologram') {
    const drawn = AS_DRAWN.hologram[kind];
    const surface = { roughness: said.roughness ?? drawn.roughness, metallic: said.metallic ?? drawn.metallic, flatShading: true, ...seen };
    if (light) {
      // A part said to give off a light of its own gives off that, and is otherwise as it is said to be.
      return new Material3D({ baseColor, emissive: light, ...surface });
    }
    // What it gives off and what the light adds come to its colour (`HOLOGRAM`).
    const shown = seenAs(baseColor, style.wire);
    const share = Math.min(1, Math.max(0, style.glow));
    return new Material3D({
      baseColor: colourOf([shown[0] * (1 - share), shown[1] * (1 - share), shown[2] * (1 - share)]),
      emissive: { color: colourOf(shown), strength: share },
      ...surface,
    });
  }
  const drawn = AS_DRAWN.solid[kind];
  return new Material3D({ baseColor, roughness: said.roughness ?? drawn.roughness, metallic: said.metallic ?? drawn.metallic, ...(light ? { emissive: light } : {}), ...seen });
}
