/**
 * The console as an MCP server: the methods an agent has (`src/agent/methods.ts`)
 * as tools, for any client that speaks the Model Context Protocol. The
 * protocol is JSON-RPC 2.0 and this file is the whole of it: `initialize`,
 * `ping`, `tools/list`, `tools/call`, `resources/list` and `resources/read`.
 * Nothing is kept between requests, so nothing here knows a connection: the
 * transport (`agent.ts`) carries a POST here and writes what comes back.
 *
 * One tool and one resource are no method of the renderer's: `screenshot` is
 * a picture of the console's window, or of one panel of it, as the main
 * process takes it. An agent that arranges a screen has to see it: it takes
 * one before it begins and after each change, where a person at the screen
 * would only look.
 *
 * It is written by hand, to the specification's Streamable HTTP transport,
 * because the main process has no dependencies and the official SDK would
 * bring a dozen. The official SDK's client is run against it in the tests.
 *
 * A tool is a method with its dots as underscores (`layout.apply` is
 * `layout_apply`). What a tool may take is said in the method's own words,
 * in the schema's description, and checked where it lands: the console
 * answers what was wrong in words, as it does on the link.
 */
import { PANEL_ASK, WAIT_SECONDS, type PanelFrame, type PanelOnScreen } from '../shared/agent-methods';
import type { AgentAnswer } from '../shared/bridge';
import { behindSaid, clockOf, type ConsoleStamp } from '../shared/console-stamp';

/** The versions of the protocol this server speaks, the newest first. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;

/** What a client is answered where it asks for a version this server does not know. */
const FALLBACK_VERSION: string = '2025-06-18';

/** JSON-RPC error codes, as the protocol numbers them. */
const ERROR = { parse: -32700, invalid: -32600, method: -32601, params: -32602, internal: -32603 } as const;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface RpcRequest {
  jsonrpc: '2.0';
  id: Json;
  method: string;
  params?: unknown;
}

export interface RpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

export type RpcError = { jsonrpc: '2.0'; id: Json; error: { code: number; message: string; data?: unknown } };
export type RpcResult = { jsonrpc: '2.0'; id: Json; result: unknown };
/** A response is one of these, for a request; a notification has none. */
export type RpcResponse = RpcResult | RpcError;

/**
 * A call to the console. The site a call about one is for travels beside its
 * parameters (`site`, an id from `console_describe`): where none is named,
 * it is the first site's. A site is a station with its own bench and its own
 * recording.
 */
export type Call = (method: string, params: unknown, site?: string) => Promise<AgentAnswer>;

/** A picture of the console's window, as the main process takes it: the image as base64, with its type and its size in pixels. A rectangle takes just that part of the page. */
export interface Capture {
  (asked: { scale: number; format: 'png' | 'jpeg'; rect?: { x: number; y: number; w: number; h: number } }): Promise<{ data: string; mimeType: string; width: number; height: number }>;
}

/** The server as it tells of itself. */
export interface ServerInfo {
  name: string;
  version: string;
  /** Takes a picture of the console's window; undefined where this console cannot. */
  capture?: Capture;
}

/** A JSON Schema for a tool's arguments, as MCP carries it. */
export interface Schema {
  type: 'object';
  description?: string;
  properties?: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface Tool {
  name: string;
  description: string;
  inputSchema: Schema;
  annotations: { readOnlyHint: boolean };
}

export interface Resource {
  uri: string;
  name: string;
  description?: string;
  mimeType: string;
}

/** What every call is answered from: the methods, as `agent.describe` tells of them. */
export interface Methods {
  [method: string]: { params: string; what: string };
}

const NOTHING: Schema = { type: 'object', properties: {}, additionalProperties: false };
const item = (description: string): Record<string, unknown> => ({ type: 'object', description });
/** The site a call about one is for: an argument of the tools whose method is about one site. */
const SITE: Record<string, unknown> = { type: 'string', description: 'the id of the site, as `console_describe` tells of it; the first site where none is named' };
/** The methods about one site, whose tools take that site beside their parameters. */
export const SITED: readonly string[] = [
  'bench.describe',
  'bench.apply',
  'bench.orbit',
  'sites.remove',
  'servos.list',
  'servos.move',
  'servos.pose',
  'servos.release',
  'views.list',
  'views.camera',
  'views.view',
  'views.remove',
  'views.visibility',
  'signals.pin',
  'signals.unpin',
  'signals.history',
];
/** A robot, as the tools that take one name it: by what the screen calls it, or by its key. */
const ROBOT: Record<string, unknown> = { type: 'string', description: 'the robot, by its label on the screen ("Lamp") or its key ("bus:…"), as `servos_list` gives both' };
/** A joint of a robot, as the tools that take one name it: by its name, or by its number. */
const JOINT: Record<string, unknown> = {
  type: ['string', 'integer'],
  minimum: 1,
  description: 'the robot\'s joint, by its name in the robot\'s description ("shoulder") or its number counted from 1 at the base, as `servos_list` gives both',
};
const FIELD: Record<string, unknown> = { type: 'string', description: 'position, place, goal, speed, current, voltage or temperature; position by default' };
/** A signal, as the tools that take one name it: its id, the name its lane shows, or a servo's reading. The console checks the rest, and says in words what is wrong. */
const SIGNAL: Record<string, unknown> = {
  anyOf: [
    { type: 'string', description: 'a signal\'s id, as `console_describe` gives it, or the name its lane shows it by ("Lamp shoulder")' },
    {
      type: 'object',
      description: 'a servo\'s reading: { "robot", "joint", "field"? } or { "bus", "motor", "field"? }',
      properties: {
        robot: ROBOT,
        joint: JOINT,
        bus: { type: 'string', description: 'the adapter serial (or the bus key or port) that `servos_list` shows' },
        motor: { type: 'integer', minimum: 0, description: 'the servo id on that bus' },
        field: FIELD,
      },
      additionalProperties: false,
    },
  ],
};
/** The signals a tool takes: several, or one, or one servo's reading by its robot, joint and field among the tool's own arguments. */
const SIGNALS: Record<string, unknown> = {
  signals: { type: 'array', items: SIGNAL, minItems: 1, description: 'the signals, each its id, the name its lane shows or a servo\'s reading' },
  signal: { ...SIGNAL, description: 'one signal, in place of "signals"' },
  robot: { ...ROBOT, description: `for one servo's reading, in place of "signal" and "signals": ${ROBOT.description as string}` },
  joint: { ...JOINT, description: `with "robot": ${JOINT.description as string}` },
  field: { ...FIELD, description: `with "robot" and "joint": ${FIELD.description as string}` },
};
/** Several sites by their id, where a tool acts on some of them and on every site where none is named. */
const SITES: Record<string, unknown> = { type: 'array', items: { type: 'string' }, description: 'the sites, by their id as `console_describe` tells of it; every site where none is named' };
/** A schema that takes a site and nothing else. */
const SITE_ONLY: Schema = { type: 'object', properties: { site: SITE }, additionalProperties: false };
/** A schema where the site has to be named: a call that takes a site out cannot mean the first by leaving it out. */
const SITE_NAMED: Schema = {
  type: 'object',
  properties: { site: { type: 'string', description: 'the id of the site to take out, as `console_describe` tells of it; it must be named' } },
  required: ['site'],
  additionalProperties: false,
};

/**
 * What each tool takes. The methods say it in words (`params`), and the
 * schema says which fields there are; the console checks the rest, and
 * answers in words where it is wrong.
 */
function schemaOf(method: string, methods: Methods): Schema {
  const said = methods[method];
  switch (method) {
    case 'layout.set':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: { tree: { type: 'object', description: said?.params ?? '' } },
        required: ['tree'],
        additionalProperties: false,
      };
    case 'layout.apply':
      return { type: 'object', description: said?.params ?? '', properties: { edits: { type: 'array', items: item('an edit, as the description says'), description: 'several edits, made in order' } } };
    case 'sites.add':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: { address: { type: 'string', description: 'a station address, as a person types it: robot.local, 10.0.0.5:8889, or ws://robot.local:8889' } },
        required: ['address'],
        additionalProperties: false,
      };
    case 'sites.remove':
      return { ...SITE_NAMED, description: said?.what ?? '' };
    case 'bench.apply':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: { site: SITE, operations: { type: 'array', items: item('an operation, as the description says'), description: 'several operations, made in order' } },
      };
    case 'bench.orbit':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          preset: { type: 'string', description: 'a preset orbit, as `library_list` names it: still, overview, close or overhead' },
          points: { type: 'array', items: { anyOf: [{ type: 'string', description: 'a named viewpoint' }, { type: 'object', description: 'a viewpoint by azimuth, elevation, distance, target (a robot by its label or its key, one of its links, or a place on the bench) and lens' }] }, description: 'the viewpoints the camera walks' },
          dwell: { type: 'number', description: 'seconds to rest on each' },
          travel: { type: 'number', description: 'seconds a move takes' },
          loop: { type: 'boolean', description: 'whether the last point leads back to the first' },
          repeat: { type: 'string', enum: ['forever', 'once'] },
        },
      };
    case 'component.define':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          name: { type: 'string', description: 'a word in lower case, with hyphens' },
          what: { type: 'string', description: 'a sentence of what it shows' },
          of: { type: 'string', enum: ['robot', 'nothing'], description: '"robot" places it once for each robot, by its key' },
          title: { type: 'string', description: 'what its title says; "$label" is the name of what its key names' },
          min: { type: 'object', properties: { w: { type: 'number' }, h: { type: 'number' } }, required: ['w', 'h'], additionalProperties: false, description: 'the least room it takes, in pixels' },
          parts: { type: 'object', description: 'a part ({ "readout" | "bars" | "table": { ... } }), or a row or a column of them, as the tree of station is written' },
        },
        required: ['name', 'what', 'parts'],
      };
    case 'component.remove':
      return { type: 'object', properties: { name: { type: 'string', description: 'the name of a kind made on the way' } }, required: ['name'], additionalProperties: false };
    case 'bench.describe':
      // Said of what the tool does; the parameters are the site alone.
      return { ...SITE_ONLY, description: said?.what ?? '' };
    case 'sites.seek':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: {
          atMs: { type: 'number', description: "a moment on the console's clock, in milliseconds since the epoch" },
          sites: SITES,
        },
        required: ['atMs'],
      };
    case 'sites.live':
      return { type: 'object', description: said?.what ?? '', properties: { sites: SITES } };
    case 'servos.list':
      return { ...SITE_ONLY, description: said?.what ?? '' };
    case 'servos.move':
      return {
        type: 'object',
        description: said?.params ?? '',
        // The servo is named one way or the other and goes one of four ways: which fields go together is said in words, and the console says what is missing.
        properties: {
          site: SITE,
          robot: { ...ROBOT, description: `${ROBOT.description as string}; with "joint", in place of "bus" and "motor"` },
          joint: JOINT,
          bus: { type: 'string', description: 'the adapter serial (or the bus key or port) that `servos_list` shows; with "motor", in place of "robot" and "joint"' },
          motor: { type: 'integer', minimum: 1, description: 'the servo id on that bus' },
          to: { type: 'integer', minimum: 0, maximum: 4095, description: 'an absolute position in the servo\'s ticks; exactly one of "to", "by", "toDeg" and "byDeg"' },
          by: { type: 'integer', minimum: -64, maximum: 64, description: 'a signed step in ticks, and not zero; one of the four' },
          toDeg: { type: 'number', description: 'an angle in degrees by the robot\'s description, inside the joint\'s range there: the angle the joint is drawn at; one of the four' },
          byDeg: { type: 'number', description: 'a signed step in degrees of the servo\'s own turn, positive toward the joint\'s upper limit by the description; at most 64 ticks, about 5.6 degrees; one of the four' },
          speed: { type: 'integer', minimum: 10, maximum: 150, description: 'steps a second; 80 by default' },
          acceleration: { type: 'integer', minimum: 1, maximum: 20, description: '1 to 20; 6 by default' },
          torque: { type: 'integer', minimum: 50, maximum: 400, description: 'the torque limit of the servo\'s 1000; 300 by default' },
        },
        additionalProperties: false,
      };
    case 'servos.pose':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          robot: { ...ROBOT, description: `${ROBOT.description as string}; in place of "bus"` },
          bus: { type: 'string', description: 'the adapter serial (or the bus key or port) that `servos_list` shows; in place of "robot"' },
          poses: {
            type: 'array',
            minItems: 1,
            maxItems: 12,
            description: 'the poses, in order; a joint a pose leaves out stays where the pose before sent it',
            items: {
              type: 'object',
              description:
                'a pose: joints, each by its name in the robot\'s description or by its motor\'s id on the bus, to absolute targets in ticks, as { "shoulder": 2400, "elbow": 1900 } or { "1": 2400, "3": 1900 }; at most 64 ticks from the pose before',
              additionalProperties: { type: 'integer', minimum: 0, maximum: 4095 },
            },
          },
          speed: { type: 'integer', minimum: 10, maximum: 150, description: 'steps a second for the joint that goes furthest in the chain\'s longest step; every pose is given about the time that step takes, so poses spaced closer go slower and ease a gesture in and out, and in each the others go slower so they arrive together; 80 by default' },
          acceleration: { type: 'integer', minimum: 1, maximum: 20, description: '1 to 20; 6 by default' },
          torque: { type: 'integer', minimum: 50, maximum: 400, description: 'the torque limit of the servo\'s 1000; 300 by default' },
        },
        required: ['poses'],
        additionalProperties: false,
      };
    case 'servos.release':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: {
          site: SITE,
          robot: { ...ROBOT, description: `${ROBOT.description as string}; in place of "bus"` },
          joint: { ...JOINT, description: `one joint, with "robot": ${JOINT.description as string}; every servo of the robot where none is named` },
          bus: { type: 'string', description: 'the adapter serial (or the bus key or port) that `servos_list` shows; in place of "robot"' },
          motor: { type: 'integer', minimum: 1, description: 'one motor, with "bus"; every motor on the bus where none is named' },
        },
        additionalProperties: false,
      };
    case 'views.list':
      return { ...SITE_ONLY, description: said?.what ?? '' };
    case 'views.camera':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          camera: { type: 'string', description: 'the name of the camera; "main" where none is named' },
          orbit: { anyOf: [{ type: 'string' }, { type: 'object' }], description: 'a preset name, { "preset": ... }, or the orbit itself with points, dwell and travel' },
          shot: {
            anyOf: [
              { type: 'string', description: 'a cinematic shot by its name' },
              {
                type: 'object',
                description: 'a cinematic shot with its subject, framing, arc, elevation, lens, dwell, travel and direction',
                properties: {
                  shot: { type: 'string' },
                  subject: { type: 'string', description: '"bench", or a robot on the bench by its label or its key' },
                  framing: { type: 'string', enum: ['wide', 'medium', 'close'] },
                  arc: { type: 'number', minimum: 10, maximum: 360 },
                  elevation: { type: 'number', minimum: 0, maximum: 89.5 },
                  lens: { type: 'number', minimum: 10, maximum: 120 },
                  dwell: { type: 'number', minimum: 0, maximum: 3600 },
                  travel: { type: 'number', minimum: 0, maximum: 120 },
                  direction: { type: 'string', enum: ['cw', 'ccw'] },
                },
                required: ['shot'],
                additionalProperties: false,
              },
            ],
            description: 'a cinematic shot, in place of an orbit; library_list names the shots',
          },
        },
        additionalProperties: false,
      };
    case 'views.view':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: {
          site: SITE,
          view: { type: 'string', description: 'the key of a bench component, or "default" for the unkeyed view' },
          camera: { type: 'string', description: 'the named camera the view looks through' },
          frustums: {
            anyOf: [
              { type: 'string', enum: ['all'] },
              { type: 'array', items: { type: 'string' } },
              { type: 'null' },
            ],
            description: 'whose frustums the view draws: "all", a list of view or camera names, or null',
          },
        },
        required: ['view'],
        additionalProperties: false,
      };
    case 'views.remove':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: {
          site: SITE,
          camera: { type: 'string', description: 'the name of the camera to take out' },
        },
        required: ['camera'],
        additionalProperties: false,
      };
    case 'signals.pin':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          ...SIGNALS,
          only: { type: 'boolean', description: 'true takes every other lane away and leaves these, in the order named' },
        },
        additionalProperties: false,
      };
    case 'signals.unpin':
      return { type: 'object', description: said?.params ?? '', properties: { site: SITE, ...SIGNALS }, additionalProperties: false };
    case 'signals.history':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          ...SIGNALS,
          fromMs: { type: 'number', description: "where to begin: a moment on the console's clock, in milliseconds since the epoch, as `sites_seek` takes it; the recording's start by default" },
          toMs: { type: 'number', description: "where to end, on the console's clock; the recording's end by default" },
          fromFrame: { type: 'integer', minimum: 0, description: 'where to begin, as a frame of the recording: a step\'s "fromFrame"; in place of "fromMs"' },
          toFrame: { type: 'integer', minimum: 0, description: 'where to end, as a frame of the recording: a step\'s "toFrame"; in place of "toMs"' },
          samples: { type: 'integer', minimum: 2, maximum: 60, description: 'how many evenly spaced moments to read; 30 by default' },
        },
        additionalProperties: false,
      };
    case 'console.changes':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: {
          since: { type: 'integer', minimum: 0, description: 'the number of a change: the changes made after it are answered; every change kept where none is named' },
        },
        additionalProperties: false,
      };
    case 'console.restore':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: {
          to: { type: 'integer', minimum: 0, description: 'the number of a change, as its receipt gives it: the arrangement is put back as it stood after that change; 0 for the console as it was found when it started' },
        },
        required: ['to'],
        additionalProperties: false,
      };
    case 'console.wait':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: {
          change: { type: 'integer', minimum: 0, description: 'the number of the change to wait for, as its receipt gives it; the latest where none is named' },
          timeout: { type: 'number', minimum: WAIT_SECONDS.least, maximum: WAIT_SECONDS.most, description: `how long to wait at most, in seconds; ${WAIT_SECONDS.default} by default` },
        },
        additionalProperties: false,
      };
    case 'views.visibility':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: {
          site: SITE,
          view: { type: 'string', description: 'the key of a bench view, or "default" for the unkeyed one' },
          samples: { type: 'integer', minimum: 1, maximum: 64, description: 'how many moments of the orbit to test; 16 by default' },
        },
        required: ['view'],
        additionalProperties: false,
      };
    default:
      return NOTHING;
  }
}

/** How long a picture waits for the latest change to be done, in seconds: what does not arrive by then is said beside the picture. */
const WAIT_FOR_PICTURE_S = 3;
/** Whether a picture waits for the screen to show the latest change at rest, as `console_wait` does. */
const SETTLE: Record<string, unknown> = {
  type: 'boolean',
  description: `true by default: wait, ${WAIT_FOR_PICTURE_S} seconds at most, until the latest change is done (as console_wait does), so the picture is not of a change half drawn. false takes it at once.`,
};

/** What is said under a picture of the screen as it was found: what was still on its way, and what the picture shows. */
interface PictureOf {
  /** A sentence of what was still on its way where the latest change was not done, or why it was not waited for; empty where it was. */
  unsettled: string;
  /** When the picture is and what state it shows, as the console said; absent where it did not answer. */
  stamp?: ConsoleStamp;
  /** When the frame the picture is of was drawn, where the console said. */
  frameAtMs?: number;
}

/**
 * Waits for the latest change to be done before a picture, where asked (the
 * one way to wait there is, `console.wait`); says, in a sentence to go
 * beside it, what was still on its way where it was not. A console that
 * cannot say is pictured as it is, and that is said. Asked or not, the
 * console is asked which change its screen shows: a picture taken at once
 * is of whatever was drawn, and says which change that is.
 */
async function settleForPicture(call: Call, wanted: boolean): Promise<PictureOf> {
  if (!wanted) {
    // The lightest call there is: it reads nothing of the console, and its answer says when it is and what is drawn.
    const asked = await call('agent.describe', null);
    return { unsettled: '', ...(asked.console ? { stamp: asked.console } : {}) };
  }
  const answer = await call('console.wait', { timeout: WAIT_FOR_PICTURE_S });
  const stamp = answer.console ? { stamp: answer.console } : {};
  if (!answer.ok) {
    return { unsettled: ` It was taken without waiting for the screen to settle: ${answer.error.message}.`, ...stamp };
  }
  const report = answer.result as { done?: boolean; still?: string[]; failing?: string[]; frameAtMs?: number } | null;
  const frame = typeof report?.frameAtMs === 'number' ? { frameAtMs: report.frameAtMs } : {};
  if (report?.done !== false) {
    return { unsettled: '', ...stamp, ...frame };
  }
  if (report.failing && report.failing.length > 0) {
    return { unsettled: ` The screen is not drawing what it was sent, so the picture may be missing parts of it or be blank: ${report.failing.join('; ')}.`, ...stamp, ...frame };
  }
  return { unsettled: ` The screen had not settled after ${WAIT_FOR_PICTURE_S} s; still on its way: ${(report.still ?? []).join('; ')}.`, ...stamp, ...frame };
}

/**
 * Which change a picture shows and when its frame was drawn, as a sentence
 * of its caption; and, plainly, that the picture is behind the latest change
 * where the screen has not drawn it. Nothing where the console did not say.
 */
export function pictureSaid(found: Pick<PictureOf, 'stamp' | 'frameAtMs'>): string {
  const stamp = found.stamp;
  if (!stamp) {
    return '';
  }
  const frame = found.frameAtMs === undefined ? `taken at ${clockOf(stamp.nowMs)}` : `frame drawn at ${clockOf(found.frameAtMs)}`;
  const behind = stamp.drawn < stamp.change ? `: the picture is behind the latest change, ${stamp.change}, which is not drawn yet` : '';
  return ` It shows change ${stamp.drawn}, ${frame}${behind}.`;
}

/**
 * What a picture of a station camera's panel is, in the sentences of its
 * caption: the camera's own frame and not the screen, its size and how that
 * stands to the frame's own, and when the frame is from: whether it is the
 * newest the camera's stream gave or the one recorded at the moment the
 * timeline is paused on, and the station's moment of it where the stream
 * gave one, as a time of day and in milliseconds.
 */
export function frameSaid(frame: PanelFrame, scale: number): string {
  const what = frame.stream === 'thermal' ? "the thermal camera's own frame as the panel draws it, in its palette, and not the screen" : "the camera's own frame as the panel shows it, and not the screen";
  const own = `${frame.frameWidth} × ${frame.frameHeight}`;
  const size = scale === 1 ? "the frame's own size" : `${scale < 1 ? 'smaller' : 'larger'} than the frame's own ${own}`;
  const which = frame.recorded ? 'It is the frame recorded at the moment the timeline is paused on' : "It is live: the newest frame the camera's stream gave";
  const when = frame.atMs === null ? "; the stream gave no moment for it" : `, from ${clockOf(frame.atMs)} by the station's clock (${Math.round(frame.atMs)} ms)`;
  return `${what}, ${frame.width} × ${frame.height} pixels: ${size}. ${which}${when}.`;
}

/** How big a picture may be asked for, as a multiple of the window's own pixels: a quarter of the window to twice it. */
const SCALE = { least: 0.25, most: 2 } as const;

/** How a call names the panel a picture is of: said once, for the tool's schema and for what was wrong with the asking. */
const PANEL_WORDS =
  'as a change\'s receipt and the line drawing of `layout_get` name it, by its kind and its key ("bench", "bench close", "camera camera:top"); or by the title it shows on the screen; or by its kind alone where its site has one of that kind ("timeline")';

/** A picture of the screen, or of one panel of it: the one tool that is no method of the renderer's. */
export const SCREENSHOT: Tool = {
  name: 'screenshot',
  description:
    "A picture of the console's window as it is now: what a person at the screen sees. Take one before arranging anything, to see how it is laid out, and after each change, to see what became of it. With `panel`, the picture is of that one panel, cropped from the window: any panel of the screen can be pictured, a bench view among them. A station camera's panel (a `camera` or a `thermal`) is pictured as the frame it is showing, at the frame's own size and not the panel's: what the camera recorded, a thermal camera's in its palette, with when the frame is from. A name that fits no panel is answered with what the site's panels are called. It changes nothing.",
  inputSchema: {
    type: 'object',
    properties: {
      site: { type: 'string', description: 'the id of the site the panel is in, as `console_describe` tells of it; the first site where none is named. It goes with `panel`.' },
      panel: { type: 'string', description: `The one panel to picture, in place of the whole window: ${PANEL_WORDS}.` },
      scale: { type: 'number', minimum: SCALE.least, maximum: SCALE.most, description: "The picture's size as a multiple of the window's own pixels, of the panel's, or of a camera's frame's. 1 is its own size, and the default; a larger one shows small text more plainly, and costs more to send." },
      format: { type: 'string', enum: ['png', 'jpeg'], description: 'png by default; jpeg is smaller to carry, and softer.' },
      settle: SETTLE,
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
};

/** What a screenshot was asked for; or what was wrong with the asking, in words. */
function screenshotAsked(args: unknown): { site?: string; panel?: string; scale: number; format: 'png' | 'jpeg'; settle: boolean } | string {
  const asked = (args ?? {}) as Record<string, unknown>;
  const named = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
  if (asked.panel !== undefined && !named(asked.panel)) {
    return `"panel" is the one panel to picture, ${PANEL_WORDS}`;
  }
  if (asked.site !== undefined && !named(asked.site)) {
    return '"site" is the id of the site the panel is in, as console_describe tells of it';
  }
  if (asked.site !== undefined && asked.panel === undefined) {
    return '"site" is the site of the panel a picture is of, and goes with "panel": without a panel the picture is of the whole window, every site in it';
  }
  const scale = asked.scale ?? 1;
  if (typeof scale !== 'number' || !Number.isFinite(scale) || scale < SCALE.least || scale > SCALE.most) {
    return `"scale" is a number from ${SCALE.least} to ${SCALE.most}: the picture's size as a multiple of the window's own, or of the panel's`;
  }
  const format = asked.format ?? 'png';
  if (format !== 'png' && format !== 'jpeg') {
    return '"format" is "png" or "jpeg"';
  }
  const settle = asked.settle ?? true;
  if (typeof settle !== 'boolean') {
    return '"settle" is true or false: whether to wait for the screen to show what changed first';
  }
  const unknown = Object.keys(asked).filter((field) => !['site', 'panel', 'scale', 'format', 'settle'].includes(field));
  if (unknown.length > 0) {
    return `"screenshot" takes site, panel, scale, format and settle; not ${unknown.map((field) => `"${field}"`).join(', ')}`;
  }
  return { ...(named(asked.site) ? { site: asked.site.trim() } : {}), ...(named(asked.panel) ? { panel: asked.panel.trim() } : {}), scale, format, settle };
}

/** A picture of one bench view: the view's rectangle as the screen shows it, with its labels and any frustums it draws. */
export const VIEW_SNAPSHOT: Tool = {
  name: 'view_snapshot',
  description:
    "A picture of one bench view as it is now, cropped from the console's window: the view's rectangle, its labels and any frustums it draws. `views_list` says which views a site has. It changes nothing.",
  inputSchema: {
    type: 'object',
    properties: {
      site: SITE,
      view: { type: 'string', description: 'the key of a bench view, or "default" for the unkeyed one' },
      scale: { type: 'number', minimum: SCALE.least, maximum: SCALE.most, description: "the picture's size as a multiple of the view's own pixels; 1 is its own size, and the default" },
      format: { type: 'string', enum: ['png', 'jpeg'], description: 'png by default; jpeg is smaller to carry, and softer.' },
      settle: SETTLE,
    },
    required: ['view'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
};

/** What a view snapshot was asked for; or what was wrong with the asking, in words. */
function viewSnapshotAsked(args: unknown): { site?: string; view: string; scale: number; format: 'png' | 'jpeg'; settle: boolean } | string {
  const asked = (args ?? {}) as Record<string, unknown>;
  if (typeof asked.view !== 'string' || asked.view.trim() === '') {
    return '"view" is the key of a bench view, or "default" for the unkeyed one';
  }
  if (asked.site !== undefined && asked.site !== null && typeof asked.site !== 'string') {
    return '"site" is the id of a site, as console_describe tells of it';
  }
  const scale = asked.scale ?? 1;
  if (typeof scale !== 'number' || !Number.isFinite(scale) || scale < SCALE.least || scale > SCALE.most) {
    return `"scale" is a number from ${SCALE.least} to ${SCALE.most}: the picture's size as a multiple of the view's own`;
  }
  const format = asked.format ?? 'png';
  if (format !== 'png' && format !== 'jpeg') {
    return '"format" is "png" or "jpeg"';
  }
  const settle = asked.settle ?? true;
  if (typeof settle !== 'boolean') {
    return '"settle" is true or false: whether to wait for the screen to show what changed first';
  }
  const unknown = Object.keys(asked).filter((field) => !['site', 'view', 'scale', 'format', 'settle'].includes(field));
  if (unknown.length > 0) {
    return `"view_snapshot" takes site, view, scale, format and settle; not ${unknown.map((field) => `"${field}"`).join(', ')}`;
  }
  return { ...(typeof asked.site === 'string' && asked.site.trim() !== '' ? { site: asked.site.trim() } : {}), view: asked.view.trim(), scale, format, settle };
}

/** The tools: the methods, and the picture of the screen. The one method that tells of the methods is left out, as MCP has its own way of. */
export function toolsOf(methods: Methods): Tool[] {
  return [
    ...Object.keys(methods)
      .filter((method) => method !== 'agent.describe')
      .map((method) => {
        const { what } = methods[method]!;
        const readOnly = ['describe', 'get', 'list', 'visibility', 'wait', 'changes', 'history'].some((word) => method.endsWith(word));
        return {
          name: method.replace('.', '_'),
          description: what,
          inputSchema: schemaOf(method, methods),
          annotations: { readOnlyHint: readOnly },
        };
      }),
    SCREENSHOT,
    VIEW_SNAPSHOT,
  ];
}

/**
 * The method a tool names, the parameters to call it with, and the site it is
 * for. A tool's arguments are the method's, but for `layout_set`, which wraps
 * the tree; and a tool about one site's bench takes its site out of its
 * arguments, to travel beside the rest.
 */
export function callOf(name: string, args: unknown): { method: string; params: unknown; site?: string } | null {
  const method = name.replace('_', '.');
  if (method === 'layout.set') {
    const tree = (args as { tree?: unknown } | null)?.tree;
    return tree === undefined ? null : { method, params: tree };
  }
  if (!SITED.includes(method)) {
    return { method, params: args ?? null };
  }
  const { site, ...rest } = (args ?? {}) as Record<string, unknown>;
  const params = Object.keys(rest).length === 0 ? null : rest;
  if (site === undefined || site === null) {
    return { method, params };
  }
  return { method, params, site: typeof site === 'string' ? site : JSON.stringify(site) };
}

/** The screen, as a resource: the same picture the tool takes, at the window's own size. */
export const SCREEN = 'cockpit://screen';

/** The console's state as things to read: what an agent reads first, before it changes anything. */
export function resourcesOf(): Resource[] {
  return [
    { uri: SCREEN, name: 'Screen', description: 'The console\'s window as it is now, as a picture.', mimeType: 'image/png' },
    { uri: 'cockpit://layout', name: 'Layout', description: 'The tree of station as a line drawing with the size each component was given.', mimeType: 'text/plain' },
    { uri: 'cockpit://library', name: 'Library', description: 'The kinds of component that may be placed and the parts a new kind is made of, with the bench camera\'s named viewpoints, its preset orbits and their fields, and the cinematic shots a view camera may be given.', mimeType: 'application/json' },
    { uri: 'cockpit://bench', name: 'Bench', description: 'The bench in words: every robot and what it is taken to be, where each fact came from, where each robot and camera is, and what each is made of.', mimeType: 'text/plain' },
    { uri: 'cockpit://console', name: 'Console', description: 'The console as the agent sees it: its sites, each a station with its queues, robots, cameras, signals and servo buses, and the layout, as JSON.', mimeType: 'application/json' },
  ];
}

/**
 * What a client is told when it connects, in a few sentences: where to
 * start, and what is whose to decide.
 */
export const INSTRUCTIONS = [
  'This is a NormaCore console: the screen of one or more robotics benches, each a station of its own called a site, which an agent arranges while a person watches.',
  'Take a `screenshot` (or read `cockpit://screen`) to see the screen as it is, and another after each change you make: a description says where things are, a picture says how that looks.',
  'Read the `cockpit://layout` resource and call `console_describe` to see what is on the screen and what each site has; read `cockpit://library` or call `library_list` to see what may be placed, the camera\'s preset orbits and the cinematic shots. Where there are several sites, a component says its site, and a call about one site\'s bench names it as `site`.',
  'A site\'s bench may have several views: each is a bench component with its own key, rectangle and named camera. `views_list` says the views and cameras; `views_camera` makes a camera or gives it an orbit or a cinematic shot, `views_view` points a view at a camera or has it draw other views\' frustums, and `view_snapshot` returns a picture of one view. `views_visibility` reports what fraction of each robot a view\'s orbit keeps in frame.',
  'Each site has its own timeline, read against its own station\'s clock. `sites_seek` puts several at one moment on the console\'s clock, as dragging the `recordings` band does, and `sites_live` has them follow their stations again.',
  'To find when something happened, read it back rather than off a picture: `signals_history` returns what a signal (a servo\'s position, current or temperature among them) was over a stretch of a site\'s recording, with its largest changes and the moments and frames each fell between, on the console\'s clock; read a change\'s frames again until it is between two neighbouring frames, then `sites_seek` to it. `signals_pin` shows a signal as a lane of the site\'s `signals` component, so the person sees the trace too.',
  'If the console has no site yet, ask the person for a station address and call `sites_add` with it; `sites_remove` takes a site out, naming it. The console connects by itself, and attaching a station sends it nothing.',
  'Change the screen with `layout_apply`, one edit at a time; `console_restore` with the number before a change takes it back, whatever it changed. A tool that changes something answers with the change\'s receipt and nothing of the state after: its number, each thing it altered, and when the screen shows it at rest. What the console is now is read: the line drawing with `layout_get`, a bench with `bench_describe`, the cameras with `views_list`.',
  'Every change to what the console shows has a number, whoever made it: you, a person at the screen, or the station. A receipt gives the number of yours and `doneAtMs`, the moment the screen shows it at rest; `console_wait` with that number answers when it is done, or what is still on its way and until when. `console_changes` with the last number you read lists what was changed since, a person\'s changes among them. `console_restore` with a number puts the screen\'s arrangement back as it stood after that change (0: as the console was found) and says in its receipt whose changes it put back, a person\'s among them; it is itself a change, so restoring to the number before it undoes it. Every answer carries `console`: the console\'s clock (`nowMs`), the number of the latest change (`change`) and the number of the change the screen has drawn (`drawn`); a picture\'s caption says which change it shows.',
  'The console assumes nothing about a bench beyond what it reads off the servo buses: which arms there are, what each is called, and where each robot and camera is (on the bench, a wall or a ceiling, or on another robot, turned any way) are yours to say, through `bench_apply` with a `place`, and so is what each is made of, with `materials` (an arm printed in orange, black servos); every fact says where it came from, and `bench_describe` says in words where each thing ended up and what it is made of.',
  'A component the built-in kinds do not have can be made with `component_define`, from parts that show signals, and placed like any other.',
  'Name things as the screen does: a robot by its label ("Lamp"), a joint by its name in the robot\'s description ("shoulder"), a station camera by its label, a servo\'s reading by its robot, joint and field. The keys and numbers a read gives go on working (a robot\'s "bus:…", a joint\'s number counted from 1 at the base, a camera\'s "camera:…"), and a label two things of a site share is refused with their keys. Answers give ticks and degrees together: a step\'s degrees are the servo\'s own, and an angle is "by the description", the angle the joint is drawn at and never a measurement.',
  'Agent motion is off on every site until a person turns it on in the console\'s Motion panel. Where it is allowed, `servos_list` shows each servo bus and motor, and `servos_move` moves one motor a little, slowly, inside its calibrated range, and `servos_pose` moves several of one bus together through a short chain of small poses; both leave the joints holding, and `servos_release` lets go. Read the guide\'s "Moving servos" section before the first move.',
].join('\n\n');

function error(id: Json, code: number, message: string, data?: unknown): RpcError {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

/** A tool that did what it was asked, but could not: said in words, as the tool's error, so that an agent reads why and goes on. */
function toolError(id: Json, message: string): RpcResult {
  return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: message }], isError: true } };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The sites a `console.describe` answer names, in their order; none where it names none. */
function sitesOf(described: unknown): { id: string; label: string }[] {
  const sites = (described as { sites?: unknown } | null)?.sites;
  if (!Array.isArray(sites)) {
    return [];
  }
  return sites.flatMap((site) => (isObject(site) && typeof site.id === 'string' ? [{ id: site.id, label: typeof site.label === 'string' ? site.label : site.id }] : []));
}

/**
 * Reads one JSON-RPC message off the wire: a request (it has an id), a
 * notification (it has none), or no message at all, which is said. The id of
 * what was wrong is kept where there is one, so that the answer finds its way back.
 */
export function readMessage(value: unknown): { request: RpcRequest | null; notification: RpcNotification | null; wrong: string | null; id: Json } {
  if (!isObject(value)) {
    return { request: null, notification: null, wrong: 'a message is an object', id: null };
  }
  const id = (Object.hasOwn(value, 'id') ? value.id : null) as Json;
  if (value.jsonrpc !== '2.0') {
    return { request: null, notification: null, wrong: '"jsonrpc" is "2.0"', id };
  }
  if (typeof value.method !== 'string') {
    return { request: null, notification: null, wrong: '"method" is text', id };
  }
  if (Object.hasOwn(value, 'id')) {
    if (id !== null && typeof id !== 'string' && typeof id !== 'number') {
      return { request: null, notification: null, wrong: '"id" is text, a number or null', id: null };
    }
    return { request: { jsonrpc: '2.0', id, method: value.method, ...(value.params === undefined ? {} : { params: value.params }) }, notification: null, wrong: null, id };
  }
  return { request: null, notification: { jsonrpc: '2.0', method: value.method, ...(value.params === undefined ? {} : { params: value.params }) }, wrong: null, id: null };
}

/**
 * The text an agent reads a result as: a drawing or a description first,
 * where there is one, and the rest as JSON. `console`, where the console
 * said it, is in the JSON: when the answer is and what state it shows. Where
 * the screen is behind the latest change that is said in words too: an
 * answer with words of its own says it there already, as the console put it.
 */
export function textOf(result: unknown, stamp?: ConsoleStamp): string {
  const behind = stamp ? behindSaid(stamp) : null;
  if (!isObject(result)) {
    // A list has no place for it: it follows, on a line of its own.
    return [...(behind === null ? [] : [behind]), JSON.stringify(result, null, 2), ...(stamp ? [JSON.stringify({ console: stamp })] : [])].join('\n\n');
  }
  const { sketch, words, ...rest } = result as { sketch?: unknown; words?: unknown } & Record<string, unknown>;
  const json = (value: Record<string, unknown>): string => JSON.stringify(stamp ? { ...value, console: stamp } : value, null, 2);
  if (Array.isArray(sketch)) {
    return [sketch.join('\n'), ...(behind === null ? [] : [behind]), json(rest)].join('\n\n');
  }
  if (typeof words === 'string') {
    return `${words}\n\n${json(rest)}`;
  }
  return [...(behind === null ? [] : [behind]), json(result)].join('\n\n');
}

/** A method's answer as a tool's result: what was wrong is the tool's error, in words, as it is on the link; and when the answer is and what state it shows, as the console said. */
export function toolResult(answer: AgentAnswer): { content: { type: 'text'; text: string }[]; isError?: boolean } {
  if (answer.ok) {
    return { content: [{ type: 'text', text: textOf(answer.result, answer.console) }] };
  }
  const { message, problems } = answer.error;
  const stamp = answer.console ? [JSON.stringify({ console: answer.console })] : [];
  return { content: [{ type: 'text', text: [message, ...(problems ?? []).map((problem) => `- ${problem}`), ...stamp].join('\n') }], isError: true };
}

async function handle(request: RpcRequest, call: Call, server: ServerInfo, methods: Methods): Promise<RpcResponse> {
  const { id, method, params } = request;
  const fail = (code: number, message: string, data?: unknown): RpcError => error(id, code, message, data);
  switch (method) {
    case 'initialize': {
      const asked = (params as { protocolVersion?: unknown } | null)?.protocolVersion;
      const protocolVersion = typeof asked === 'string' && (PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : FALLBACK_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          // The tools and the resources are the methods there are: nothing changes them while the console runs.
          capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
          serverInfo: { name: server.name, version: server.version },
          instructions: INSTRUCTIONS,
        },
      };
    }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: toolsOf(methods) } };
    case 'tools/call': {
      const args = (params as { name?: unknown; arguments?: unknown } | null) ?? {};
      if (typeof args.name !== 'string') {
        return fail(ERROR.params, '"name" is the name of a tool');
      }
      if (args.name === SCREENSHOT.name) {
        const asked = screenshotAsked(args.arguments);
        if (typeof asked === 'string') {
          return fail(ERROR.params, asked);
        }
        if (!server.capture) {
          return toolError(id, 'the console cannot take a picture: it has no window');
        }
        try {
          // Waited for first: a panel's rectangle may be what a change is moving.
          const settled = await settleForPicture(call, asked.settle);
          // The size is said with how it stands to the window's own, or the panel's, so that an agent knows what it is looking at.
          const size = asked.scale === 1 ? 'its own size' : asked.scale < 1 ? 'smaller than its own size' : 'larger than its own size';
          if (asked.panel === undefined) {
            const shot = await server.capture({ scale: asked.scale, format: asked.format });
            return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `The console's window as it is now, ${shot.width} × ${shot.height} pixels: ${size}.${pictureSaid(settled)}${settled.unsettled}` }, { type: 'image', data: shot.data, mimeType: shot.mimeType }] } };
          }
          // Which panel was named, and where the screen has it, is the page's to say, from the scene it last built; the picture is cropped to that.
          // A station camera's panel comes with the frame it shows, in the size and the format asked for: that is its picture.
          const answer = await call(PANEL_ASK, { panel: asked.panel, scale: asked.scale, format: asked.format }, asked.site);
          if (!answer.ok) {
            return toolError(id, answer.error.message);
          }
          const panel = answer.result as PanelOnScreen;
          const called = panel.title === undefined || panel.title === panel.panel ? panel.panel : `${panel.panel} (${panel.title})`;
          if (panel.frame) {
            // The frame is not a picture of the screen, so nothing says when the screen's frame was drawn: only which change the screen showed as it was taken.
            const shown = pictureSaid(answer.console ? { stamp: answer.console } : {});
            return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `The panel ${called} of ${panel.site}: ${frameSaid(panel.frame, asked.scale)}${shown}${settled.unsettled}` }, { type: 'image', data: panel.frame.data, mimeType: panel.frame.mimeType }] } };
          }
          // The later answer says what the screen shows nearest the picture.
          const found = { ...settled, ...(answer.console ? { stamp: answer.console } : {}) };
          const shot = await server.capture({ scale: asked.scale, format: asked.format, rect: panel.rect });
          return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `The panel ${called} of ${panel.site} as it is now, cropped from the console's window, ${shot.width} × ${shot.height} pixels: ${size}.${pictureSaid(found)}${found.unsettled}` }, { type: 'image', data: shot.data, mimeType: shot.mimeType }] } };
        } catch (caught) {
          return toolError(id, caught instanceof Error ? caught.message : String(caught));
        }
      }
      if (args.name === VIEW_SNAPSHOT.name) {
        const asked = viewSnapshotAsked(args.arguments);
        if (typeof asked === 'string') {
          return fail(ERROR.params, asked);
        }
        if (!server.capture) {
          return toolError(id, 'the console cannot take a picture: it has no window');
        }
        // Waited for first: the view's rectangle may be what a change is moving.
        const settled = await settleForPicture(call, asked.settle);
        // The view's rectangle is the renderer's, from the scene it last built; the picture is cropped to it.
        const listed = await call('views.list', null, asked.site);
        if (!listed.ok) {
          return toolError(id, listed.error.message);
        }
        // The later answer says what the screen shows nearest the picture.
        const found = { ...settled, ...(listed.console ? { stamp: listed.console } : {}) };
        type SiteViews = { site: string; views: { view: string; rect: { x: number; y: number; w: number; h: number } | null }[] };
        const sites = ((listed.result as { sites?: SiteViews[] } | null)?.sites ?? []);
        const site = asked.site === undefined ? sites.find((one) => one.views.some((view) => view.view === asked.view)) : sites.find((one) => one.site === asked.site);
        const view = site?.views.find((one) => one.view === asked.view);
        if (!site || !view) {
          return toolError(id, `there is no view ${JSON.stringify(asked.view)}${asked.site === undefined ? '' : ` on site ${JSON.stringify(asked.site)}`}; views_list says ${sites.map((one) => `${one.site}: ${one.views.map((entry) => entry.view).join(', ') || 'none'}`).join('; ') || 'there are no sites'}`);
        }
        if (!view.rect) {
          return toolError(id, `the view ${JSON.stringify(view.view)} of ${site.site} has no rectangle on the screen yet; wait for the console to draw it`);
        }
        try {
          const shot = await server.capture({ scale: asked.scale, format: asked.format, rect: view.rect });
          const size = asked.scale === 1 ? 'its own size' : asked.scale < 1 ? 'smaller than its own size' : 'larger than its own size';
          return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `The view ${view.view} of ${site.site} as it is now, ${shot.width} × ${shot.height} pixels: ${size}.${pictureSaid(found)}${found.unsettled}` }, { type: 'image', data: shot.data, mimeType: shot.mimeType }] } };
        } catch (caught) {
          return toolError(id, caught instanceof Error ? caught.message : String(caught));
        }
      }
      const made = callOf(args.name, args.arguments);
      if (!made || !(made.method in methods)) {
        return fail(ERROR.params, `there is no tool ${JSON.stringify(args.name)}`, { available: toolsOf(methods).map((tool) => tool.name) });
      }
      // A tool that exists but cannot do what was asked is the tool's error, not the protocol's: an agent reads it and goes on.
      return { jsonrpc: '2.0', id, result: toolResult(await call(made.method, made.params, made.site)) };
    }
    case 'resources/list':
      return { jsonrpc: '2.0', id, result: { resources: resourcesOf().map(({ uri, name, description, mimeType }) => ({ uri, name, ...(description === undefined ? {} : { description }), mimeType })) } };
    case 'resources/read': {
      const uri = (params as { uri?: unknown } | null)?.uri;
      const resource = typeof uri === 'string' ? resourcesOf().find((candidate) => candidate.uri === uri) : undefined;
      if (!resource) {
        return fail(ERROR.params, `there is no resource ${JSON.stringify(uri)}`, { available: resourcesOf().map((one) => one.uri) });
      }
      if (uri === SCREEN) {
        if (!server.capture) {
          return fail(ERROR.internal, 'the console cannot take a picture: it has no window');
        }
        try {
          const shot = await server.capture({ scale: 1, format: 'png' });
          return { jsonrpc: '2.0', id, result: { contents: [{ uri, mimeType: shot.mimeType, blob: shot.data }] } };
        } catch (caught) {
          return fail(ERROR.internal, caught instanceof Error ? caught.message : String(caught));
        }
      }
      const answered = (name: string, site?: string): Promise<AgentAnswer> => call(name, null, site);
      // The bench in words: the first site's, as the method tells it; and where the console has several, each of the others' after it.
      const benches = async (): Promise<AgentAnswer> => {
        const first = await call('bench.describe', null);
        if (!first.ok) {
          return first;
        }
        const consoleSaid = await call('console.describe', null);
        const named = consoleSaid.ok ? sitesOf(consoleSaid.result) : [];
        if (named.length <= 1) {
          return first;
        }
        const rest = await Promise.all(named.slice(1).map(async (site) => ({ id: site.id, label: site.label, answer: await call('bench.describe', null, site.id) })));
        const failed = rest.find((one) => !one.answer.ok);
        if (failed && !failed.answer.ok) {
          return failed.answer;
        }
        const [head] = named;
        return {
          ok: true,
          result: { sites: [{ id: head!.id, label: head!.label, bench: first.result }, ...rest.map((one) => ({ id: one.id, label: one.label, bench: one.answer.ok ? one.answer.result : null }))] },
        };
      };
      const read = uri === 'cockpit://layout' ? () => answered('layout.get') : uri === 'cockpit://library' ? () => answered('library.list') : uri === 'cockpit://bench' ? benches : () => answered('console.describe');
      const answer = await read();
      if (!answer.ok) {
        return fail(ERROR.internal, answer.error.message);
      }
      return { jsonrpc: '2.0', id, result: { contents: [{ uri, mimeType: resource.mimeType, text: textOf(answer.result, answer.console) }] } };
    }
    default:
      return fail(ERROR.method, `there is no method ${JSON.stringify(method)}`);
  }
}

/**
 * Answers one message. A request gets its response, a notification gets
 * null (nothing is written back for it), and what is not a message gets the
 * error that says so.
 */
export async function answerTo(value: unknown, call: Call, server: ServerInfo, methods: Methods): Promise<RpcResponse | null> {
  const read = readMessage(value);
  if (read.wrong) {
    return error(read.id, ERROR.invalid, read.wrong);
  }
  if (read.notification) {
    return null;
  }
  return handle(read.request!, call, server, methods);
}

/**
 * Answers what one POST carried: one message or an array of them. Returns
 * the responses, in the order of their requests, and null where there is
 * nothing to write back (nothing but notifications came).
 */
export async function answerAll(value: unknown, call: Call, server: ServerInfo, methods: Methods): Promise<RpcResponse[] | null> {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return [error(null, ERROR.invalid, 'an array of messages has at least one in it')];
    }
    const answers = await Promise.all(value.map((one) => answerTo(one, call, server, methods)));
    const responses = answers.filter((answer): answer is RpcResponse => answer !== null);
    return responses.length === 0 ? null : responses;
  }
  const one = await answerTo(value, call, server, methods);
  return one === null ? null : [one];
}

/** What went wrong with a body that is not JSON: the one response there is to it. */
export function parseError(detail: string): RpcError {
  return error(null, ERROR.parse, `the body is not JSON: ${detail}`);
}
