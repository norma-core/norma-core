import {
  AmbientLight,
  ConeGeometry,
  Container3D,
  CubeGeometry,
  CylinderGeometry,
  DirectionalLight,
  FlatMaterial,
  Geometry3D,
  Material3D,
  Mesh3D,
  PlaneGeometry,
  Ray,
  Vector3,
  View3D,
  type BaseMaterial3D,
  type Pass3D,
  type PointData3D,
} from '@pixi/3d';
import { BloomEffect, OutlinePass } from '@pixi/3d/extras';
import { Matrix, Point, Texture } from 'pixi.js';
import { frameTurn, type Vec3 } from '../robot/kinematics.ts';
import { ON_BENCH, type Place } from '../bench/place.ts';
import type { Materials } from '../bench/materials.ts';
import { BENCH_LENS, defaultOrbit, ease, orbitMoment, poseAt, type Orbit, type ViewPoint } from '../layout/orbit.ts';
import { AS_LIT, HALO, INK, RobotModel, SUN_FROM, lightingOf, type RobotSpec, MeshGeometries } from './robot.ts';
import { rise } from './reveal.ts';
import { glideAt, glideMs, samePose, type Pose } from './glide.ts';
import { cameraBasis, directionOf, fitDistance, holdingOf, sightOf, type Reach, type Sight } from './fit.ts';
import { visibilityReport, type VisibilityBox, type VisibilityPose, type ViewVisibilityReport } from './visibility.ts';
import { NAME_RAYS, namePoints, shareHidden, type Solid } from './behind.ts';
import type { NameSpot } from './labels.ts';
import type { Rect, SceneBenchCamera } from './scene.ts';
import type { FieldOfView } from '../bench/field.ts';
import { sameRobotStyle, type RobotStyle } from './theme.ts';

/**
 * The bench in 3D: one view of the whole station, with a floor under it and
 * every robot standing on that floor at the place it was given, moving as its
 * servos report. One view lights them all, so five robots cost one scene and
 * one shadow map, and stand in one another's shadows as they do on a table.
 *
 * The camera stands at a viewpoint (`layout/orbit.ts`); the default is one
 * still point, and when a person or an agent gives an orbit it walks it. It
 * stands far enough back for what it looks at to fit the view from there, and
 * never jumps: whatever moves it, from a new orbit to a robot arriving, it
 * goes there.
 *
 * A robot is shown whole. Its parts are held back as they arrive, and it rises
 * into its place once they are all in. Nor does a robot jump: given a new
 * place in the frame it is in, it glides there (`hud/glide.ts`), and the
 * camera takes in the bench once it has arrived.
 *
 * A camera is drawn where it was said to be: fixed to a link of a robot, a
 * child of that link, so that it goes wherever the arm takes it; or standing
 * on the bench at its place, on a post. Until someone says where a camera is,
 * nothing is drawn for it. Each is drawn in the colour that is its own, the
 * one of the dot before its name on its picture: that is how a picture and
 * the camera it comes from are told for each other. Nothing is drawn between
 * them: a line from a tile across the bench to a camera read as a stray line.
 */

/** How the scene looks besides its robots: the floor's colour and the grid drawn on it. */
export interface BenchLook {
  style: RobotStyle;
  /** The sky the fog fades the far floor into. */
  field: number;
  /** The floor itself. */
  floor: number;
  /** The lines of the grid on the floor. */
  line: number;
  /** How far apart the lines are, in metres. */
  step: number;
}

/** The ring drawn round a camera on the bench, at its lens, on the screen: it stays the same size however far the camera is. */
export interface BenchRingStyle {
  radius: number;
  width: number;
  alpha: number;
}

/** The parts of the scene that are one robot's. */
interface Standing {
  model: RobotModel;
  /** The robot's own frame, where it was put: on the bench, or on another robot. Its origin is the underside of the robot's base. */
  at: Container3D;
  /** What the robot rises into its place by, inside its own frame; what is placed on the robot itself hangs from it. */
  rise: Container3D;
  /** Where it was said to be; null until it is said. */
  place: Place | null;
  /** Whether it is where it was said to be: given its place, and what that is on is there. */
  placed: boolean;
  /** Whether nothing more of it will arrive. */
  complete: boolean;
  /** Whether it has been shown: it stays out of sight until it can be shown whole. */
  shown: boolean;
  /** When it began to rise into its place; null until then, and again once it has. */
  rising: number | null;
  /** Its glide from where it stood to a new place in the same frame (`hud/glide.ts`); null while it stands still. */
  glide: Glide | null;
  /** What its parts are made of: drawn over the style's colours, and kept when the style changes. */
  materials: Materials;
}

/** A robot going from one pose to another in the frame it is in, beginning at `at` and taking `over` milliseconds. */
interface Glide {
  from: Pose;
  to: Pose;
  at: number;
  over: number;
}

/**
 * Where the camera is: what it looks at, the direction it stands in from
 * there, its lens, and what the view has to hold for it, with how far back it
 * stands as a multiple of the distance at which that fits.
 */
interface Stance {
  look: Vec3;
  direction: Vec3;
  lens: number;
  sight: Sight;
  distance: number;
  /** The name of the orbit's point it is at or leaving, where it has one. */
  name?: string;
}

/**
 * A stance put in the scene: how far back the camera stands is decided by
 * where it is, and by how far it holds to what stands on the bench (`hold`,
 * from nothing to wholly).
 */
type Placed = Stance & { back: number; hold: number };

/** Where a view's camera is, for drawing its frustum or asking what it sees. */
export interface ViewCameraPose {
  /** The eye: the look point carried back along the direction. */
  position: Vec3;
  look: Vec3;
  /** From the look point towards the camera. */
  direction: Vec3;
  lens: number;
  near: number;
  far: number;
  /** The width over the height of the view's rectangle. */
  aspect: number;
  /** How far the eye stands from the look point. */
  back: number;
}

/** Another view's camera, as a frustum to draw in this one. */
export interface ViewFrustum {
  id: string;
  label?: string;
  pose: ViewCameraPose;
  color: number;
  /** The camera's own up, where it has one: a station camera may be turned about where it looks. The world's up where not said. */
  up?: Vec3;
  /** The box its eye stays in over its orbit, where this view is to keep that in frame (`BenchView.eyeReach`). */
  hold?: Reach;
}

/**
 * A frustum drawn in a view: one shape, shared by them all, put where its
 * camera is, turned the way it looks and scaled to what it takes in. The
 * camera of another view walks its orbit, and a station camera rides an arm:
 * built anew for each place, the volume and its edges were made and thrown
 * away with every scene.
 */
interface DrawnFrustum {
  color: number;
  /** Whose it is, as a read says it: the view's name, or the station camera's label. */
  label: string;
  /** At the eye, looking along its +z, as wide and as deep as the camera takes in. */
  at: Container3D;
  volume: Mesh3D;
  edges: Mesh3D;
  /** Where the eye is, in the bench's frame: its name hangs there. */
  eye: Vec3;
}

/** Where a station camera on the bench is, as drawn: its lens, the way it looks and its up, all in the bench's frame, with what it takes in. */
export interface StationPose {
  position: Vec3;
  forward: Vec3;
  up: Vec3;
  field: FieldOfView;
}

/** The shapes of a camera's parts. */
interface CameraShapes {
  body: CubeGeometry;
  lens: CylinderGeometry;
  gaze: CylinderGeometry;
  head: ConeGeometry;
  post: CylinderGeometry;
  foot: CylinderGeometry;
}

/** How a camera is drawn, in one colour. */
interface CameraPaint {
  color: number;
  body: FlatMaterial;
  lens: FlatMaterial;
}

/** A camera on the bench, as the scene last said of it. */
interface Fixed {
  /** What was said, as text: compared before anything of it is built again. */
  said: string;
  /** Where it is, and which way it looks. */
  place: Place;
  /** The colour that is this camera's own. */
  color: number;
  /** What it takes in: its frustum is drawn with it, and a view through it sees with it. */
  field: FieldOfView;
  /** The camera as drawn, its lens at the node's origin; null where its robot has no link of that name, and until its robot is there. */
  at: Container3D | null;
  /** What a camera on the bench stands on, the camera at its top; null for one on a robot. */
  stand: Container3D | null;
  /** When its stand began to rise from the floor; null until then, and again once it has. */
  rising: number | null;
}

/** A move of the camera from one stance to wherever the orbit has it, over `over` milliseconds. */
interface Reframe {
  from: Placed;
  at: number;
  over: number;
  curve: (along: number) => number;
  /** The glide into a new orbit: a walk the camera was asked for, not the bench taken in again, so not waited for. */
  entry?: boolean;
}

const ROOM = 1.12;
/** The floor goes on this many times the farthest the camera stands, so that only the fog ends it. */
const FLOOR_REACH = 5;
/** The fog begins this far past the camera's place, as a share of the distance the bench fits in from there, and has swallowed the floor by the second. Nothing on the bench is touched: its far side is nearer the camera than its middle is. */
const FOG_NEAR = 0.25;
const FOG_FAR = 1.4;
/** A place to look at, said as a point or as a link of a robot, has this much room about it, in metres: a viewpoint at distance 1 shows this much around it. */
const PLACE_ROOM = 0.25;
/** How far a robot's name hangs over the top of it, in metres. */
const NAME_GAP = 0.03;
/** A camera drawn where it is mounted, in metres. Its lens is where it is said to be: the mount's own point. */
const CAMERA = { wide: 0.034, tall: 0.026, deep: 0.028, lens: 0.008, barrel: 0.012 } as const;
/** The arrow from the lens that says which way the camera looks: a thin shaft, and a head at the end of it. */
const GAZE = { shaft: 0.045, thickness: 0.0012, head: 0.016, spread: 0.005 } as const;
/** The post a camera stands on where it stands on the bench above the floor, and the foot under it. */
const POST = 0.005;
const FOOT = 0.03;
/**
 * The plate under every robot's base, square to its up: what a robot on a
 * wall, a ceiling or another robot is seen to be fixed to. Its face is a
 * millimetre under the base, so on the floor the floor hides it.
 */
const PLATE = { radius: 0.075, thick: 0.006, under: 0.001 } as const;
/** Room about a stand, in metres, for the bench's camera to keep in view. */
const STAND_ROOM = 0.06;
/** The room about another view's eye that a view which draws its frustum keeps in frame, in metres: the eye is not left on the view's very edge. */
const EYE_ROOM = 0.08;
/** How many moments of its orbit a view's eye is found at, for the box that holds it all the way round. */
const EYE_SAMPLES = 24;
/** A frustum's near end as a share of its far one: a point at the eye, to the size the view draws it at. */
const FRUSTUM_NEAR = 1 / 200;
/** How strong the lines of the grid are, beside the floor. */
const LINE_ALPHA = 0.8;
/**
 * How long the camera takes to take in a bench that changed under it (a robot
 * shown, moved or gone), by how far it has to go: a short way in half a
 * second, and a long way no faster for it.
 */
const REFRAME_MS = { base: 450, perMetre: 350, most: 1400 };
/** How long the bench waits for the parts of an arrival to stop changing the sight before the camera goes to it. */
const FRAME_HOLD_MS = 800;
/** Quick at the start and settling at the end: a reframe begun again while one is under way keeps moving. */
const settle = (along: number): number => 1 - (1 - along) * (1 - along);

export class BenchView {
  readonly view: View3D;
  private readonly stage = new Container3D();
  private readonly robots = new Map<string, Standing>();
  /** The cameras fixed to the bench or to robots on it, by key. */
  private readonly cameras = new Map<string, Fixed>();
  /** The frustums drawn here, by the id of the view or the station camera each is of. */
  private readonly frustums = new Map<string, DrawnFrustum>();
  /** The one shape every frustum is drawn with: a pyramid from the origin along +z, one deep and two across at its far end; made the first time one is drawn. */
  private frustumShape: { volume: Geometry3D; edges: Geometry3D } | null = null;
  /** The boxes other views' eyes stay in, which this view keeps in frame while it takes in the bench as a whole; and those as written, to tell when they change. */
  private eyes: Reach[] = [];
  private eyesKey = '[]';
  /** The shapes of a camera's parts, each made the first time it is drawn and shared by every camera. */
  private readonly cameraShape: Partial<CameraShapes> = {};
  /** How a camera is drawn in each colour: made the first time a camera wants it, and shared by every camera in that colour. */
  private readonly cameraPaints = new Map<number, CameraPaint>();
  private readonly scratch = new Vector3();
  /** The rays through a name and the parts it may be behind, kept from one ask to the next (`nameHidden`). */
  private readonly nameRays = Array.from({ length: NAME_RAYS }, () => new Ray());
  private readonly nameSolids: Solid[] = [];
  /** The plate under every robot: one shape, shared by them all, each drawn in its own robot's plate material (the servos', unless said). */
  private plateGeometry: CylinderGeometry | null = null;
  /** The floor: laid once, and sized by scaling, so that a camera which moves never builds it again. */
  private floor: Mesh3D | null = null;
  private floorMaterial: Material3D | null = null;
  private readonly floorTiles = new Matrix();
  private floorTexture: Texture | null = null;
  private lights: Container3D[] = [];
  private passes: Pass3D[] = [];
  private look: BenchLook | null = null;
  private rect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** The box that holds every robot shown on the bench. */
  private sight: Sight = { centre: [0, 0.2, 0], half: [0.6, 0.4, 0.6] };
  /** The fog: kept, and moved with the camera. The view reads it every time it draws. */
  private readonly haze = { type: 'linear' as const, color: 0, near: 0, far: 0 };
  /** The orbit the camera walks, the one it has by its key, and when it began. */
  private orbit: Orbit = defaultOrbit();
  private orbitKey = '';
  private started = 0;
  /** The camera's move from where it was to wherever it has to be; null once it has arrived. */
  private reframe: Reframe | null = null;
  /** When the camera's next move to take in a changed bench is due, and how long that move takes. */
  private frameAt = 0;
  private frameOver = REFRAME_MS.base;
  /** The last stance put in the scene. */
  private placed: Placed | null = null;
  /** False until the camera is first put in the scene, and once the view's size has changed: it is put right before the view is next drawn. */
  private aimed = false;
  /** The farthest any point of the orbit stands from what it looks at; the floor is sized by it. */
  private floorFor = 3;
  /** The station camera this view's camera stands at and looks through, by its key; null while it walks its orbit. */
  private through: string | null = null;
  /** The up the camera was last turned to looking through a station camera. */
  private throughUp: Vec3 = [0, 1, 0];

  constructor(private readonly geometries: MeshGeometries) {
    this.view = new View3D({ width: 1, height: 1, cull: 'off', toneMapping: AS_LIT, shadowQuality: 'medium', passes: [] });
    // The HUD takes the pointer; the bench is only looked at.
    this.view.eventMode = 'none';
    this.view.root.addChild(this.stage);
    this.view.fog = this.haze;
  }

  /** Where the scene goes on the HUD; the camera keeps everything in view at any size. */
  setRect(rect: Rect): void {
    this.rect = rect;
    this.view.position.set(rect.x, rect.y);
    if (this.view.width !== rect.w || this.view.height !== rect.h) {
      this.view.width = Math.max(1, rect.w);
      this.view.height = Math.max(1, rect.h);
      // A window dragged larger has the camera follow it exactly, with nothing in between.
      this.reframe = null;
      this.frame(true);
    }
  }

  /**
   * The orbit the camera walks, from now. The one it is walking is not begun
   * again; another takes its place at once, the camera going from where it is
   * to the new one's first point in the time the new one gives a move.
   */
  setOrbit(orbit: Orbit, now: number = performance.now()): void {
    const key = JSON.stringify(orbit);
    if (key === this.orbitKey) {
      return;
    }
    this.orbitKey = key;
    this.orbit = orbit;
    // The orbit's clock starts where the glide into it ends: started with the glide, the first point's rest was
    // shorter by the glide, and gone where the glide was the longer. A view placed for the first time has no glide.
    const glide = this.placed ? orbit.travel * 1000 : 0;
    this.started = now + glide;
    this.frameAt = 0;
    this.sizeFloor();
    this.go(now, glide, ease, true);
  }

  /**
   * Has the view's camera stand at a station camera on the bench and look
   * the way it looks, with its field of view, going wherever an arm carries
   * it; or, with null, walk its orbit again, going back to it from where it
   * stood in the time the orbit gives a move. The station camera's own body
   * is not drawn meanwhile: it would stand in the way.
   */
  setThrough(key: string | null, now: number = performance.now()): void {
    if (key === this.through) {
      return;
    }
    const was = this.through;
    this.through = key;
    if (was !== null) {
      this.showBody(was, true);
      if (key === null) {
        this.go(now, this.orbit.travel * 1000, ease, true);
      }
    }
    this.aimed = false;
  }

  /** Where a station camera on the bench is now, which way it looks and its up, with what it takes in; null until it is drawn there. */
  stationPose(key: string): StationPose | null {
    const fixed = this.cameras.get(key);
    const at = fixed?.at;
    if (!fixed || !at || at.parent?.worldVisible === 0) {
      return null;
    }
    const eye = at.toGlobal(ORIGIN, new Vector3());
    const ahead = at.toGlobal(AHEAD, new Vector3());
    const top = at.toGlobal(TOP, new Vector3());
    const forward: Vec3 = [ahead.x - eye.x, ahead.y - eye.y, ahead.z - eye.z];
    const up: Vec3 = [top.x - eye.x, top.y - eye.y, top.z - eye.z];
    const along = Math.hypot(...forward);
    const upward = Math.hypot(...up);
    // A stand still rising from nothing has no size yet, and so no way it looks.
    if (along < 1e-9 || upward < 1e-9) {
      return null;
    }
    return {
      position: [eye.x, eye.y, eye.z],
      forward: [forward[0] / along, forward[1] / along, forward[2] / along],
      up: [up[0] / upward, up[1] / upward, up[2] / upward],
      field: fixed.field,
    };
  }

  /**
   * A station camera's frustum to draw: from its lens, the way it looks, as
   * wide as it takes in, out to as far as the middle of what stands on the
   * bench and no nearer than half a metre.
   */
  stationFrustum(key: string): { pose: ViewCameraPose; up: Vec3 } | null {
    const at = this.stationPose(key);
    if (!at) {
      return null;
    }
    const { position, forward, up, field } = at;
    const reach = Math.max(STATION_REACH, Math.hypot(this.sight.centre[0] - position[0], this.sight.centre[1] - position[1], this.sight.centre[2] - position[2]));
    const back = reach / 1.6;
    return {
      pose: {
        position,
        look: [position[0] + forward[0] * back, position[1] + forward[1] * back, position[2] + forward[2] * back],
        direction: [-forward[0], -forward[1], -forward[2]],
        lens: field.down,
        near: 0.005,
        far: reach,
        aspect: field.aspect,
        back,
      },
      up,
    };
  }

  /** Where this view's camera is now, or null before the camera has been placed. */
  cameraPose(): ViewCameraPose | null {
    const at = this.placed;
    if (!at) {
      return null;
    }
    const { look, direction, lens, back } = at;
    return {
      position: [look[0] + direction[0] * back, look[1] + direction[1] * back, look[2] + direction[2] * back],
      look,
      direction,
      lens,
      near: Math.max(0.005, back / 500),
      far: back * 40,
      aspect: this.rect.w / Math.max(1, this.rect.h),
      back,
    };
  }

  /**
   * Draws the frustums given, each where its camera now is; none takes them
   * all away. A frustum is made once and moved after. The eyes it is given to
   * hold are kept in frame from then on (`held`): where they change, the
   * camera goes to take them in, as it does for a changed bench.
   */
  setFrustums(frustums: readonly ViewFrustum[], now: number = performance.now()): void {
    const wanted = new Set<string>();
    for (const frustum of frustums) {
      wanted.add(frustum.id);
      let drawn = this.frustums.get(frustum.id);
      if (drawn && drawn.color !== frustum.color) {
        this.dropFrustum(drawn);
        drawn = undefined;
      }
      if (!drawn) {
        drawn = this.drawFrustum(frustum.color);
        this.frustums.set(frustum.id, drawn);
      }
      this.putFrustum(drawn, frustum);
    }
    for (const [id, drawn] of [...this.frustums]) {
      if (!wanted.has(id)) {
        this.dropFrustum(drawn);
        this.frustums.delete(id);
      }
    }
    const eyes = frustums.flatMap((frustum) => (frustum.hold ? [frustum.hold] : []));
    // To the centimetre: a box that differs by less is the same box, and the camera is not sent after it.
    const key = JSON.stringify(eyes.map((eye) => [...eye.centre, ...eye.half].map((metres) => Math.round(metres * 100))));
    if (key !== this.eyesKey) {
      const before = this.farthest();
      this.eyesKey = key;
      this.eyes = eyes;
      this.sizeFloor();
      if (this.placed) {
        this.go(now, Math.min(REFRAME_MS.most, REFRAME_MS.base + Math.abs(this.farthest() - before) * REFRAME_MS.perMetre), settle);
      }
    }
  }

  /**
   * Where a frustum's eye is on the HUD, or a point `above` it in metres,
   * for its name. Null where this view draws no such frustum, and while the
   * eye is behind the camera.
   */
  frustumPoint(id: string, out: Point, above = 0): Point | null {
    const eye = this.frustums.get(id)?.eye;
    if (!eye) {
      return null;
    }
    this.scratch.set(eye[0], eye[1] + above, eye[2]);
    return this.view.worldToScreen(this.scratch, out);
  }

  /**
   * The box this view's eye stays in over its orbit, with a little room: what
   * another view keeps in frame to show where this one's camera stands, the
   * whole way round, so that it does not move in and out as this camera
   * walks. Sampled across one round, as `visibility` samples it; one moment
   * for a camera that holds still, or stands at a station camera. Null
   * before the camera is placed.
   */
  eyeReach(): Reach | null {
    if (!this.placed) {
      return null;
    }
    const standing = this.through === null ? null : this.stationPose(this.through);
    const eyes: Vec3[] = standing ? [standing.position] : this.orbitPoses(EYE_SAMPLES).map((pose) => pose.position);
    return sightOf(eyes.map((centre) => ({ centre, half: [EYE_ROOM, EYE_ROOM, EYE_ROOM] })));
  }

  /** Where the camera is at moments spread evenly across one round of its orbit; the one moment of an orbit that holds still. */
  private orbitPoses(samples: number): VisibilityPose[] {
    const points = this.orbit.points;
    const still = points.length <= 1 || (this.orbit.dwell <= 0 && this.orbit.travel <= 0);
    const laps = this.orbit.loop && this.orbit.repeat === 'forever' ? points.length : Math.max(1, points.length - 1);
    const cycle = still ? 0 : laps * (Math.max(0, this.orbit.dwell) + Math.max(0, this.orbit.travel));
    const count = still ? 1 : Math.max(2, Math.min(64, Math.trunc(samples)));
    const poses: VisibilityPose[] = [];
    for (let index = 0; index < count; index += 1) {
      const at = this.stanceAt(this.started + (still ? 0 : (cycle * index) / count) * 1000, true);
      poses.push({
        position: [at.look[0] + at.direction[0] * at.back, at.look[1] + at.direction[1] * at.back, at.look[2] + at.direction[2] * at.back],
        direction: at.direction,
        lens: at.lens,
        aspect: this.rect.w / Math.max(1, this.rect.h),
        near: Math.max(0.005, at.back / 500),
        far: at.back * 40,
      });
    }
    return poses;
  }

  /**
   * What this view has in frame over its camera's orbit: every robot's box,
   * and beside them the eye of each frustum it draws,
   * sampled across one round, with no occlusion. A report is a framing aid,
   * not a pixel measure: an object counts as seen when its centre or a corner
   * is inside the frame.
   */
  visibility(viewId: string, samples = 16): ViewVisibilityReport {
    const boxes: VisibilityBox[] = [...this.robots]
      .filter(([, standing]) => standing.placed && (standing.shown || standing.model.ghosted))
      .map(([id, standing]) => ({ id, label: id, sight: sightOf([standing.model]) }));
    // The eyes of the frustums it draws, each where it is now: a point, in frame or not.
    const eyes: VisibilityBox[] = [...this.frustums.values()].map((drawn) => ({ id: drawn.label, label: drawn.label, sight: { centre: drawn.eye, half: [0, 0, 0] } }));
    // A view that looks through a station camera sees from there alone, as it stands now.
    const standing = this.through === null ? null : this.stationPose(this.through);
    if (standing && this.placed) {
      const { position, forward } = standing;
      const at = this.placed;
      return {
        ...visibilityReport(
          viewId,
          boxes,
          [{ position, direction: [-forward[0], -forward[1], -forward[2]], lens: at.lens, aspect: this.rect.w / Math.max(1, this.rect.h), near: 0.005, far: at.back * 40 }],
          eyes,
        ),
        through: this.through!,
      };
    }
    return visibilityReport(viewId, boxes, this.orbitPoses(samples), eyes);
  }

  /** A frustum to look at: a faint volume from the eye to beyond what it looks at, and its twelve edges, in one colour. Put nowhere yet. */
  private drawFrustum(color: number): DrawnFrustum {
    if (!this.frustumShape) {
      const square = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const;
      // 0..3 the near corners, 4..7 the far ones: the sides, the near face and the far one.
      const positions = new Float32Array([...square.map(([x, y]) => [x * FRUSTUM_NEAR, y * FRUSTUM_NEAR, FRUSTUM_NEAR]), ...square.map(([x, y]) => [x, y, 1])].flat());
      this.frustumShape = {
        volume: new Geometry3D({
          positions,
          indices: new Uint16Array([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0]),
          topology: 'triangle-list',
        }),
        edges: new Geometry3D({ positions, indices: new Uint16Array([0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7]), topology: 'line-list' }),
      };
    }
    const at = new Container3D({ parent: this.stage });
    const volume = new Mesh3D({
      geometry: this.frustumShape.volume,
      material: new FlatMaterial({ baseColor: color, alphaMode: 'blend', alpha: 0.08, doubleSided: true }),
      castShadow: false,
      receiveShadow: false,
      parent: at,
    });
    const edges = new Mesh3D({
      geometry: this.frustumShape.edges,
      material: new FlatMaterial({ baseColor: color, alphaMode: 'blend', alpha: 0.8 }),
      castShadow: false,
      receiveShadow: false,
      parent: at,
    });
    return { color, label: '', at, volume, edges, eye: [0, 0, 0] };
  }

  /**
   * Puts a frustum where its camera is: at the eye, turned the way the
   * camera looks with its own up, as wide as its lens and its frame and as
   * deep as to beyond what it looks at.
   */
  private putFrustum(drawn: DrawnFrustum, frustum: ViewFrustum): void {
    const { pose } = frustum;
    const forward: Vec3 = [-pose.direction[0], -pose.direction[1], -pose.direction[2]];
    const { up } = frustum.up ? basisWith(forward, frustum.up) : cameraBasis(pose.direction);
    const far = Math.max(0.5, Math.min(pose.far, Math.max(0.5, pose.back * 1.6)));
    const tanUp = Math.tan((pose.lens * Math.PI) / 360);
    const tanSide = tanUp * Math.max(0.1, pose.aspect);
    const [x, y, z, w] = frameTurn(up, forward);
    drawn.at.position.set(pose.position[0], pose.position[1], pose.position[2]);
    drawn.at.quaternion.set(x, y, z, w);
    drawn.at.scale.set(far * tanSide, far * tanUp, far);
    drawn.eye = pose.position;
    drawn.label = frustum.label ?? frustum.id;
  }

  /** Takes a frustum off the bench: its own colours with it, and not the shape, which the others share. */
  private dropFrustum(drawn: DrawnFrustum): void {
    drawn.volume.destroy({ material: true });
    drawn.edges.destroy({ material: true });
    drawn.at.destroy();
  }

  /**
   * Walks the orbit and the robots' rise: puts each where it has got to.
   * Called before each draw; says whether anything moved, since then the
   * bench is not as it was last drawn.
   */
  tick(now: number): boolean {
    let moved = false;
    for (const standing of this.robots.values()) {
      if (standing.model.tickGhost(now)) {
        moved = true;
      }
      // Its joints on their way to the station's newest reading.
      if (standing.model.tickPose(now)) {
        moved = true;
      }
      if (standing.rising !== null) {
        moved = true;
        this.raise(standing, now);
      }
      if (standing.glide !== null) {
        moved = true;
        this.glideOn(standing, now);
      }
    }
    for (const fixed of this.cameras.values()) {
      if (fixed.rising !== null) {
        moved = true;
        this.raiseStand(fixed, now);
      }
    }
    // A view that looks through a station camera stands where it is, as an arm carries it: there is no orbit to walk, and no bench to take in.
    const standing = this.through === null ? null : this.stationPose(this.through);
    if (standing) {
      this.frameAt = 0;
      this.reframe = null;
      return this.lookThrough(this.through!, standing) || moved;
    }
    if (this.frameAt !== 0 && now >= this.frameAt) {
      // The bench has stopped changing: now the camera goes to take all of it in, once.
      this.frameAt = 0;
      this.go(now, this.frameOver, settle);
      moved = true;
    }
    if (this.aimed && this.reframe === null && !orbitMoment(this.orbit, (now - this.started) / 1000).moving) {
      return moved;
    }
    this.aim(this.stanceAt(now));
    return true;
  }

  /**
   * What on the bench is still on its way to where it was said to be, in
   * words: robots rising or still arriving, ghosts fading, stands rising, and
   * the camera moving to take in a changed bench. Empty once the bench is as
   * it was last said to be. The camera walking its orbit is no such move: an
   * orbit may walk for good.
   */
  unsettled(): string[] {
    const still: string[] = [];
    for (const [id, standing] of this.robots) {
      if (standing.rising !== null) {
        still.push(`robot ${id} rising`);
      } else if (standing.model.fading) {
        still.push(`robot ${id} fading in`);
      } else if (standing.placed && !standing.complete) {
        still.push(`robot ${id} still arriving`);
      }
      if (standing.glide !== null) {
        still.push(`robot ${id} gliding to its new place`);
      }
    }
    for (const [key, fixed] of this.cameras) {
      if (fixed.rising !== null) {
        still.push(`camera ${key} rising`);
      }
    }
    // The glide into an orbit just asked for is the walk's, as the walk itself is: an orbit with a long travel kept a
    // picture waiting for the whole of it. The bench taken in again, after it changed, is waited for.
    if (this.frameAt !== 0 || (this.reframe !== null && this.reframe.entry !== true)) {
      still.push('the camera moving to take in the bench');
    }
    return still;
  }

  /** The name of the viewpoint the camera is at or leaving, where it has one. */
  get viewpoint(): string | undefined {
    return this.placed?.name;
  }

  /**
   * The cameras on the bench, from now. Each is drawn where it was said to
   * be: on a robot's link, or on a stand at its place, rising from the floor
   * as a robot does. Nothing is built again for a camera said to be where it
   * was; scenes come thirty times a second.
   */
  setCameras(cameras: readonly SceneBenchCamera[], now: number = performance.now()): void {
    const wanted = new Set<string>();
    let changed = false;
    for (const camera of cameras) {
      wanted.add(camera.key);
      const said = JSON.stringify([camera.place, camera.color]);
      const kept = this.cameras.get(camera.key);
      if (kept?.said === said) {
        kept.field = camera.field;
        continue;
      }
      this.takeDown(kept);
      const fixed: Fixed = { said, place: camera.place, color: camera.color, field: camera.field, at: null, stand: null, rising: null };
      this.cameras.set(camera.key, fixed);
      this.putUp(fixed, now);
      changed = true;
    }
    for (const [key, fixed] of this.cameras) {
      if (!wanted.has(key)) {
        this.takeDown(fixed);
        this.cameras.delete(key);
        changed = true;
      }
    }
    // A stand is something else for the bench's camera to take in.
    if (changed) {
      this.frame();
    }
  }

  /**
   * Where a camera is on the HUD: its lens, or a point `above` it in metres,
   * straight up in the scene, for its name. Null until the camera is on the
   * bench, and while whatever it is fixed to is out of sight.
   */
  cameraPoint(key: string, out: Point, above = 0): Point | null {
    const at = this.cameras.get(key)?.at;
    // The camera this view looks through is where the eye is: its name would be written over everything.
    if (!at || at.worldVisible === 0 || key === this.through) {
      return null;
    }
    at.toGlobal(ORIGIN, this.scratch);
    this.scratch.y += above;
    return this.view.worldToScreen(this.scratch, out);
  }

  /**
   * The floor, the light and the robots' look, by the direction's style.
   * Changed only when the look is. Scenes reach the worker as copies, so the
   * look is compared by what it says and never by which object holds it: by
   * object, every scene changed it, and the floor was laid again with every
   * scene.
   */
  setLook(look: BenchLook): void {
    if (this.look && sameLook(this.look, look)) {
      return;
    }
    const first = this.look === null;
    const relaid = this.look?.field !== look.field || this.look?.floor !== look.floor || this.look?.line !== look.line || this.look?.step !== look.step;
    const styleChanged = !this.look || !sameRobotStyle(this.look.style, look.style);
    this.look = look;
    this.haze.color = look.field;
    this.view.background = look.field;
    if (relaid) {
      this.floorTexture?.destroy(true);
      this.floorTexture = null;
    }
    for (const standing of this.robots.values()) {
      standing.model.setStyle(look.style, standing.materials);
    }
    if (styleChanged || first) {
      for (const light of this.lights) {
        light.removeFromParent();
        light.destroy();
      }
      // The bench's light is the style's as a floor wants it (`lightingOf`): more of it from the one side
      // that casts shadows and less from every side at once, so the robots' shadows show on the floor.
      const lit = lightingOf(look.style, 'bench');
      const sun = new DirectionalLight({ intensity: lit.sun, castShadow: true });
      this.lights = [sun, new AmbientLight({ intensity: lit.fill })];
      this.stage.addChild(sun, this.lights[1]!);
      this.view.environment = { skyColor: look.style.sky, groundColor: look.style.ground, intensity: lit.sky };
      for (const pass of this.passes) {
        pass.destroy();
      }
      this.passes = passesForBench(look.style);
      this.view.passes = this.passes;
    }
    this.layFloor();
    this.sizeFloor();
    this.frame(true);
  }

  /** A robot to stand on the bench. It stays out of sight until it is whole and has been given its place. */
  addRobot(id: string, spec: RobotSpec): RobotModel {
    this.removeRobot(id);
    const at = new Container3D();
    const lift = new Container3D({ parent: at });
    const model = new RobotModel(spec, this.look?.style ?? DEFAULT_STYLE, this.geometries, INK.bench);
    lift.addChild(model.root);
    this.plateGeometry ??= new CylinderGeometry({ radiusTop: PLATE.radius, radiusBottom: PLATE.radius, height: PLATE.thick, radialSegments: 32 });
    lift.addChild(model.paint(new Mesh3D({ geometry: this.plateGeometry, material: model.material('plate'), castShadow: true, receiveShadow: true, position: { x: 0, y: -PLATE.under - PLATE.thick / 2, z: 0 } }), 'plate'));
    at.visible = false;
    this.stage.addChild(at);
    const standing: Standing = { model, at, rise: lift, place: null, placed: false, complete: false, shown: false, rising: null, glide: null, materials: {} };
    this.robots.set(id, standing);
    // What was said to be on this robot before the robot was there goes onto it now: robots, and cameras.
    for (const other of this.robots.values()) {
      if (other.place?.on === id) {
        this.attach(other);
      }
    }
    for (const fixed of this.cameras.values()) {
      if (fixed.place.on === id) {
        this.putUp(fixed, performance.now());
      }
    }
    return model;
  }

  robot(id: string): RobotModel | undefined {
    return this.robots.get(id)?.model;
  }

  /** Whether the robot is shown: its name is written plainly over it then, and faintly while it is still coming. */
  revealed(id: string): boolean {
    return this.robots.get(id)?.shown ?? false;
  }

  /** Draws a robot's parts in what they are said to be made of, over the style's colours. */
  paint(id: string, materials: Materials): void {
    const standing = this.robots.get(id);
    if (!standing) {
      return;
    }
    standing.materials = materials;
    standing.model.setStyle(this.look?.style ?? DEFAULT_STYLE, materials);
  }

  /** Puts a robot where it was said to be: its base's underside at `at` in the frame of what it is on, its up and its front as said. */
  place(id: string, place: Place): void {
    const standing = this.robots.get(id);
    if (!standing) {
      return;
    }
    standing.place = place;
    this.attach(standing);
  }

  /**
   * The frame a place is in: the bench's, a robot's own, or one of a robot's
   * links. Null where what it is on is not here, or has no such link.
   */
  private frameOf(place: Place): Container3D | null {
    if (place.on === ON_BENCH) {
      return this.stage;
    }
    const robot = this.robots.get(place.on);
    if (!robot) {
      return null;
    }
    return place.link === null ? robot.rise : (robot.model.link(place.link) ?? null);
  }

  /**
   * Hangs a robot in the frame of what it is on, where its place says. Where
   * that is not here, the robot waits out of sight for it; one that would
   * hang from itself, round a ring of robots each on the next, waits for good.
   */
  private attach(standing: Standing): void {
    const place = standing.place;
    const frame = place ? this.frameOf(place) : null;
    let ring = false;
    for (let node: Container3D | null = frame; node; node = node.parent as Container3D | null) {
      ring ||= node === standing.at;
    }
    if (!place || !frame || ring) {
      const was = standing.placed;
      standing.glide = null;
      this.stage.addChild(standing.at);
      standing.at.visible = false;
      standing.placed = false;
      if (was) {
        this.frame();
      }
      return;
    }
    const to: Pose = { at: [place.at.x, place.at.y, place.at.z], turn: frameTurn([place.up.x, place.up.y, place.up.z], [place.front.x, place.front.y, place.front.z]) };
    // A robot standing in sight, said to be elsewhere in the same frame, glides there; the camera takes in the bench
    // once it has arrived. One put on something else, or not shown yet, is put there at once.
    if (standing.placed && standing.shown && standing.at.parent === frame) {
      if (standing.glide && samePose(standing.glide.to, to)) {
        return;
      }
      const from = this.poseOf(standing);
      if (!samePose(from, to)) {
        standing.glide = { from, to, at: performance.now(), over: glideMs(from, to) };
        return;
      }
    }
    standing.glide = null;
    frame.addChild(standing.at);
    this.pose(standing, to);
    standing.placed = true;
    // In sight from here, with only its ghost in it until it is whole: a robot is known by where it is.
    standing.at.visible = true;
    standing.model.remeasure();
    this.show(standing, performance.now());
    this.frame();
  }

  /**
   * A part of a robot has arrived. It is stood on the floor again, as its
   * reach has grown; it is not shown a part at a time, but shown whole when
   * the last of it is in.
   */
  settled(id: string, now: number = performance.now()): void {
    const standing = this.robots.get(id);
    if (!standing) {
      return;
    }
    // A ghost is whole from the start and its place was measured when it was given one: a part arriving changes
    // nothing of where it stands. A robot without a ghost is stood again as its reach grows, as it always was.
    if (standing.model.ghosted && !standing.model.whole) {
      return;
    }
    // A ghost was framed where it stood; the robot it becomes is within a cell of it, so the camera stays.
    const framedAtItsGhost = standing.model.ghosted;
    standing.model.remeasure();
    if (standing.model.whole) {
      standing.complete = true;
    }
    this.show(standing, now);
    if (!framedAtItsGhost) {
      this.frame();
    }
  }

  /** Nothing more of a robot will arrive, whether or not all of it did: what has is shown, as it is. */
  complete(id: string, now: number = performance.now()): void {
    const standing = this.robots.get(id);
    if (!standing) {
      return;
    }
    // A ghost was framed where it stood; what arrived in its place does not move the camera.
    const framedAtItsGhost = standing.model.ghosted;
    standing.complete = true;
    this.show(standing, now);
    if (!framedAtItsGhost) {
      this.frame();
    }
  }

  removeRobot(id: string): void {
    const standing = this.robots.get(id);
    if (!standing) {
      return;
    }
    const inSight = standing.placed && (standing.shown || standing.model.ghosted);
    this.robots.delete(id);
    // A robot on this one waits on the bench, out of sight, for it to come back; a camera on it goes with it, and comes back with it.
    for (const other of this.robots.values()) {
      if (other.place?.on === id) {
        this.attach(other);
      }
    }
    standing.at.destroy({ children: true });
    standing.model.destroy();
    for (const fixed of this.cameras.values()) {
      if (fixed.place.on === id) {
        fixed.at = null;
      }
    }
    if (inSight) {
      this.frame();
    }
  }

  /**
   * Where a robot's name goes on the HUD: over the top of what is drawn of
   * it; while it is still coming, over the place it has been given on the
   * floor. Null until it has a place, and while that is behind the camera.
   */
  anchorOf(id: string, out: Point): Point | null {
    const standing = this.robots.get(id);
    if (!standing || !standing.placed) {
      return null;
    }
    return this.view.worldToScreen(this.nameAt(standing), out);
  }

  /**
   * How much of a robot's name, written at `spot` on the HUD, is behind
   * another robot on this view: the share of the rays through it that meet a
   * part of one before they reach the name (`hud/behind.ts`). The name is
   * written on the picture, not in the scene, so without this a robot nearer
   * the camera did not hide it.
   */
  nameHidden(id: string, spot: NameSpot): number {
    const standing = this.robots.get(id);
    if (!standing || !standing.placed) {
      return 0;
    }
    return this.hiddenAt(this.nameAt(standing), id, spot);
  }

  /**
   * The same for a camera's name, hung `above` its lens: behind any robot
   * but the one that carries it, whose gripper holds the camera and would
   * otherwise stand in front of its own camera's name.
   */
  cameraNameHidden(key: string, spot: NameSpot, above: number): number {
    const fixed = this.cameras.get(key);
    if (!fixed?.at || fixed.at.worldVisible === 0) {
      return 0;
    }
    fixed.at.toGlobal(ORIGIN, this.scratch);
    this.scratch.y += above;
    return this.hiddenAt(this.scratch, fixed.place.on, spot);
  }

  /** The share of the rays through a name written at `spot` that meet a part of a robot other than `except` before `point`, where the name hangs in the scene. */
  private hiddenAt(point: Vector3, except: string, spot: NameSpot): number {
    let count = 0;
    for (const [other, there] of this.robots) {
      if (other !== except && there.placed && there.at.visible && (there.shown || there.model.ghosted)) {
        count = there.model.solids(this.nameSolids, count);
      }
    }
    if (count === 0) {
      return 0;
    }
    const points = namePoints(spot.x, spot.y, spot.width, spot.height, NAME_RAYS);
    points.forEach((at, index) => this.view.screenToRay(at, this.nameRays[index]));
    return shareHidden(this.nameRays, this.nameRays[0]!.origin.distanceTo(point), this.nameSolids, count);
  }

  /** The point in the scene a robot's name hangs from: over the top of what is drawn of it, or over its place on the floor while it is still coming. */
  private nameAt(standing: Standing): Vector3 {
    if (!standing.shown) {
      standing.at.toGlobal(ORIGIN, this.scratch);
      this.scratch.y += NAME_GAP;
      return this.scratch;
    }
    const crown = standing.model.crown();
    const over = crown ?? standing.model.centre.map((value, axis) => (axis === 1 ? value + standing.model.half[1] : value));
    return this.scratch.set(over[0]!, over[1]! + NAME_GAP, over[2]!);
  }

  /**
   * Frees the view's GPU state while it is off the screen: its recorded draws,
   * its uniforms and buffers, its shadow map. The next frame that draws it
   * builds them again; its scene and robots stay as they are.
   */
  park(): void {
    this.view.unload();
  }

  destroy(): void {
    this.view.passes = [];
    for (const drawn of this.frustums.values()) {
      this.dropFrustum(drawn);
    }
    this.frustums.clear();
    this.frustumShape?.volume.destroy();
    this.frustumShape?.edges.destroy();
    this.frustumShape = null;
    for (const pass of this.passes) {
      pass.destroy();
    }
    for (const id of [...this.robots.keys()]) {
      this.removeRobot(id);
    }
    for (const key of [...this.cameras.keys()]) {
      this.takeDown(this.cameras.get(key));
      this.cameras.delete(key);
    }
    for (const geometry of Object.values(this.cameraShape)) {
      geometry?.destroy();
    }
    this.plateGeometry?.destroy();
    for (const paint of this.cameraPaints.values()) {
      paint.body.destroy();
      paint.lens.destroy();
    }
    this.cameraPaints.clear();
    this.floor?.destroy({ children: true });
    this.floorTexture?.destroy(true);
    this.view.destroy({ children: true });
  }

  /** Shows a robot from now, if it is whole and has its place: it rises from the floor into position. */
  private show(standing: Standing, now: number): void {
    if (standing.shown || !standing.placed || !standing.complete || standing.model.crown() === null) {
      return;
    }
    standing.shown = true;
    standing.at.visible = true;
    standing.model.showParts();
    // Measured again with every part of it in sight: a ghost's shape is within a cell of the robot's, not the robot's.
    standing.model.remeasure();
    if (standing.model.ghosted) {
      // The ghost has stood in its place already: the robot fades into it there, rather than rising through it.
      standing.model.fadeGhosts(now);
      standing.rising = null;
      standing.rise.scale.set(1, 1, 1);
      standing.rise.position.y = 0;
      return;
    }
    standing.rising = now;
    this.raise(standing, now);
  }

  /** Where a robot stands now in the frame it is in. */
  private poseOf(standing: Standing): Pose {
    const { position: p, quaternion: q } = standing.at;
    return { at: [p.x, p.y, p.z], turn: [q.x, q.y, q.z, q.w] };
  }

  /** Stands a robot at a pose in the frame it is in. */
  private pose(standing: Standing, pose: Pose): void {
    standing.at.position.set(pose.at[0], pose.at[1], pose.at[2]);
    standing.at.quaternion.set(pose.turn[0], pose.turn[1], pose.turn[2], pose.turn[3]);
  }

  /** Puts a gliding robot where it has got to; once it is at its new place, it is measured there and the camera takes in the bench. */
  private glideOn(standing: Standing, now: number): void {
    const glide = standing.glide!;
    const along = (now - glide.at) / glide.over;
    this.pose(standing, glideAt(glide.from, glide.to, along));
    if (along >= 1) {
      standing.glide = null;
      standing.model.remeasure();
      this.frame();
    }
  }

  /** Puts a rising robot where it has got to: growing from the floor and settling onto it. */
  private raise(standing: Standing, now: number): void {
    const at = rise(now - standing.rising!);
    standing.rise.scale.set(at.scale, at.scale, at.scale);
    standing.rise.position.y = -at.below;
    if (at.done) {
      standing.rising = null;
    }
  }

  /** Puts a rising stand where it has got to: growing from the floor and settling onto it. */
  private raiseStand(fixed: Fixed, now: number): void {
    const at = rise(now - fixed.rising!);
    fixed.stand!.scale.set(at.scale, at.scale, at.scale);
    fixed.stand!.position.y = -at.below;
    if (at.done) {
      fixed.rising = null;
    }
  }

  /** Draws the camera where the scene says it is. Its robot may not be there yet: it goes on when the robot is. */
  private putUp(fixed: Fixed, now: number): void {
    const paint = this.paintFor(fixed.color);
    const shape = this.cameraShapeOf();
    const place = fixed.place;
    const [x, y, z, w] = frameTurn([place.up.x, place.up.y, place.up.z], [place.front.x, place.front.y, place.front.z]);
    if (place.on !== ON_BENCH) {
      // In the frame of the robot or its link: it goes wherever the arm takes it, and is shown when the robot is.
      const frame = this.frameOf(place);
      if (frame) {
        const at = new Container3D({ parent: frame, position: place.at });
        at.quaternion.set(x, y, z, w);
        this.drawCamera(at, paint, shape);
        fixed.at = at;
      }
      return;
    }
    // On the bench, on a post from the floor up to its lens where its lens is above the floor.
    const height = Math.max(0, place.at.y);
    const stand = new Container3D({ parent: this.stage, position: { x: place.at.x, y: place.at.y - height, z: place.at.z } });
    if (height > 0) {
      part(stand, shape.post, paint.body, { position: { x: 0, y: height / 2, z: 0 }, scale: { x: 1, y: height, z: 1 } });
      part(stand, shape.foot, paint.body, { position: { x: 0, y: 0.002, z: 0 } });
    }
    const head = new Container3D({ parent: stand, position: { x: 0, y: height, z: 0 } });
    head.quaternion.set(x, y, z, w);
    this.drawCamera(head, paint, shape);
    fixed.stand = stand;
    fixed.at = head;
    fixed.rising = now;
    this.raiseStand(fixed, now);
  }

  /** Takes a camera off the bench, with its stand if it had one. */
  private takeDown(fixed: Fixed | undefined): void {
    if (!fixed) {
      return;
    }
    fixed.stand?.destroy({ children: true });
    if (fixed.place.on !== ON_BENCH) {
      // On a robot, only the camera is its own: the link it is fixed to stays.
      fixed.at?.destroy({ children: true });
    }
    fixed.at = null;
    fixed.stand = null;
    fixed.rising = null;
  }

  /** A camera about the origin of `at`: its lens there, its body behind it, looking along +z, with an arrow for where it looks. */
  private drawCamera(at: Container3D, paint: CameraPaint, shape: CameraShapes): void {
    part(at, shape.body, paint.body, { position: { x: 0, y: 0, z: -(CAMERA.deep / 2) - 0.002 } });
    // The barrel, the arrow's shaft and its head are turned from standing upright to lying along the gaze.
    part(at, shape.lens, paint.lens, { position: { x: 0, y: 0, z: CAMERA.barrel / 2 - 0.004 }, rotation: LYING });
    part(at, shape.gaze, paint.body, { position: { x: 0, y: 0, z: CAMERA.barrel - 0.004 + GAZE.shaft / 2 }, rotation: LYING });
    part(at, shape.head, paint.body, { position: { x: 0, y: 0, z: CAMERA.barrel - 0.004 + GAZE.shaft + GAZE.head / 2 }, rotation: LYING });
  }

  /** The shapes of a camera's parts, made the first time one is drawn. */
  private cameraShapeOf(): CameraShapes {
    this.cameraShape.body ??= new CubeGeometry({ width: CAMERA.wide, height: CAMERA.tall, depth: CAMERA.deep });
    this.cameraShape.lens ??= new CylinderGeometry({ radiusTop: CAMERA.lens, radiusBottom: CAMERA.lens, height: CAMERA.barrel, radialSegments: 16 });
    this.cameraShape.gaze ??= new CylinderGeometry({ radiusTop: GAZE.thickness, radiusBottom: GAZE.thickness, height: GAZE.shaft, radialSegments: 6 });
    this.cameraShape.head ??= new ConeGeometry({ radius: GAZE.spread, height: GAZE.head, radialSegments: 10 });
    this.cameraShape.post ??= new CylinderGeometry({ radiusTop: POST, radiusBottom: POST, height: 1, radialSegments: 8 });
    this.cameraShape.foot ??= new CylinderGeometry({ radiusTop: FOOT, radiusBottom: FOOT, height: 0.004, radialSegments: 16 });
    return this.cameraShape as CameraShapes;
  }

  /** How a camera is drawn in `color`: its body, and its lens darker. Shared by every camera in that colour. */
  private paintFor(color: number): CameraPaint {
    let paint = this.cameraPaints.get(color);
    if (!paint) {
      paint = {
        color,
        body: new FlatMaterial({ baseColor: color }),
        lens: new FlatMaterial({ baseColor: dimmed(color) }),
      };
      this.cameraPaints.set(color, paint);
    }
    return paint;
  }

  /**
   * The box, about the middle of what the camera looks at, that holds every
   * camera standing on the bench. They are things on it, and the view does
   * not crop them as it crops what a robot might reach; null where none stands.
   */
  private held(): Sight | null {
    const stands = this.stands();
    return stands.length === 0 ? null : holdingOf(stands, this.whole().centre);
  }

  /**
   * What a view of the bench as a whole takes in: the bench, and with it the
   * eyes this view keeps in frame, in the one box that holds them all. The
   * camera looks at the middle of that box: looking at the middle of the
   * bench with an eye far to one side, half the view was empty floor on the
   * other, and the robots a quarter of the size.
   */
  private whole(bench: Sight = this.sight): Sight {
    return this.eyes.length === 0 ? bench : sightOf([bench, ...this.eyes]);
  }

  /**
   * The box, about the middle of what the camera looks at, that holds every
   * eye whose frustum this view draws and is given to hold (`setFrustums`).
   * An eye is a thing drawn in the view, as a camera on a stand is: a frustum
   * whose eye is out of frame shows as a tint over the floor, and is read as
   * nothing. Null where there is none.
   */
  private eyesHeld(): Sight | null {
    return this.eyes.length === 0 ? null : holdingOf(this.eyes, this.whole().centre);
  }

  /** What the cameras standing on the bench take up, for the bench's camera to keep in view. */
  private stands(): Reach[] {
    return [...this.cameras.values()].flatMap((fixed) => {
      const { x, y, z } = fixed.place.at;
      const height = Math.max(0, y);
      return fixed.stand ? [{ centre: [x, y - height / 2, z], half: [STAND_ROOM, height / 2 + STAND_ROOM, STAND_ROOM] }] : [];
    });
  }

  /**
   * Measures the bench again, sizes the floor for the orbit and aims the sun.
   * Where what is to be seen has changed, the camera goes to take it in
   * (`snap` puts it there at once, for a window dragged larger); where nothing
   * has, it is left where it is.
   */
  private frame(snap = false): void {
    const before = this.sight;
    const farBefore = this.farthest(this.whole(before));
    this.sight = sightOf([...this.standing().map((standing) => standing.model), ...this.stands()]);
    this.sizeFloor();

    // The sun stands over the bench and a little to the side, and shines on its centre.
    const sun = this.lights[0] as DirectionalLight | undefined;
    if (sun) {
      const c = this.sight.centre;
      sun.position.set(c[0] + SUN_FROM.x, c[1] + SUN_FROM.y, c[2] + SUN_FROM.z);
      sun.lookAt({ x: c[0], y: c[1], z: c[2] });
    }
    if (snap) {
      this.frameAt = 0;
      this.reframe = null;
      this.aimed = false;
    } else if (!sameSight(before, this.sight)) {
      // By how far the camera has to go: the middle of the bench has moved, and it stands further back or nearer.
      const [x, y, z] = this.sight.centre;
      const travel = Math.hypot(x - before.centre[0], y - before.centre[1], z - before.centre[2]) + Math.abs(this.farthest() - farBefore);
      this.frameOver = Math.min(REFRAME_MS.most, REFRAME_MS.base + travel * REFRAME_MS.perMetre);
      // A robot arrives a part and a ghost at a time; the camera waits for the bench to stop changing before it goes.
      this.frameAt = performance.now() + FRAME_HOLD_MS;
    }
  }

  /**
   * Has the camera go from where it is to wherever the orbit has it, over
   * `over` milliseconds. The stance it leaves has its distance read again for
   * its own direction, so that it keeps that as the view turns.
   */
  private go(now: number, over: number, curve: Reframe['curve'], entry = false): void {
    const was = this.placed;
    this.reframe = was ? { from: { ...was, distance: was.back / (fitDistance(was.sight, was.direction, was.lens, this.rect.w, this.rect.h) * ROOM) }, at: now, over, curve, ...(entry ? { entry } : {}) } : null;
    this.aimed = false;
  }

  /**
   * What the bench's camera takes in: the robots shown on it, and those still standing in as ghosts where they
   * are placed. A ghost is a robot the eye is waiting for; framing only the first one shown cropped the others.
   */
  private standing(): Standing[] {
    return [...this.robots.values()].filter((standing) => standing.placed && (standing.shown || standing.model.ghosted));
  }

  /** The farthest the camera stands from what it looks at, over the orbit's points, with the bench as it is or as it was. */
  private farthest(sight = this.whole()): number {
    let far = 0;
    const kept = [this.held(), this.eyesHeld()].filter((held): held is Sight => held !== null);
    for (const point of this.orbit.points) {
      const direction = directionOf(point.azimuth, point.elevation);
      const lens = point.lens ?? BENCH_LENS;
      far = Math.max(far, ROOM * point.distance * fitDistance(point.target ? this.sightFor(point.target) : sight, direction, lens, this.rect.w, this.rect.h));
      if (!point.target) {
        for (const held of kept) {
          far = Math.max(far, ROOM * fitDistance(held, direction, lens, this.rect.w, this.rect.h));
        }
      }
    }
    return far;
  }

  /**
   * Where the camera is at a moment: on the orbit, between its two points,
   * and going from the stance it had towards that where the view has to take
   * in something new. It stands far enough back for the box it looks at to
   * fit the view from where it is.
   */
  private stanceAt(time: number, atRest = false): Placed {
    const seconds = (time - this.started) / 1000;
    const pose = poseAt(orbitMoment(this.orbit, seconds));
    const lens = pose.lens ?? BENCH_LENS;
    // What it looks at, and the box the view holds for it, go from the point it has left to the one it comes to.
    const same = pose.comingTo === pose.target;
    const lookFrom = this.lookPoint(pose.target);
    const lookTo = same ? lookFrom : this.lookPoint(pose.comingTo);
    const sightFrom = this.sightFor(pose.target);
    const sightTo = same ? sightFrom : this.sightFor(pose.comingTo);
    // What stands on the bench is held only while the view takes in the bench as a whole: a viewpoint on one robot, or on a place, is a close look.
    const holdFrom = pose.target ? 0 : 1;
    const holdTo = pose.comingTo ? 0 : 1;
    let hold = holdFrom + (holdTo - holdFrom) * pose.along;
    const fresh: Stance = {
      look: between(lookFrom, lookTo, pose.along),
      direction: directionOf(pose.azimuth, pose.elevation),
      lens,
      sight: { centre: between(sightFrom.centre, sightTo.centre, pose.along), half: between(sightFrom.half, sightTo.half, pose.along) },
      distance: pose.distance,
      name: pose.name,
    };
    let stance = fresh;
    let was: Placed | null = null;
    let along = 1;
    // Asked where the orbit has the camera at rest (`orbitPoses`), a move under way is neither followed nor ended: the
    // moments asked of are not now, and a move was once ended by being asked of one after it.
    const move = atRest ? null : this.reframe;
    if (move && time - move.at < move.over) {
      // From where the camera was towards where the orbit has it now.
      along = move.curve((time - move.at) / move.over);
      was = move.from;
      hold = was.hold + (hold - was.hold) * along;
      const turned = between(was.direction, fresh.direction, along);
      const size = Math.hypot(...turned);
      stance = {
        look: between(was.look, fresh.look, along),
        direction: size > 1e-6 ? [turned[0] / size, turned[1] / size, turned[2] / size] : fresh.direction,
        lens: was.lens + (fresh.lens - was.lens) * along,
        sight: fresh.sight,
        distance: fresh.distance,
        name: along < 0.5 ? was.name : fresh.name,
      };
    } else if (move) {
      this.reframe = null;
    }
    const { direction } = stance;
    let back = ROOM * stance.distance * fitDistance(stance.sight, direction, stance.lens, this.rect.w, this.rect.h);
    if (was && along < 1) {
      // What the stance it left would need, from where the camera now is, is mixed in with what the new one does.
      const needed = ROOM * was.distance * fitDistance(was.sight, direction, stance.lens, this.rect.w, this.rect.h);
      back = needed + (back - needed) * along;
    }
    // A camera standing on the bench is a thing on it, not what a robot might reach: where the view crops the reach, it is held far enough back to keep it.
    const held = this.held();
    if (held) {
      back = Math.max(back, hold * ROOM * fitDistance(held, direction, stance.lens, this.rect.w, this.rect.h));
    }
    // An eye whose frustum the view draws is kept in frame as a stand is. It may be far outside what the bench needs, so
    // the camera goes back to it from where it stood: the view does not jump as a frustum is asked for.
    const eyes = this.eyesHeld();
    if (eyes) {
      const needed = hold * ROOM * fitDistance(eyes, direction, stance.lens, this.rect.w, this.rect.h);
      back = Math.max(back, was && along < 1 ? Math.min(needed, was.back + (needed - was.back) * along) : needed);
    }
    return { ...stance, back, hold };
  }

  /** Puts the camera at a stance, and the fog where it hides the floor's far edge and nothing on the bench. */
  private aim(at: Placed): void {
    const camera = this.view.camera;
    const { look, direction, back } = at;
    camera.fov = at.lens;
    camera.near = Math.max(0.005, back / 500);
    camera.far = back * 40;
    camera.position.set(look[0] + direction[0] * back, look[1] + direction[1] * back, look[2] + direction[2] * back);
    camera.lookAt({ x: look[0], y: look[1], z: look[2] });
    // The bench's own fit sets the scale, whether the camera looks at all of it or at one robot: the floor ends as far off
    // either way. A view that keeps other views' eyes in frame takes its scale from them too, so that none is in the fog.
    const scale = fitDistance(this.whole(), direction, at.lens, this.rect.w, this.rect.h);
    this.haze.near = back + scale * FOG_NEAR;
    this.haze.far = back + scale * FOG_FAR;
    this.placed = at;
    this.aimed = true;
  }

  /**
   * Puts the camera at a station camera, looking the way it looks and turned
   * as it is, seeing at least all it takes in: its height, or its width where
   * the view is narrower than its picture. The fog is set as `aim` sets it,
   * from the middle of the bench. Says whether the camera moved.
   */
  private lookThrough(key: string, at: StationPose): boolean {
    this.showBody(key, false);
    const aspect = this.rect.w / Math.max(1, this.rect.h);
    const tanDown = Math.max(Math.tan((at.field.down * Math.PI) / 360), Math.tan((at.field.across * Math.PI) / 360) / aspect);
    const lens = (2 * Math.atan(tanDown) * 180) / Math.PI;
    const { position, forward, up } = at;
    const c = this.sight.centre;
    const back = Math.max(STATION_REACH, Math.hypot(c[0] - position[0], c[1] - position[1], c[2] - position[2]));
    const look: Vec3 = [position[0] + forward[0] * back, position[1] + forward[1] * back, position[2] + forward[2] * back];
    const direction: Vec3 = [-forward[0], -forward[1], -forward[2]];
    const was = this.placed;
    if (this.aimed && was && was.lens === lens && sameVec(was.look, look) && sameVec(was.direction, direction) && sameVec(this.throughUp, up)) {
      return false;
    }
    const camera = this.view.camera;
    camera.fov = lens;
    camera.near = 0.005;
    camera.far = back * 40;
    camera.position.set(position[0], position[1], position[2]);
    camera.lookAt({ x: look[0], y: look[1], z: look[2] }, { x: up[0], y: up[1], z: up[2] });
    const scale = fitDistance(this.sight, direction, lens, this.rect.w, this.rect.h);
    this.haze.near = back + scale * FOG_NEAR;
    this.haze.far = back + scale * FOG_FAR;
    this.placed = { look, direction, lens, sight: this.sight, distance: 1, back, hold: 0 };
    this.throughUp = up;
    this.aimed = true;
    return true;
  }

  /** Shows a station camera's body, or leaves it undrawn while a view looks through it. */
  private showBody(key: string, shown: boolean): void {
    for (const piece of this.cameras.get(key)?.at?.children ?? []) {
      if (piece.visible !== shown) {
        piece.visible = shown;
      }
    }
  }

  /**
   * Where the link a viewpoint names is in the scene: the origin of the
   * link's own frame, which the robot's joints carry. Null where it names
   * none, or the robot as it is drawn has no link of that name.
   */
  private linkPoint(target: ViewPoint['target'], standing: Standing): Vec3 | null {
    const node = target?.link === undefined ? undefined : standing.model.link(target.link);
    if (!node) {
      return null;
    }
    node.toGlobal(ORIGIN, this.scratch);
    return [this.scratch.x, this.scratch.y, this.scratch.z];
  }

  /** The point a viewpoint looks at: a robot on the bench or a link of it, a place on the floor, or the middle of the bench. */
  private lookPoint(target: ViewPoint['target']): Vec3 {
    const standing = target?.robot ? this.robots.get(target.robot) : undefined;
    if (standing && (standing.shown || standing.model.ghosted)) {
      return this.linkPoint(target, standing) ?? standing.model.centre;
    }
    if (target?.at) {
      return [target.at.x, target.at.y, target.at.z];
    }
    return this.whole().centre;
  }

  /** What the view holds for a viewpoint: the robot it names, a little room about a link of it or about a place, or the whole bench. */
  private sightFor(target: ViewPoint['target']): Sight {
    const standing = target?.robot ? this.robots.get(target.robot) : undefined;
    if (standing && (standing.shown || standing.model.ghosted)) {
      const link = this.linkPoint(target, standing);
      return link ? { centre: link, half: [PLACE_ROOM, PLACE_ROOM, PLACE_ROOM] } : sightOf([standing.model]);
    }
    if (target?.at) {
      return { centre: [target.at.x, target.at.y, target.at.z], half: [PLACE_ROOM, PLACE_ROOM, PLACE_ROOM] };
    }
    return this.whole();
  }

  /**
   * Lays the floor, once: a plane of one metre, under everything. It is sized
   * by scaling (`sizeFloor`), never built again, as a mesh built again is a
   * shader compiled again, and the view stands still while it is.
   */
  private layFloor(): void {
    if (this.floor || !this.look) {
      return;
    }
    this.floorMaterial = new Material3D({ baseColorTexture: this.gridTexture(this.look) ?? Texture.WHITE, roughness: 0.96, metallic: 0, specular: { factor: 0 }, uvTransform: this.floorTiles });
    this.floor = new Mesh3D({
      geometry: new PlaneGeometry({ width: 1, height: 1 }),
      material: this.floorMaterial,
      rotation: { x: -Math.PI / 2, y: 0, z: 0 },
      castShadow: false,
      receiveShadow: true,
    });
    this.stage.addChild(this.floor);
  }

  /** Sizes the floor to go on past where the fog ends it from wherever the camera stands, with the grid keeping its step. */
  private sizeFloor(): void {
    const look = this.look;
    if (!look || !this.floor || !this.floorMaterial) {
      return;
    }
    const reach = this.standing().reduce((far, standing) => Math.max(far, Math.abs(standing.model.centre[0]) + standing.model.half[0], Math.abs(standing.model.centre[2]) + standing.model.half[2]), 0.6);
    const far = Math.max(reach + 0.5, this.farthest() * FLOOR_REACH);
    if (Math.abs(far - this.floorFor) > Math.max(0.01, this.floorFor * 0.002)) {
      this.floorFor = far;
      const size = far * 2;
      this.floor.scale.set(size, size, 1);
      // The grid keeps its step across the floor: as many tiles as the floor is steps wide.
      this.floorTiles.identity().scale(Math.max(1, Math.round(size / look.step)), Math.max(1, Math.round(size / look.step)));
      this.floorMaterial.uvTransform = this.floorTiles;
    }
    const texture = this.gridTexture(look);
    if (texture && this.floorMaterial.textures.baseColor !== texture) {
      this.floorMaterial.textures.baseColor = texture;
    }
  }

  /** A tile of the grid: the floor's colour with a line along two edges, so that tiled it is a grid of the step's size. */
  private gridTexture(look: BenchLook): Texture | null {
    if (this.floorTexture) {
      return this.floorTexture;
    }
    if (typeof OffscreenCanvas === 'undefined') {
      return null;
    }
    // A tile of 128 pixels to a step of a quarter metre is half a millimetre to two: fine enough that
    // the mips made of it let the grid thin out with distance instead of breaking into moiré, and
    // coarse enough that a line is still a line where the camera stands.
    const side = 128;
    const canvas = new OffscreenCanvas(side, side);
    const context = canvas.getContext('2d');
    if (!context) {
      return null;
    }
    context.fillStyle = colour(look.floor);
    context.fillRect(0, 0, side, side);
    context.fillStyle = colour(look.line);
    context.globalAlpha = LINE_ALPHA;
    context.fillRect(0, 0, side, 2);
    context.fillRect(0, 0, 2, side);
    const texture = Texture.from(canvas);
    texture.source.style.addressMode = 'repeat';
    texture.source.style.scaleMode = 'linear';
    texture.source.style.maxAnisotropy = 4;
    texture.source.autoGenerateMipmaps = true;
    this.floorTexture = texture;
    return texture;
  }
}

/** The point `along` of the way from `from` to `to`. */
function between(from: Vec3, to: Vec3, along: number): Vec3 {
  return [from[0] + (to[0] - from[0]) * along, from[1] + (to[1] - from[1]) * along, from[2] + (to[2] - from[2]) * along];
}

function sameLook(a: BenchLook, b: BenchLook): boolean {
  return (
    sameRobotStyle(a.style, b.style) &&
    a.field === b.field &&
    a.floor === b.floor &&
    a.line === b.line &&
    a.step === b.step
  );
}

function sameSight(a: Sight, b: Sight): boolean {
  return a.centre.every((value, axis) => value === b.centre[axis]) && a.half.every((value, axis) => value === b.half[axis]);
}

/** The point a camera's lens is at, in the camera's own frame. */
const ORIGIN = { x: 0, y: 0, z: 0 };
/** A point ahead of a camera's lens, and one above it, in its own frame: it looks along +z, its top +y. */
const AHEAD = { x: 0, y: 0, z: 1 };
const TOP = { x: 0, y: 1, z: 0 };
/** The least distance a station camera's frustum reaches, and a view through one keeps its fog beyond, in metres. */
const STATION_REACH = 0.5;

/** Two vectors alike to well under what can be seen. */
function sameVec(a: Vec3, b: Vec3): boolean {
  return Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7 && Math.abs(a[2] - b[2]) < 1e-7;
}

/** The right and the up of a camera looking along `forward` and turned so that its top is towards `top`. */
function basisWith(forward: Vec3, top: Vec3): { right: Vec3; up: Vec3 } {
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const side = cross(forward, top);
  const size = Math.hypot(...side) || 1;
  const right: Vec3 = [side[0] / size, side[1] / size, side[2] / size];
  return { right, up: cross(right, forward) };
}
/** A shape the library stands upright, laid along the gaze: its +y becomes the camera's +z. */
const LYING = { x: Math.PI / 2, y: 0, z: 0 };
/** One part of what the console puts on the bench: fixed to its node, and casting no shadow, as the bench casts none for it. */
function part(parent: Container3D, geometry: Geometry3D, material: BaseMaterial3D, at: { position: PointData3D; rotation?: PointData3D; scale?: PointData3D | number }): Mesh3D {
  return new Mesh3D({ geometry, material, castShadow: false, receiveShadow: false, ...at, parent });
}

/** A colour with each of its channels taken this share of the way to black. */
function dimmed(value: number, share = 0.25): number {
  const channel = (shift: number): number => Math.round(((value >> shift) & 255) * share);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

function colour(value: number): string {
  return `#${value.toString(16).padStart(6, '0')}`;
}

/** What a robot is drawn with until a scene brings its direction's style. */
const DEFAULT_STYLE: RobotStyle = { style: 'solid', body: 0x888888, servos: 0x222222, light: 1, fill: 0.6, sky: 0x9fb4c8, ground: 0x141a21, floor: 0x1a2232, floorLine: 0x4a6688, outline: 0, wire: 0, glow: 0 };

export function passesForBench(style: RobotStyle): Pass3D[] {
  if (style.style === 'toon') {
    // Each part says its own outline (`materialFor`): the pass's is for anything drawn in a material that says none.
    return [new OutlinePass({ width: INK.bench, color: style.outline })];
  }
  if (style.style === 'hologram') {
    return [new BloomEffect(HALO)];
  }
  return [];
}
