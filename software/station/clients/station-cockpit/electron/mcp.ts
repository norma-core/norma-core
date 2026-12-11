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
 * A tool is a method with its dot as an underscore (`layout.place` is
 * `layout_place`), and is one verb: its arguments are names and numbers,
 * each said in the schema, and none of them an operation by name or a list
 * of operations. What the console had a shape for before keeps it: a point,
 * a kind's options, a camera's orbit, a signal. A material has none: its
 * fields are arguments of the tool that paints a part. What a tool may
 * take is said in the method's own words too, in the schema's description,
 * and checked where it lands: the console answers what was wrong in words,
 * as it does on the link.
 */
import { FRUSTUMS_ASKED, MOST_AHEAD_MS, MOST_HELD, PANEL_ASK, WAIT_SECONDS, celsiusSaid, goneSaid, isTimed, type PanelFrame, type PanelOnScreen } from '../shared/agent-methods';
import { COLOUR_WORDS, MATERIAL_FIELDS, ROBOT_PARTS } from '../shared/materials';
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
 * recording. So does the moment its change is to be made at (`atMs`, on the
 * console's clock), as the caller wrote it: where none is said, it is made
 * now.
 */
export type Call = (method: string, params: unknown, site?: string, atMs?: unknown) => Promise<AgentAnswer>;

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
/** The site a call about one is for: an argument of the tools whose method is about one site. */
const SITE: Record<string, unknown> = { type: 'string', description: 'the id of the site, as `console_describe` tells of it; the first site where none is named' };
/**
 * When a change is to be made: an argument of every tool that changes what
 * the console shows (`TIMED`), and of no other. It is no parameter of the
 * method: it travels beside them, as the site does.
 */
const AT: Record<string, unknown> = {
  type: 'number',
  description: `when this change is to be made: a moment on the console's clock, in milliseconds since the epoch, as \`console.nowMs\` in every answer gives it; ${MOST_AHEAD_MS / 60_000} minutes ahead at most. The call answers at once with what is waiting, and the change is made at that moment as a call made then would be. Made now where it is left out, or already past`,
};
/** The methods about one site, whose tools take that site beside their parameters. */
export const SITED: readonly string[] = [
  'console.describe',
  'layout.get',
  'layout.place',
  'layout.move',
  'layout.swap',
  'layout.remove',
  'layout.resize',
  'layout.options',
  'layout.replace',
  'bench.describe',
  'bench.place',
  'bench.set',
  'bench.paint',
  'bench.remove',
  'bench.link',
  'bench.unlink',
  'bench.reset',
  'sites.remove',
  'servos.list',
  'servos.move',
  'servos.pose',
  'servos.plan',
  'servos.release',
  'lamps.list',
  'lamps.light',
  'cameras.list',
  'cameras.format',
  'dogzilla.list',
  'dogzilla.action',
  'dogzilla.stop',
  'views.list',
  'views.camera',
  'views.view',
  'views.remove',
  'views.visibility',
  'signals.pin',
  'signals.unpin',
  'signals.history',
];
/** A place in the bench's frame as three plain numbers, `<word>X`, `<word>Y` and `<word>Z` (or `x`, `y` and `z` for no word): all three, or none. */
function placeOf(word: string, what: string): Record<string, Record<string, unknown>> {
  const names = word === '' ? ['x', 'y', 'z'] : [`${word}X`, `${word}Y`, `${word}Z`];
  const axes = ['x (to the operator\'s right)', 'y (up)', 'z (towards the operator)'];
  return Object.fromEntries(names.map((name, i) => [name, { type: 'number', description: `${what}: its ${axes[i]} in metres in the bench's frame; all three of "${names.join('", "')}", or none` }]));
}
/** A robot, as the tools that take one name it: by what the screen calls it, or by its key. */
const ROBOT: Record<string, unknown> = { type: 'string', description: 'the robot, by its label on the screen ("Lamp", "DOGZILLA Lite") or its key ("bus:…", "dogzilla:…")' };
/** A joint of a robot, as the tools that take one name it: by its name, or by its number. */
const JOINT: Record<string, unknown> = {
  type: ['string', 'integer'],
  minimum: 1,
  description: 'the robot\'s joint, by its name in the robot\'s description ("shoulder") or its number counted from 1 at the base, as `servos_list` gives both',
};
/** A station camera, as the tools that read or set its capture format name it. */
const CAPTURE_CAMERA: Record<string, unknown> = { type: 'string', description: 'the station camera, by its label on the screen, its key ("camera:…") or its unique id, as `cameras_list` gives all three' };
/** A Wi-Fi lamp of a site's station, as the tools that take one name it: by its address. */
const LAMP: Record<string, unknown> = { type: 'string', description: 'the Wi-Fi lamp, by its address, as `lamps_list` gives it' };
/** A DOGZILLA of a site's station, as the tools that take one name it: by its label or key. */
const DOGZILLA: Record<string, unknown> = { type: 'string', description: 'the DOGZILLA, by its label on the screen ("DOGZILLA Lite") or its key ("dogzilla:…"), as `dogzilla_list` gives both' };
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
/** How much a read answers: an argument of every read that can be narrowed. */
const DETAIL: Record<string, unknown> = {
  type: 'string',
  enum: ['problems', 'summary', 'full'],
  description: 'how much to answer: "summary" where none is said (a few lines that end with what is wrong in what was read), "problems" (only what is wrong there, or that nothing is), or "full" (everything)',
};
/** The site of a read that is of every site where none is named. */
const SITE_OR_EVERY: Record<string, unknown> = { type: 'string', description: 'the id of one site, as `console_describe` tells of it; every site where none is named' };
/** A robot a read is narrowed to. */
const ROBOT_READ: Record<string, unknown> = { ...ROBOT, description: `to read of one robot: ${ROBOT.description as string}; of the site named, or the first` };
/** A station camera a read is narrowed to, in place of a robot. */
const CAMERA_READ: Record<string, unknown> = {
  type: 'string',
  description: 'to read of one station camera, in place of a robot: by its label, which its panel shows as its title ("Thermal 1"), or its key ("camera:…"); of the site named, or the first',
};
/** A link a read of one robot is narrowed to. */
const LINK_READ: Record<string, unknown> = { type: 'string', description: 'with "robot", to read of one link: where its frame is and where its axes point, by its name as the robot\'s summary lists them' };
/** A schema that takes a site and nothing else. */
const SITE_ONLY: Schema = { type: 'object', properties: { site: SITE }, additionalProperties: false };
/** A schema where the site has to be named: a call that takes a site out cannot mean the first by leaving it out. */
const SITE_NAMED: Schema = {
  type: 'object',
  properties: { site: { type: 'string', description: 'the id of the site to take out, as `console_describe` tells of it; it must be named' } },
  required: ['site'],
  additionalProperties: false,
};

/** A panel on the screen, as the verbs of the tree name one; `what` says which panel of the verb's it is. */
const panelSaid = (what: string): Record<string, unknown> => ({ type: 'string', description: `${what}: ${PANEL_WORDS}` });
/** The site of a second panel a verb names, where it is another than the call's. */
const otherSite = (of: string): Record<string, unknown> => ({ type: 'string', description: `the id of the site the panel "${of}" names is in; the call's site where none is said` });
/** The site of a verb of the tree: where its panel is looked for. */
const PANEL_SITE: Record<string, unknown> = { type: 'string', description: 'the id of the site the panel is in, as `console_describe` tells of it; the first site where none is named' };
const SIDE: Record<string, unknown> = { type: 'string', enum: ['left', 'right', 'above', 'below'], description: 'the side the component goes on: of the panel "beside" names, or of the whole screen' };
const weight = (what: string): Record<string, unknown> => ({ type: 'number', minimum: 0.01, maximum: 1000, description: what });
/** What a kind takes by way of options: a flat map, a name to a value, which `library_list` in full says for each kind. */
const options = (what: string): Record<string, unknown> => ({ type: 'object', description: `${what}: { name: value, ... }, as \`library_list\` in full says the kind takes them` });
/** A thing of a site's bench, as the verbs of the bench name one. */
const THING: Record<string, unknown> = { type: 'string', description: 'the robot or the station camera, by its label on the screen ("Lamp", "DOGZILLA Lite", "Camera 1") or its key ("bus:…", "dogzilla:…", "camera:…"), as `bench_describe` lists them' };
/** A point or a direction in the frame of what a thing is on. */
const xyz = (what: string): Record<string, unknown> => ({
  type: 'object',
  description: what,
  properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } },
  required: ['x', 'y', 'z'],
  additionalProperties: false,
});
/** A material's fields, each an argument of its own by its name: a colour is a word, the rest a fraction. */
const MATERIAL: Record<string, Record<string, unknown>> = Object.fromEntries(
  MATERIAL_FIELDS.map((field) => [field.name, field.kind === 'colour' ? { type: 'string', description: `${field.what}, as a colour: ${COLOUR_WORDS}` } : { type: 'number', minimum: 0, maximum: 1, description: field.what }]),
);
/** The robots the console knows a description of, and the two it takes a bus for where it knows none: what `bench_set` takes as "model". */
export const MODEL_NAMES = ['so101', 'elrobot', 'lamp', 'unknown', 'none'] as const;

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
    case 'layout.place':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: { type: 'string', description: 'the id of the site the new component is in, as `console_describe` tells of it; the first site where none is named' },
          kind: { type: 'string', description: 'the kind of component, as `library_list` names them' },
          key: { type: 'string', description: 'which one, where the kind has several: a robot\'s or a station camera\'s key or its label on the screen, or a name of your own for a bench view' },
          options: options('what the component is given by way of options'),
          beside: panelSaid('the panel the component goes beside; the whole screen where none is named'),
          besideSite: otherSite('beside'),
          side: SIDE,
          weight: weight('its share of the row or column it lands in; 1 where none is said'),
        },
        required: ['kind', 'side'],
        additionalProperties: false,
      };
    case 'layout.move':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: PANEL_SITE,
          panel: panelSaid('the panel that moves'),
          beside: panelSaid('the panel it goes beside; the whole screen where none is named'),
          besideSite: otherSite('beside'),
          side: SIDE,
          weight: weight('its share where it lands; the one it had where none is said'),
        },
        required: ['panel', 'side'],
        additionalProperties: false,
      };
    case 'layout.swap':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: { site: PANEL_SITE, panel: panelSaid('one panel'), with: panelSaid('the panel it changes places with'), withSite: otherSite('with') },
        required: ['panel', 'with'],
        additionalProperties: false,
      };
    case 'layout.remove':
      return { type: 'object', description: said?.params ?? '', properties: { site: PANEL_SITE, panel: panelSaid('the panel that goes') }, required: ['panel'], additionalProperties: false };
    case 'layout.resize':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: PANEL_SITE,
          panel: panelSaid('the panel'),
          weight: weight('its share of its row or column beside its siblings\''),
          min: { type: 'number', minimum: 0, maximum: 100_000, description: 'the least it is given along its row or column, in pixels' },
        },
        required: ['panel'],
        additionalProperties: false,
      };
    case 'layout.options':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: PANEL_SITE,
          panel: panelSaid('the panel'),
          options: options('what the panel is given by way of options'),
          merge: { type: 'boolean', description: 'true adds these to the options the panel has; without it they are all it has' },
        },
        required: ['panel', 'options'],
        additionalProperties: false,
      };
    case 'layout.replace':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: PANEL_SITE,
          panel: panelSaid('the panel that goes'),
          withKind: { type: 'string', description: 'the kind of component that comes in its place, as `library_list` names them' },
          withKey: { type: 'string', description: 'which one, where the kind has several: a robot\'s or a station camera\'s key or its label on the screen, or a name of your own for a bench view' },
          withOptions: options('what the new component is given by way of options'),
          withSite: { type: 'string', description: 'the id of the site the new component is in; the call\'s site where none is said' },
        },
        required: ['panel', 'withKind'],
        additionalProperties: false,
      };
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
    case 'bench.place':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          thing: THING,
          on: { type: 'string', description: 'what the thing is on: "bench", which is the default, or a robot by its label or its key' },
          link: { type: 'string', description: 'with "on" a robot: the link of that robot the thing is on and moves with, by its name as `bench_describe` in full lists them' },
          at: xyz('where the thing\'s origin is, in metres, in the frame of what it is on (y its up, z its front)'),
          up: xyz('where its top points: a direction of any length, in that frame'),
          front: xyz('where it faces, and a camera looks: a direction of any length, in that frame'),
        },
        required: ['thing'],
        additionalProperties: false,
      };
    case 'bench.set':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          thing: THING,
          label: { type: 'string', maxLength: 64, description: 'what the screen calls it' },
          hidden: { type: 'boolean', description: 'true where the console is not to show it' },
          model: { type: 'string', enum: [...MODEL_NAMES], description: 'for a robot: the model it is; "unknown" for an arm of no model the console knows, "none" for a bus that is no robot' },
          role: { type: 'string', enum: ['leader', 'follower', 'standalone'], description: 'for a robot: whether it leads, follows, or stands alone' },
          jointMotors: { type: 'array', items: { type: 'integer', minimum: 1 }, description: 'for a robot: the id of the motor that drives each joint, in the order of the robot\'s description; none twice' },
        },
        required: ['thing'],
        additionalProperties: false,
      };
    case 'bench.paint':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          thing: THING,
          link: { type: 'string', description: 'one of a robot\'s links, by its name as `bench_describe` in full lists them: the part painted is then that link\'s' },
          part: { type: 'string', enum: [...ROBOT_PARTS], description: 'the one part painted: "body", its printed parts, and a station camera\'s one part; "servos"; "plate", what a robot is fixed by, under its base, which a link has none of' },
          // The part's material, a field an argument: none of them takes the part back.
          ...MATERIAL,
        },
        required: ['thing', 'part'],
        additionalProperties: false,
      };
    case 'bench.remove':
      return { type: 'object', description: said?.what ?? '', properties: { site: SITE, thing: THING }, required: ['thing'], additionalProperties: false };
    case 'bench.link':
    case 'bench.unlink':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: { site: SITE, from: { ...ROBOT, description: `the robot that leads: ${ROBOT.description as string}` }, to: { ...ROBOT, description: `the robot that follows: ${ROBOT.description as string}` } },
        required: ['from', 'to'],
        additionalProperties: false,
      };
    case 'bench.reset':
      return { ...SITE_ONLY, description: said?.what ?? '' };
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
    case 'console.describe':
      return { type: 'object', description: said?.params ?? '', properties: { site: SITE_OR_EVERY, robot: ROBOT_READ, camera: CAMERA_READ, detail: DETAIL }, additionalProperties: false };
    case 'layout.get':
      return { type: 'object', description: said?.params ?? '', properties: { site: { ...SITE_OR_EVERY, description: 'the id of one site, to read of its panels alone; every site\'s where none is named' }, detail: DETAIL }, additionalProperties: false };
    case 'library.list':
      return { type: 'object', description: said?.params ?? '', properties: { detail: DETAIL }, additionalProperties: false };
    case 'bench.describe':
      return { type: 'object', description: said?.params ?? '', properties: { site: SITE, robot: ROBOT_READ, link: LINK_READ, detail: DETAIL }, additionalProperties: false };
    case 'sites.seek':
      return {
        type: 'object',
        description: said?.what ?? '',
        properties: {
          toMs: { type: 'number', description: 'the moment to show: a moment on the console\'s clock, in milliseconds since the epoch; one of "toMs" and "ago"' },
          ago: { type: 'number', minimum: 0, description: 'the moment to show, as seconds before now on the console\'s clock, counted as the seek is made; one of "toMs" and "ago"' },
          sites: SITES,
        },
      };
    case 'sites.live':
      return { type: 'object', description: said?.what ?? '', properties: { sites: SITES } };
    case 'servos.list':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE_OR_EVERY,
          robot: ROBOT_READ,
          joint: { ...JOINT, description: `with "robot", to read of one joint: ${JOINT.description as string}` },
          ...placeOf('toward', 'a place to say each robot\'s point against: how far it is, and how many degrees the point\'s axis is off it'),
          detail: DETAIL,
        },
        additionalProperties: false,
      };
    case 'servos.plan':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          robot: { ...ROBOT, description: `${ROBOT.description as string}; one whose description names its point, for a place or an aim` },
          ...placeOf('', 'where the robot\'s point goes'),
          byX: { type: 'number', description: 'a step for the robot\'s point from where it is, in metres along the bench\'s x (to the operator\'s right); with "byY" and "byZ", a step not said being 0; in place of "x", "y", "z"' },
          byY: { type: 'number', description: 'the step along the bench\'s y (up)' },
          byZ: { type: 'number', description: 'the step along the bench\'s z (towards the operator)' },
          ...placeOf('look', 'a place the robot\'s axis points at; all the way where the point goes somewhere too'),
          keepLook: { type: 'boolean', description: 'true: the axis kept pointing as it points now, all the way; not with "lookX"…' },
          toDeg: {
            type: 'object',
            description: 'a pose: joints by name to angles in degrees by the description, as { "shoulder": 85, "elbow": -5 }; the joints left out stay; in place of a place or an aim',
            additionalProperties: { type: 'number' },
          },
          asAt: { type: 'integer', minimum: 0, description: 'the pose the robot stood in after the change of this number, as its receipt gave it; 0 for as the console first read it for an agent; in place of a place or an aim' },
          fixed: { type: 'array', items: { type: 'string' }, description: 'joints by name that stay as they are' },
          straight: { type: 'boolean', description: 'for a place, true where not said: the point goes in a straight line; false: the joints go straight to the pose at the end, and the point\'s way between bends. With "asAt", true takes the point back in a straight line' },
        },
        required: ['robot'],
        additionalProperties: false,
      };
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
            description: 'the poses in ticks, in order; a joint a pose leaves out stays where the pose before sent it; exactly one of "poses", "posesDeg", "stepsDeg" and "plan"',
            items: {
              type: 'object',
              description:
                'a pose: joints, each by its name in the robot\'s description or by its motor\'s id on the bus, to absolute targets in ticks, as { "shoulder": 2400, "elbow": 1900 } or { "1": 2400, "3": 1900 }; at most 64 ticks from the pose before',
              additionalProperties: { type: 'integer', minimum: 0, maximum: 4095 },
            },
          },
          posesDeg: {
            type: 'array',
            minItems: 1,
            maxItems: 12,
            description: 'the poses in degrees by the description, in order, in place of "poses"; made ticks before the motion sees them, so every bound is of the ticks they came to',
            items: {
              type: 'object',
              description: 'a pose: joints, each by its name in the robot\'s description, to angles in degrees by the description inside each joint\'s range there, as { "shoulder": 80, "elbow": -20 }',
              additionalProperties: { type: 'number' },
            },
          },
          stepsDeg: {
            type: 'array',
            minItems: 1,
            maxItems: 12,
            description:
              'the poses as steps in degrees, in order, in place of "poses": each joint\'s step in the servo\'s own degrees from where it stands as the call begins, not from the pose before, signed as "byDeg" is; made ticks before the motion sees them, so every bound is of the ticks they came to, and a pose more than 64 ticks from the one before is refused with the pose, the joint and its step',
            items: {
              type: 'object',
              description: 'a pose: joints, each by its name in the robot\'s description, to steps in degrees from where it stands, as { "shoulder": 5, "elbow": -3 }; out and back is [{ "shoulder": 5 }, { "shoulder": 0 }]',
              additionalProperties: { type: 'number' },
            },
          },
          plan: {
            type: 'integer',
            minimum: 1,
            description:
              'a plan\'s number, as `servos_plan` gave it, in place of the poses: its chain, in chains of at most 12 poses (the robot stands still a moment between two), at most 36 poses; the plan names its robot, so "robot" may be left out. Refused once the robot has moved since the plan was made',
          },
          speed: { type: 'integer', minimum: 10, maximum: 150, description: 'steps a second for the joint that goes furthest in the chain\'s longest step; every pose is given about the time that step takes, so poses spaced closer go slower and ease a gesture in and out, and in each the others go slower so they arrive together; 80 by default' },
          acceleration: { type: 'integer', minimum: 1, maximum: 20, description: '1 to 20; 6 by default' },
          torque: { type: 'integer', minimum: 50, maximum: 400, description: 'the torque limit of the servo\'s 1000; 300 by default' },
        },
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
    case 'lamps.list':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: { site: SITE_OR_EVERY, lamp: { ...LAMP, description: `to read of one lamp: ${LAMP.description as string}` }, detail: DETAIL },
        additionalProperties: false,
      };
    case 'lamps.light':
      return {
        type: 'object',
        description: said?.params ?? '',
        // What is left out stays as the lamp has it; the console says in words where none of the three is said.
        properties: {
          site: SITE,
          lamp: { ...LAMP, description: `${LAMP.description as string}; may be left out where the site has one lamp` },
          mode: { type: 'string', description: '"off" turns the light off; another of the lamp\'s modes turns it on: "solid" is a steady light in its colour, and `lamps_list` gives them all' },
          color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'the light\'s colour, as "#rrggbb"' },
          brightness: { type: 'integer', minimum: 0, maximum: 255, description: 'the light\'s brightness, 0 to 255' },
        },
        additionalProperties: false,
      };
    case 'cameras.list':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: { site: SITE_OR_EVERY, camera: { ...CAPTURE_CAMERA, description: `to read of one camera: ${CAPTURE_CAMERA.description as string}` }, detail: DETAIL },
        additionalProperties: false,
      };
    case 'cameras.format':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          camera: { ...CAPTURE_CAMERA, description: `${CAPTURE_CAMERA.description as string}; may be left out where the site has one camera` },
          format: { type: 'string', description: 'one of the camera\'s formats by its name, as `cameras_list` gives them ("MJPG 1280x720 30 fps"); "automatic" restores the station\'s configured format, resize target and frame skip; "none" stops the camera\'s capture until it is set again' },
          frameSkip: { type: 'integer', minimum: 0, maximum: 0xffff_ffff, description: 'manual format only: frames to skip between kept frames (0 keeps every frame, default 0, overriding the station config)' },
          resizeTarget: { type: 'integer', minimum: 0, maximum: 0xffff_ffff, description: 'manual format only: short-edge resize target in pixels (0 disables resizing, default 0, overriding the station config)' },
        },
        required: ['format'],
        additionalProperties: false,
      };
    case 'dogzilla.list':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: { site: SITE_OR_EVERY, dogzilla: { ...DOGZILLA, description: `to read of one DOGZILLA: ${DOGZILLA.description as string}` }, detail: DETAIL },
        additionalProperties: false,
      };
    case 'dogzilla.action':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          dogzilla: { ...DOGZILLA, description: `${DOGZILLA.description as string}; may be left out where the site has one DOGZILLA` },
          action: { type: 'string', description: 'the built-in action name in lower case ("stand_up", "lie_down", "wave", "restore_default", …); an unknown name is refused with the full list' },
        },
        required: ['action'],
        additionalProperties: false,
      };
    case 'dogzilla.stop':
      return {
        type: 'object',
        description: said?.params ?? '',
        properties: {
          site: SITE,
          dogzilla: { ...DOGZILLA, description: `${DOGZILLA.description as string}; may be left out where the site has one DOGZILLA` },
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
          camera: { type: 'string', description: 'the name of the camera; where none is named, the one the site\'s first bench view looks through, which is "main" unless that view was pointed at another' },
          orbit: { anyOf: [{ type: 'string' }, { type: 'object' }], description: 'a preset name, { "preset": ... }, or the orbit itself with points, dwell and travel' },
          through: { type: 'string', description: 'a station camera on the bench, by its label or its key: the camera stands there and looks through it, in place of an orbit or a shot' },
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
            description: `whose frustums the view draws: ${FRUSTUMS_ASKED}; a name that is nothing of the site is refused, and the receipt says what is drawn, or that nothing is and why`,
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
          ago: { type: 'number', exclusiveMinimum: 0, description: 'where the stretch begins, as seconds before now on the console\'s clock, counted as the read is made; it is read from then until now; in place of "fromMs" and "toMs", and of "fromFrame" and "toFrame"' },
          fromMs: { type: 'number', description: "where to begin: a moment on the console's clock, in milliseconds since the epoch, as `sites_seek` takes it; the recording's start by default" },
          toMs: { type: 'number', description: "where to end, on the console's clock; the recording's end by default" },
          fromFrame: { type: 'integer', minimum: 0, description: 'where to begin, as a frame of the recording: a step\'s "fromFrame"; in place of "fromMs"' },
          toFrame: { type: 'integer', minimum: 0, description: 'where to end, as a frame of the recording: a step\'s "toFrame"; in place of "toMs"' },
          samples: { type: 'integer', minimum: 2, maximum: 60, description: 'how many evenly spaced moments to read; 30 by default' },
          detail: DETAIL,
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
  // The latest change is named, where the console says which it is: a wait that names none waits for the changes held for a later moment too, and a picture is of the screen as it is.
  const latest = (await call('agent.describe', null)).console?.change;
  const answer = await call('console.wait', { ...(latest === undefined ? {} : { change: latest }), timeout: WAIT_FOR_PICTURE_S });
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
  // What is held for a later moment is not made yet, so it is not in the picture: said, so that nobody looks for it there.
  const held = stamp.waiting ? ` ${stamp.waiting === 1 ? 'One change is' : `${stamp.waiting} changes are`} held for a later moment, and not in it.` : '';
  return ` It shows change ${stamp.drawn}, ${frame}${behind}.${held}`;
}

/**
 * What a picture of a station camera's panel is, in the sentences of its
 * caption: the camera's own frame and not the screen, its size and how that
 * stands to the frame's own, and when the frame is from: whether it is the
 * newest the camera's stream gave or the one recorded at the moment the
 * timeline is paused on, and the station's moment of it where the stream
 * gave one, as a time of day and in milliseconds; and for a thermal frame,
 * what it measures, as `console.describe` says it.
 */
export function frameSaid(frame: PanelFrame, scale: number): string {
  const what = frame.stream === 'thermal' ? "the thermal camera's own frame as the panel draws it, in its palette, and not the screen" : "the camera's own frame as the panel shows it, and not the screen";
  const own = `${frame.frameWidth} × ${frame.frameHeight}`;
  const size = scale === 1 ? "the frame's own size" : `${scale < 1 ? 'smaller' : 'larger'} than the frame's own ${own}`;
  const which = frame.recorded ? 'It is the frame recorded at the moment the timeline is paused on' : "It is live: the newest frame the camera's stream gave";
  const when = frame.atMs === null ? "; the stream gave no moment for it" : `, from ${clockOf(frame.atMs)} by the station's clock (${Math.round(frame.atMs)} ms)`;
  const measures = frame.celsius === undefined ? '' : ` It measures ${celsiusSaid(frame.celsius)}.`;
  return `${what}, ${frame.width} × ${frame.height} pixels: ${size}. ${which}${when}.${measures}`;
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
    "A picture of the console's window as it is now: what a person at the screen sees. Take one before arranging anything, to see how it is laid out, and after each change, to see what became of it. With `panel`, the picture is of that one panel, cropped from the window: any panel of the screen can be pictured, a bench view among them. A station camera's panel (a `camera` or a `thermal`) is pictured as the frame it is showing, at the frame's own size and not the panel's: what the camera recorded, a thermal camera's in its palette with what it measures, and when the frame is from. A name that fits no panel is answered with what the site's panels are called. It changes nothing.",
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

/** The tools: the methods, and the picture of the screen. The one method that tells of the methods is left out, as MCP has its own way of. */
export function toolsOf(methods: Methods): Tool[] {
  return [
    ...Object.keys(methods)
      .filter((method) => method !== 'agent.describe')
      .map((method) => {
        const { what } = methods[method]!;
        const readOnly = ['describe', 'get', 'list', 'visibility', 'wait', 'changes', 'history', 'plan'].some((word) => method.endsWith(word));
        const schema = schemaOf(method, methods);
        return {
          name: method.replace('.', '_'),
          description: what,
          // A tool that changes what the console shows may say when: the one argument that is none of its method's.
          inputSchema: isTimed(method) ? { ...schema, properties: { ...schema.properties, atMs: AT } } : schema,
          annotations: { readOnlyHint: readOnly },
        };
      }),
    SCREENSHOT,
  ];
}

/**
 * The method a tool names, the parameters to call it with, the site it is
 * for, and when its change is to be made. A tool's arguments are the
 * method's, but for `layout_set`, which wraps the tree; a tool about one
 * site's bench takes its site out of its arguments, to travel beside the
 * rest; and `atMs` is taken out of any tool's, as it was written, so that
 * the console answers a tool that takes none in words (motion, a read) and
 * no method finds it among its parameters.
 */
export function callOf(name: string, args: unknown): { method: string; params: unknown; site?: string; atMs?: unknown } | null {
  const method = name.replace('_', '.');
  // A moment written as null is none said, as a site is: the change is made now.
  const when = isObject(args) && args.atMs !== undefined && args.atMs !== null ? { atMs: args.atMs } : {};
  // The arguments without the moment: as they were given where they name none.
  const given = isObject(args) && 'atMs' in args ? Object.fromEntries(Object.entries(args).filter(([field]) => field !== 'atMs')) : args;
  if (method === 'layout.set') {
    const tree = (given as { tree?: unknown } | null)?.tree;
    return tree === undefined ? null : { method, params: tree, ...when };
  }
  if (!SITED.includes(method)) {
    return { method, params: given ?? null, ...when };
  }
  const { site, ...rest } = (given ?? {}) as Record<string, unknown>;
  const params = Object.keys(rest).length === 0 ? null : rest;
  if (site === undefined || site === null) {
    return { method, params, ...when };
  }
  return { method, params, site: typeof site === 'string' ? site : JSON.stringify(site), ...when };
}

/** The screen, as a resource: the same picture the tool takes, at the window's own size. */
export const SCREEN = 'cockpit://screen';

/** The console's state as things to read: what an agent reads first, before it changes anything. */
export function resourcesOf(): Resource[] {
  return [
    { uri: SCREEN, name: 'Screen', description: 'The console\'s window as it is now, as a picture.', mimeType: 'image/png' },
    { uri: 'cockpit://layout', name: 'Layout', description: 'The tree of station as a line drawing with the size each component was given, with the tree and each panel by its name as JSON.', mimeType: 'text/plain' },
    { uri: 'cockpit://library', name: 'Library', description: 'The kinds of component that may be placed and the parts a new kind is made of, with the bench camera\'s named viewpoints, its preset orbits and their fields, and the cinematic shots a view camera may be given.', mimeType: 'application/json' },
    { uri: 'cockpit://bench', name: 'Bench', description: 'The bench in words: every robot and what it is taken to be, where each fact came from, where each robot and camera is, what each is made of, and where each link of a drawn robot is.', mimeType: 'text/plain' },
    { uri: 'cockpit://console', name: 'Console', description: 'The console as the agent sees it: its sites, each a station with its queues, robots, cameras, signals and servo buses, and the layout, as JSON.', mimeType: 'application/json' },
  ];
}

/**
 * What a client is told when it connects, in a few sentences: where to
 * start, and what is whose to decide.
 */
export const INSTRUCTIONS = [
  'This is a NormaCore console: the screen of one or more robotics benches, each a station of its own called a site, which an agent arranges while a person watches.',
  'Take a `screenshot` (or read `cockpit://screen`) to see the screen as it is, and another after each change you make: a description says where things are, a picture says how that looks. With `panel`, a `screenshot` is of one panel, named as `layout_get` draws it (`bench`, `camera camera:top`), by the title it shows, or by its kind; a station camera\'s panel is pictured as the frame it shows, at the frame\'s own size, which is how to see what a camera sees.',
  'Call `console_describe` first: it answers a few lines a site and what is wrong on the console, each problem with what it is about, which is what to read next. Every read (`console_describe`, `servos_list`, `bench_describe`, `signals_history`, `library_list`, `layout_get`) answers such a summary where nothing is said, and takes the same narrowing: `site`, `robot`, `joint`, and `detail`: "problems" for only what is wrong, "full" for everything. Read narrowly, one robot or one joint, one camera (`console_describe` with `camera`) or one link (`bench_describe` with `robot` and `link`: where it is and which way its axes point), and ask for "full" where a summary does not have what you need: a servo\'s registers, a signal\'s samples, a kind\'s options. `layout_get` draws the tree with each panel by its name, and `library_list` says what may be placed, the camera\'s preset orbits and the cinematic shots; the resources (`cockpit://layout`, `cockpit://library`, `cockpit://bench`, `cockpit://console`) are the full answers. Where there are several sites, a component says its site, and a call about one site names it as `site`.',
  'A site\'s bench may have several views: each is a bench component with its own key, rectangle and named camera. `views_list` says the views and cameras; `views_camera` makes a camera or gives it an orbit or a cinematic shot, or stands it at a station camera (`through`), `views_view` points a view at a camera or has it draw other views\' and station cameras\' frustums (its receipt says what the view draws, or that it draws none and why), and `screenshot` with the view\'s panel (`bench`, or `bench <key>`) returns a picture of one view. `views_visibility` reports what fraction of each robot a view\'s orbit keeps in frame, and whether the eye of each frustum it draws is.',
  'Each site has its own timeline, read against its own station\'s clock. `sites_seek` puts several at one moment on the console\'s clock, as dragging the `recordings` band does, and `sites_live` has them follow their stations again.',
  'To find when something happened, read it back rather than off a picture: `signals_history` returns what a signal (a servo\'s position, current or temperature among them) was over a stretch of a site\'s recording (the last seconds until now with `ago`), with when it changed and the moments and frames each change fell between, on the console\'s clock; read a change\'s frames again until it is between two neighbouring frames, then `sites_seek` to it. `signals_pin` shows a signal as a lane of the site\'s `signals` component, so the person sees the trace too.',
  'If the console has no site yet, ask the person for a station address and call `sites_add` with it; `sites_remove` takes a site out, naming it. The console connects by itself, and attaching a station sends it nothing.',
  'Change the screen a verb a call: `layout_place` brings a component beside a panel, `layout_move` and `layout_swap` rearrange, `layout_resize` gives a panel more or less room, `layout_options` its options, `layout_replace` another component in its place, and `layout_remove` takes it away; `layout_set` shows a whole tree at once. A panel is named as `screenshot` takes it, in the site the call names. One call is one change: `console_restore` with the number before a change takes it back, whatever it changed. A tool that changes something answers with the change\'s receipt and nothing of the state after: its number, each thing it altered, and when the screen shows it at rest. What the console is now is read: the line drawing with `layout_get`, a bench with `bench_describe`, the cameras with `views_list`.',
  'Every change to what the console shows has a number, whoever made it: you, a person at the screen, or the station. A receipt gives the number of yours and `doneAtMs`, the moment the screen shows it at rest; `console_wait` with that number answers when it is done, or what is still on its way and until when. `console_changes` with the last number you read lists what was changed since, a person\'s changes among them. `console_restore` with a number puts the screen\'s arrangement back as it stood after that change (0: as the console was found) and says in its receipt whose changes it put back, a person\'s among them; it is itself a change, so restoring to the number before it undoes it. Every answer carries `console`: the console\'s clock (`nowMs`), the number of the latest change (`change`) and the number of the change the screen has drawn (`drawn`); a picture\'s caption says which change it shows.',
  `A tool that changes the screen may say when: \`atMs\`, a moment on the console's clock (\`console.nowMs\` in every answer), beside its own arguments. You are slow between calls, so to land several changes on a beat, ask for each ahead of time. The call answers at once with what is waiting; the console makes the change at its moment as a call made then would be, and \`console_changes\` lists what is still held and says what became of each: the change it made and how late, or why it could not be made. \`console_wait\` with no change named waits for what is held, and \`console_restore\` drops it. At most ${MOST_HELD} are held, ${MOST_AHEAD_MS / 60_000} minutes ahead at most, and none outlives the console reloading or restarting; a moment already past is made at once, and says so. Motion is never set for a later moment: the servo tools refuse \`atMs\`.`,
  'The console assumes nothing about a bench beyond what it reads off the servo buses: which arms there are, what each is called, and where each robot and camera is (on the bench, a wall or a ceiling, or on another robot, turned any way) are yours to say, a verb a call: `bench_set` says what a thing is and what it is called, `bench_place` where it is, and `bench_paint` what one part of it is made of, a part a call and its material by its fields (an arm\'s body printed in orange, its servos black), each naming the robot or the station camera as `thing`; `bench_remove` takes back what was said of one. Every fact says where it came from, and `bench_describe` says in words where each thing ended up, and in full what it is made of and where each link of a drawn robot is, with the way its x, y and z axes point on the bench.',
  'A component the built-in kinds do not have can be made with `component_define`, from parts that show signals, and placed like any other.',
  'Name things as the screen does: a robot by its label ("Lamp"), a joint by its name in the robot\'s description ("shoulder"), a station camera by its label, a servo\'s reading by its robot, joint and field. The keys and numbers a read gives go on working (a robot\'s "bus:…", a joint\'s number counted from 1 at the base, a camera\'s "camera:…"), and a label two things of a site share is refused with their keys. Answers give ticks and degrees together: a step\'s degrees are the servo\'s own, and an angle is "by the description", the angle the joint is drawn at and never a measurement.',
  'Agent motion is off on every site until a person turns it on in the console\'s Motion panel. Where it is allowed, `servos_list` shows each servo bus and motor, and `servos_move` moves one motor a little, slowly, inside its calibrated range, and `servos_pose` moves several of one bus together through a short chain of small poses; both leave the joints holding, and `servos_release` lets go. Read the guide\'s "Moving servos" section before the first move.',
  'A station may have Wi-Fi lamps: lamps with a controller of their own, named by their addresses, and no robots of the bench whatever a robot there is called. `lamps_list` says each one\'s light, and `lamps_light` turns it off or on or gives it a look, a colour or a brightness. That is a command to a station, so it stands behind Motion as a move does; it sets the light and moves nothing.',
  'A station\'s USB cameras each capture with one of the formats they offer. `cameras_list` says what each offers and does now, and `cameras_format` sets it: one of its formats, "automatic", or "none", which disables the camera until it is set again. That is a command to a station too, behind Motion; the station writes no answer to it, so the console reports what the camera\'s queue showed afterwards, and a format change restarts the camera (on an older station, every camera of that station) for a moment.',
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
 * Nothing the words say is said again beside them: what is wrong is a line
 * each there, and in the JSON each keeps what it is about (its site, and its
 * robot, joint, camera or panel), which is what a next call names.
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
    const wrong = rest.wrong;
    const beside = Array.isArray(wrong) ? { ...rest, wrong: wrong.map((problem: unknown) => (isObject(problem) ? Object.fromEntries(Object.entries(problem).filter(([field]) => field !== 'said')) : problem)) } : rest;
    return `${words}\n\n${json(beside)}`;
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
      // A tool the console had once and has no more is told what took its place.
      const gone = goneSaid(args.name.replace('_', '.'), true);
      if (gone !== null) {
        return fail(ERROR.params, gone, { available: toolsOf(methods).map((tool) => tool.name) });
      }
      const made = callOf(args.name, args.arguments);
      if (!made || !(made.method in methods)) {
        return fail(ERROR.params, `there is no tool ${JSON.stringify(args.name)}`, { available: toolsOf(methods).map((tool) => tool.name) });
      }
      // A tool that exists but cannot do what was asked is the tool's error, not the protocol's: an agent reads it and goes on.
      return { jsonrpc: '2.0', id, result: toolResult(await call(made.method, made.params, made.site, made.atMs)) };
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
      // A resource is the whole of what it names, as it always was: a tool's read is narrowed, and answers a summary where nothing is said.
      const full = { detail: 'full' };
      const answered = (name: string, site?: string): Promise<AgentAnswer> => call(name, full, site);
      // The bench in words: the first site's, as the method tells it; and where the console has several, each of the others' after it.
      const benches = async (): Promise<AgentAnswer> => {
        const first = await call('bench.describe', full);
        if (!first.ok) {
          return first;
        }
        // The console's summary names each site by its id and its label, which is all that is asked of it here.
        const consoleSaid = await call('console.describe', null);
        const named = consoleSaid.ok ? sitesOf(consoleSaid.result) : [];
        if (named.length <= 1) {
          return first;
        }
        const rest = await Promise.all(named.slice(1).map(async (site) => ({ id: site.id, label: site.label, answer: await call('bench.describe', full, site.id) })));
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
