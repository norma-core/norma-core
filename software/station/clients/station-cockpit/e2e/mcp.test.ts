import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { answerAll, answerTo, callOf, INSTRUCTIONS, parseError, pictureSaid, readMessage, resourcesOf, SITED, toolResult, toolsOf, type Capture, type RpcResponse } from '../electron/mcp.ts';
import { agentFile, asWritten, DEFAULT_PORT, mcpAnswerMs, startAgentLink, tokenFile } from '../electron/agent.ts';
import { createServer } from 'node:net';
import { request as httpRequest } from 'node:http';
import { ANSWER_MS, answerMsOf, METHODS, MOTION, TIMED, WAIT_MARGIN_MS } from '../shared/agent-methods.ts';
import type { AgentAnswer } from '../shared/bridge';

const server = { name: 'station-cockpit', version: '0.0.0-test' };
/** A console that notes what it is asked and answers from a table. */
function consoleAnswering(answers: Record<string, AgentAnswer> = {}) {
  const asked: { method: string; params: unknown; site?: string; atMs?: unknown }[] = [];
  const call = async (method: string, params: unknown, site?: string, atMs?: unknown): Promise<AgentAnswer> => {
    asked.push({ method, params, ...(site === undefined ? {} : { site }), ...(atMs === undefined ? {} : { atMs }) });
    return answers[method] ?? { ok: true, result: { method, params } };
  };
  return { asked, call };
}
const id = (response: RpcResponse | null): unknown => (response === null ? undefined : 'id' in response ? response.id : undefined);

describe('the console as an MCP server', () => {
  it('answers initialize with the version asked where it speaks it, and one it does speak otherwise', async () => {
    const { call } = consoleAnswering();
    const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
    const hellos = (await Promise.all(versions.map((asked) => answerTo({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: asked } }, call, server, METHODS) as Promise<{ result: Record<string, unknown> }>))).map(
      (said) => said.result,
    );
    // Answered with the version asked, where it is one this server speaks.
    expect(hellos.map((result) => result.protocolVersion)).toEqual(versions);
    expect(hellos[0]!.serverInfo).toEqual(server);
    expect(hellos[0]!.capabilities).toEqual({ tools: { listChanged: false }, resources: { listChanged: false } });
    expect(String(hellos[0]!.instructions)).toContain('layout_place');
    expect(String(hellos[0]!.instructions)).toContain('bench_set');
    // No tool that is gone is named to whoever connects.
    expect(String(hellos[0]!.instructions)).not.toMatch(/layout_apply|bench_apply|bench_orbit/);
    expect(String(hellos[0]!.instructions)).toContain('servos_move');
    const older = (await answerTo({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, call, server, METHODS)) as { result: { protocolVersion: string } };
    // A client that then sends the version it was given is understood: the fallback is one current clients speak.
    expect(older.result.protocolVersion).toBe('2025-06-18');
    expect((await answerTo({ jsonrpc: '2.0', id: 2, method: 'ping' }, call, server, METHODS)) as RpcResponse).toEqual({ jsonrpc: '2.0', id: 2, result: {} });
  });

  it('tells of a tool a method, with what it takes', async () => {
    const { call } = consoleAnswering();
    const said = (await answerTo({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, call, server, METHODS)) as { result: { tools: ReturnType<typeof toolsOf> } };
    // Every method but the one that tells of the methods, which MCP has its own way of; and the picture of the screen, which is no method's.
    expect(said.result.tools.map((tool) => tool.name)).toEqual([...Object.keys(METHODS).filter((method) => method !== 'agent.describe').map((method) => method.replace('.', '_')), 'screenshot']);
    // Fifty in all. There is one way back, `console_restore`: no tool takes a tree's or a bench's last change back, under any name.
    // And one picture, `screenshot`: a view's picture is that with the view's panel, and no tool of its own.
    // A tool is one verb: none takes a list of edits or of operations, and a camera's orbit has the one tool, `views_camera`.
    expect(said.result.tools).toHaveLength(53);
    for (const gone of ['layout_undo', 'layout_redo', 'bench_undo', 'bench_redo', 'view_snapshot', 'layout_apply', 'bench_apply', 'bench_orbit']) {
      expect(said.result.tools.map((tool) => tool.name), gone).not.toContain(gone);
    }
    expect(said.result.tools.find((tool) => tool.name === 'screenshot')).toEqual({
      name: 'screenshot',
      description: expect.stringContaining('picture'),
      // A picture is narrowed as a read is: by its site, and by the one panel it is of. Each argument is a name or a number.
      inputSchema: {
        type: 'object',
        properties: {
          site: expect.objectContaining({ type: 'string' }),
          panel: expect.objectContaining({ type: 'string', description: expect.stringContaining('camera camera:top') }),
          scale: expect.objectContaining({ type: 'number', minimum: 0.25, maximum: 2 }),
          format: expect.objectContaining({ enum: ['png', 'jpeg'] }),
          settle: expect.objectContaining({ type: 'boolean' }),
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    });
    for (const tool of said.result.tools) {
      expect(tool.inputSchema.type, tool.name).toBe('object');
      expect(tool.description, tool.name).not.toBe('');
      expect(tool.name).toMatch(/^[a-z_]+$/);
    }
    expect(said.result.tools.find((tool) => tool.name === 'layout_set')).toMatchObject({ inputSchema: { required: ['tree'], additionalProperties: false }, annotations: { readOnlyHint: false } });
    // The verbs of the tree: each takes what it names by name, says which of them it must have, and takes nothing else.
    // Each changes the screen, so it may say when beside them: `atMs`, the one argument that is none of its method's.
    const schemaOf = (name: string) => said.result.tools.find((tool) => tool.name === name)!.inputSchema as { properties: Record<string, Record<string, unknown>>; required?: string[]; additionalProperties?: boolean };
    const taken = (name: string) => ({ takes: Object.keys(schemaOf(name).properties), needs: schemaOf(name).required ?? [], closed: schemaOf(name).additionalProperties === false });
    expect(taken('layout_place')).toEqual({ takes: ['site', 'kind', 'key', 'options', 'beside', 'besideSite', 'side', 'weight', 'atMs'], needs: ['kind', 'side'], closed: true });
    expect(taken('layout_move')).toEqual({ takes: ['site', 'panel', 'beside', 'besideSite', 'side', 'weight', 'atMs'], needs: ['panel', 'side'], closed: true });
    expect(taken('layout_swap')).toEqual({ takes: ['site', 'panel', 'with', 'withSite', 'atMs'], needs: ['panel', 'with'], closed: true });
    expect(taken('layout_remove')).toEqual({ takes: ['site', 'panel', 'atMs'], needs: ['panel'], closed: true });
    expect(taken('layout_resize')).toEqual({ takes: ['site', 'panel', 'weight', 'min', 'atMs'], needs: ['panel'], closed: true });
    expect(taken('layout_options')).toEqual({ takes: ['site', 'panel', 'options', 'merge', 'atMs'], needs: ['panel', 'options'], closed: true });
    expect(taken('layout_replace')).toEqual({ takes: ['site', 'panel', 'withKind', 'withKey', 'withOptions', 'withSite', 'atMs'], needs: ['panel', 'withKind'], closed: true });
    // A panel is a name, as `screenshot` takes one; a side one of four words; a share a number.
    expect(schemaOf('layout_move').properties).toMatchObject({
      panel: { type: 'string', description: expect.stringContaining('camera camera:top') },
      beside: { type: 'string' },
      besideSite: { type: 'string' },
      side: { type: 'string', enum: ['left', 'right', 'above', 'below'] },
      weight: { type: 'number', minimum: 0.01, maximum: 1000 },
    });
    expect(schemaOf('layout_place').properties).toMatchObject({ kind: { type: 'string' }, key: { type: 'string' }, options: { type: 'object' } });
    expect(schemaOf('layout_resize').properties).toMatchObject({ min: { type: 'number', minimum: 0 } });
    expect(schemaOf('layout_options').properties).toMatchObject({ options: { type: 'object' }, merge: { type: 'boolean' } });
    // No verb takes an operation by name, a list of them, or a component as an object.
    for (const tool of said.result.tools.filter((one) => /^(layout|bench)_/.test(one.name) && one.name !== 'layout_set')) {
      const properties = Object.keys(tool.inputSchema.properties ?? {});
      for (const field of ['op', 'edits', 'operations', 'component', 'change', 'first', 'second']) {
        expect(properties, tool.name).not.toContain(field);
      }
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
      expect(tool.annotations, tool.name).toEqual({ readOnlyHint: tool.name === 'layout_get' || tool.name === 'bench_describe' });
    }
    expect(said.result.tools.find((tool) => tool.name === 'component_remove')!.inputSchema).toMatchObject({ required: ['name'], additionalProperties: false });
    expect(said.result.tools.find((tool) => tool.name === 'console_describe')).toMatchObject({ inputSchema: { additionalProperties: false }, annotations: { readOnlyHint: true } });
    // Every read is narrowed the same way: by its site, a robot of it, a joint or a link of the robot, a camera in place of a robot, and how much to answer. Each argument is a name.
    const detail = { type: 'string', enum: ['problems', 'summary', 'full'] };
    const narrowing = (name: string): string[] => Object.keys(said.result.tools.find((tool) => tool.name === name)!.inputSchema.properties!);
    expect(narrowing('console_describe')).toEqual(['site', 'robot', 'camera', 'detail']);
    expect(narrowing('bench_describe')).toEqual(['site', 'robot', 'link', 'detail']);
    expect(narrowing('layout_get')).toEqual(['site', 'detail']);
    expect(narrowing('library_list')).toEqual(['detail']);
    expect(narrowing('servos_list')).toEqual(['site', 'robot', 'joint', 'towardX', 'towardY', 'towardZ', 'detail']);
    for (const name of ['console_describe', 'layout_get', 'library_list', 'bench_describe', 'servos_list', 'signals_history']) {
      expect(said.result.tools.find((tool) => tool.name === name), name).toMatchObject({ inputSchema: { properties: { detail }, additionalProperties: false }, annotations: { readOnlyHint: true } });
      expect(said.result.tools.find((tool) => tool.name === name)!.inputSchema.description, name).toContain('"detail"?: "summary"');
    }
    // The one way to wait: for a change by its number, at most a time; it changes nothing.
    expect(said.result.tools.find((tool) => tool.name === 'console_wait')).toMatchObject({
      inputSchema: { properties: { change: { type: 'integer', minimum: 0 }, timeout: { type: 'number', minimum: 0.1, maximum: 120 } }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    });
    expect(said.result.tools.map((tool) => tool.name)).not.toContain('console_settle');
    // The list of changes is read, from a change by its number.
    expect(said.result.tools.find((tool) => tool.name === 'console_changes')).toMatchObject({
      inputSchema: { properties: { since: { type: 'integer', minimum: 0 } }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    });
    // The one way back: to a change by its number, which it must be given, and nothing else. It changes the screen.
    expect(said.result.tools.find((tool) => tool.name === 'console_restore')).toMatchObject({
      description: expect.stringContaining('as it stood after that change'),
      inputSchema: { type: 'object', properties: { to: { type: 'integer', minimum: 0 } }, required: ['to'], additionalProperties: false },
      annotations: { readOnlyHint: false },
    });
    // Beside the number it may say when, as every tool that changes the screen may: that is no parameter of the method.
    expect(Object.keys(said.result.tools.find((tool) => tool.name === 'console_restore')!.inputSchema.properties!)).toEqual(['to', 'atMs']);
    // The tools about one site's bench take a site beside what the method takes; the rest take none.
    const site = { type: 'string' };
    expect(said.result.tools.find((tool) => tool.name === 'bench_describe')!.inputSchema).toMatchObject({ type: 'object', properties: { site, robot: { type: 'string' } }, additionalProperties: false });
    expect(said.result.tools.find((tool) => tool.name === 'bench_describe')!.description).toContain('link frames');
    expect(Object.keys(said.result.tools.find((tool) => tool.name === 'bench_describe')!.inputSchema.properties!)).toEqual(['site', 'robot', 'link', 'detail']);
    // The verbs of the bench: a thing by its name, and what is said of it by name beside it.
    const xyz = { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } }, required: ['x', 'y', 'z'], additionalProperties: false };
    expect(taken('bench_place')).toEqual({ takes: ['site', 'thing', 'on', 'link', 'at', 'up', 'front', 'atMs'], needs: ['thing'], closed: true });
    expect(schemaOf('bench_place').properties).toMatchObject({ site, thing: { type: 'string' }, on: { type: 'string' }, link: { type: 'string' }, at: xyz, up: xyz, front: xyz });
    expect(taken('bench_set')).toEqual({ takes: ['site', 'thing', 'label', 'hidden', 'model', 'role', 'jointMotors', 'atMs'], needs: ['thing'], closed: true });
    expect(schemaOf('bench_set').properties).toMatchObject({
      label: { type: 'string' },
      hidden: { type: 'boolean' },
      model: { type: 'string', enum: ['so101', 'elrobot', 'lamp', 'unknown', 'none'] },
      role: { type: 'string', enum: ['leader', 'follower', 'standalone'] },
      jointMotors: { type: 'array', items: { type: 'integer', minimum: 1 } },
    });
    // One part a call, and its material beside it, a field an argument by the name the bench keeps it under: no argument is a material.
    expect(taken('bench_paint')).toEqual({ takes: ['site', 'thing', 'link', 'part', 'baseColor', 'metallic', 'roughness', 'emissive', 'opacity', 'atMs'], needs: ['thing', 'part'], closed: true });
    expect(schemaOf('bench_paint').properties).toMatchObject({
      part: { type: 'string', enum: ['body', 'servos', 'plate'] },
      baseColor: { type: 'string', description: expect.stringContaining('"#rrggbb"') },
      metallic: { type: 'number', minimum: 0, maximum: 1 },
      roughness: { type: 'number', minimum: 0, maximum: 1 },
      emissive: { type: 'string', description: expect.stringContaining('"#rrggbb"') },
      opacity: { type: 'number', minimum: 0, maximum: 1 },
    });
    // No argument of any verb is one shape or another: a schema that offers a choice of shapes is none of theirs.
    for (const tool of said.result.tools.filter((one) => /^(layout|bench)_/.test(one.name) && one.name !== 'layout_set')) {
      expect(JSON.stringify(tool.inputSchema), tool.name).not.toMatch(/"(anyOf|oneOf)"/);
    }
    expect(taken('bench_remove')).toEqual({ takes: ['site', 'thing', 'atMs'], needs: ['thing'], closed: true });
    expect(taken('bench_link')).toEqual({ takes: ['site', 'from', 'to', 'atMs'], needs: ['from', 'to'], closed: true });
    expect(taken('bench_unlink')).toEqual({ takes: ['site', 'from', 'to', 'atMs'], needs: ['from', 'to'], closed: true });
    expect(taken('bench_reset')).toEqual({ takes: ['site', 'atMs'], needs: [], closed: true });
    expect(taken('dogzilla_list')).toEqual({ takes: ['site', 'dogzilla', 'detail'], needs: [], closed: true });
    expect(taken('dogzilla_action')).toEqual({ takes: ['site', 'dogzilla', 'action'], needs: ['action'], closed: true });
    expect(taken('dogzilla_stop')).toEqual({ takes: ['site', 'dogzilla'], needs: [], closed: true });
    // A camera's orbit has the one tool: the camera by its name, the first view's where none is named.
    expect(schemaOf('views_camera').properties).toHaveProperty('site');
    expect(schemaOf('views_camera').properties).toHaveProperty('orbit');
    expect(String(schemaOf('views_camera').properties.camera!.description)).toContain('first bench view');
    // The servo tools are one site's too: they take its id beside their parameters.
    expect(said.result.tools.find((tool) => tool.name === 'servos_list')).toMatchObject({
      inputSchema: { type: 'object', properties: { site, robot: { type: 'string' }, joint: { type: ['string', 'integer'] } }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    });
    // A servo is named in the bench's words or by its bus and motor, and goes in ticks or in degrees: every argument is a name or a number,
    // and which go together is the console's to say, so none is required of one that may be said the other way.
    const robot = { type: 'string' };
    const joint = { type: ['string', 'integer'] };
    expect(said.result.tools.find((tool) => tool.name === 'servos_move')).toMatchObject({
      inputSchema: {
        type: 'object',
        properties: {
          site,
          robot,
          joint,
          bus: { type: 'string' },
          motor: { type: 'integer' },
          to: { type: 'integer' },
          by: { type: 'integer' },
          toDeg: { type: 'number' },
          byDeg: { type: 'number' },
          speed: { type: 'integer' },
          acceleration: { type: 'integer' },
          torque: { type: 'integer' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    });
    expect(said.result.tools.find((tool) => tool.name === 'servos_move')!.inputSchema).not.toHaveProperty('required');
    // A lamp's light is what it is to be, each a plain value, and none required: what is left out stays as the lamp has it.
    // It is no read, and takes no moment: it is a command to a station, made at once.
    const lightTool = said.result.tools.find((tool) => tool.name === 'lamps_light')!;
    expect(lightTool).toMatchObject({
      inputSchema: {
        type: 'object',
        properties: { site, lamp: { type: 'string' }, mode: { type: 'string' }, color: { type: 'string' }, brightness: { type: 'integer', minimum: 0, maximum: 255 } },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    });
    expect(lightTool.inputSchema).not.toHaveProperty('required');
    expect(lightTool.inputSchema.properties).not.toHaveProperty('atMs');
    expect(lightTool.description).toContain('refused where a person has not allowed motion for the site');
    expect(said.result.tools.find((tool) => tool.name === 'lamps_list')).toMatchObject({
      inputSchema: { type: 'object', properties: { lamp: { type: 'string' }, detail: { enum: ['problems', 'summary', 'full'] } }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    });
    // A camera's format is one name, and the one thing a call must say; no read, and no moment.
    const formatTool = said.result.tools.find((tool) => tool.name === 'cameras_format')!;
    expect(formatTool).toMatchObject({
      inputSchema: {
        type: 'object',
        properties: {
          site,
          camera: { type: 'string' },
          format: { type: 'string' },
          frameSkip: { type: 'integer', minimum: 0 },
          resizeTarget: { type: 'integer', minimum: 0 },
        },
        required: ['format'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    });
    expect(formatTool.inputSchema.properties).not.toHaveProperty('atMs');
    expect(formatTool.description).toContain('refused where a person has not allowed motion for the site');
    expect(formatTool.description).toContain('The driver answers every command by `command_id` on `usbvideo/rx`');
    expect(said.result.tools.find((tool) => tool.name === 'cameras_list')).toMatchObject({
      inputSchema: { type: 'object', properties: { camera: { type: 'string' }, detail: { enum: ['problems', 'summary', 'full'] } }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    });
    expect(said.result.tools.find((tool) => tool.name === 'servos_pose')).toMatchObject({
      inputSchema: {
        type: 'object',
        properties: {
          site,
          robot,
          bus: { type: 'string' },
          poses: { type: 'array', maxItems: 12 },
          posesDeg: { type: 'array', maxItems: 12, items: { type: 'object', additionalProperties: { type: 'number' } } },
          speed: { type: 'integer' },
          acceleration: { type: 'integer' },
          torque: { type: 'integer' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    });
    // The poses are said in ticks or in degrees, exactly one of them: which is said in words, and the console says what is missing.
    expect(said.result.tools.find((tool) => tool.name === 'servos_pose')!.inputSchema).not.toHaveProperty('required');
    expect(said.result.tools.find((tool) => tool.name === 'servos_release')).toMatchObject({
      inputSchema: { type: 'object', properties: { site, robot, joint, bus: { type: 'string' }, motor: { type: 'integer' } }, additionalProperties: false },
      annotations: { readOnlyHint: false },
    });
    expect(said.result.tools.find((tool) => tool.name === 'servos_release')!.inputSchema).not.toHaveProperty('required');
    // The view tools are one site's too; the list is read-only, the setters are not.
    expect(said.result.tools.find((tool) => tool.name === 'views_list')).toMatchObject({
      inputSchema: { type: 'object', properties: { site }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    });
    expect(said.result.tools.find((tool) => tool.name === 'views_camera')).toMatchObject({
      inputSchema: { type: 'object', properties: { site, camera: { type: 'string' }, orbit: expect.anything(), shot: expect.anything() }, additionalProperties: false },
      annotations: { readOnlyHint: false },
    });
    expect(said.result.tools.find((tool) => tool.name === 'views_view')).toMatchObject({
      inputSchema: { type: 'object', properties: { site, view: { type: 'string' }, camera: { type: 'string' }, frustums: expect.anything() }, required: ['view'], additionalProperties: false },
      annotations: { readOnlyHint: false },
    });
    expect(said.result.tools.find((tool) => tool.name === 'views_remove')).toMatchObject({
      inputSchema: { type: 'object', properties: { site, camera: { type: 'string' } }, required: ['camera'], additionalProperties: false },
      annotations: { readOnlyHint: false },
    });
    expect(said.result.tools.find((tool) => tool.name === 'views_visibility')).toMatchObject({
      inputSchema: { type: 'object', properties: { site, view: { type: 'string' }, samples: { type: 'integer' } }, required: ['view'], additionalProperties: false },
      annotations: { readOnlyHint: true },
    });
    // The signal tools are one site's: pinning a lane changes its screen, reading its history changes nothing, and is said to.
    // A signal is its id or its lane's name, or a servo's reading; one servo's reading is also named by its robot, joint and field among the tool's own arguments.
    const signal = {
      anyOf: [
        expect.objectContaining({ type: 'string' }),
        expect.objectContaining({ type: 'object', properties: expect.objectContaining({ robot: expect.objectContaining(robot), joint: expect.objectContaining(joint), bus: { type: 'string', description: expect.any(String) } }) }),
      ],
    };
    const reading = { robot, joint, field: { type: 'string' } };
    expect(said.result.tools.find((tool) => tool.name === 'signals_pin')).toMatchObject({
      inputSchema: { type: 'object', properties: { site, signals: { type: 'array', items: signal }, signal, ...reading, only: { type: 'boolean' } }, additionalProperties: false },
      annotations: { readOnlyHint: false },
    });
    expect(said.result.tools.find((tool) => tool.name === 'signals_unpin')).toMatchObject({ inputSchema: { properties: { site, signals: { type: 'array' }, ...reading }, additionalProperties: false }, annotations: { readOnlyHint: false } });
    expect(said.result.tools.find((tool) => tool.name === 'signals_history')).toMatchObject({
      inputSchema: {
        type: 'object',
        properties: {
          site,
          signals: { type: 'array' },
          signal,
          ...reading,
          // The last so many seconds until now, in place of two moments or two frames.
          ago: { type: 'number', exclusiveMinimum: 0 },
          fromMs: { type: 'number' },
          toMs: { type: 'number' },
          fromFrame: { type: 'integer' },
          toFrame: { type: 'integer' },
          samples: { type: 'integer', minimum: 2, maximum: 60 },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    });
    // The tools over several sites take the sites by their id inside their parameters, as a list: they are no one site's.
    // The moment to show is one of two, so neither is required: the console says which is missing.
    expect(said.result.tools.find((tool) => tool.name === 'sites_seek')!).toMatchObject({ inputSchema: { type: 'object', properties: { toMs: { type: 'number' }, ago: { type: 'number', minimum: 0 }, sites: { type: 'array' } } }, annotations: { readOnlyHint: false } });
    expect(said.result.tools.find((tool) => tool.name === 'sites_seek')!.inputSchema).not.toHaveProperty('required');
    expect(said.result.tools.find((tool) => tool.name === 'sites_live')!.inputSchema).toMatchObject({ properties: { sites: { type: 'array', items: { type: 'string' } } } });
    expect(said.result.tools.find((tool) => tool.name === 'sites_add')!).toMatchObject({ inputSchema: { type: 'object', properties: { address: { type: 'string' } }, required: ['address'], additionalProperties: false }, annotations: { readOnlyHint: false } });
    expect(said.result.tools.find((tool) => tool.name === 'sites_remove')!).toMatchObject({ inputSchema: { type: 'object', properties: { site: { type: 'string' } }, required: ['site'], additionalProperties: false }, annotations: { readOnlyHint: false } });
    // A tool takes a site where its method is about one, and nowhere else: the verbs of the tree and of the bench among them, each for the site its panel or its thing is in.
    for (const tool of said.result.tools.filter((one) => one.name !== 'screenshot')) {
      expect(tool.inputSchema.properties !== undefined && 'site' in tool.inputSchema.properties, tool.name).toBe(SITED.includes(tool.name.replace('_', '.')));
    }
    expect(SITED.filter((method) => /^(layout|bench)\./.test(method))).toEqual([
      'layout.get', 'layout.place', 'layout.move', 'layout.swap', 'layout.remove', 'layout.resize', 'layout.options', 'layout.replace',
      'bench.describe', 'bench.place', 'bench.set', 'bench.paint', 'bench.remove', 'bench.link', 'bench.unlink', 'bench.reset',
    ]);
    expect(said.result.tools.find((tool) => tool.name === 'bench_paint')!.inputSchema.description).toContain('"baseColor"');
    expect(said.result.tools.find((tool) => tool.name === 'component_define')!.inputSchema.description).toContain('"parts"');
  });

  it('lets every tool that changes the screen say when, beside its own arguments, and no other', async () => {
    const { call, asked } = consoleAnswering();
    const tools = toolsOf(METHODS);
    const takes = (name: string): boolean => 'atMs' in (tools.find((tool) => tool.name === name)!.inputSchema.properties ?? {});
    // The tools that may: every method that answers a receipt, the way back among them.
    expect(tools.filter((tool) => takes(tool.name)).map((tool) => tool.name)).toEqual(tools.map((tool) => tool.name).filter((name) => (TIMED as readonly string[]).includes(name.replace('_', '.'))));
    expect(takes('console_restore')).toBe(true);
    expect(tools.find((tool) => tool.name === 'views_camera')!.inputSchema.properties!.atMs).toEqual({ type: 'number', description: expect.stringContaining("a moment on the console's clock, in milliseconds since the epoch") });
    // Every verb of the tree and of the bench is one change, so each may: the same argument, said the same way.
    for (const name of ['layout_place', 'layout_move', 'layout_swap', 'layout_remove', 'layout_resize', 'layout_options', 'layout_replace', 'bench_place', 'bench_set', 'bench_paint', 'bench_remove', 'bench_link', 'bench_unlink', 'bench_reset']) {
      expect(takes(name), name).toBe(true);
      expect(tools.find((tool) => tool.name === name)!.inputSchema.properties!.atMs, name).toEqual(tools.find((tool) => tool.name === 'views_camera')!.inputSchema.properties!.atMs);
      // It is never one a call must say: left out, the change is made now.
      expect(tools.find((tool) => tool.name === name)!.inputSchema.required ?? [], name).not.toContain('atMs');
    }
    // Motion never does, nor a read, nor a picture.
    for (const name of [...MOTION.map((method) => method.replace('.', '_')), 'console_wait', 'console_changes', 'layout_get', 'bench_describe', 'screenshot']) {
      expect(takes(name), name).toBe(false);
    }
    // No method's own parameters say it: it travels beside them.
    for (const [method, said] of Object.entries(METHODS)) {
      expect(said.params, method).not.toContain('"atMs"');
    }

    // The moment comes out of a tool's arguments as it was written, and the rest are the method's.
    expect(callOf('views_camera', { site: 'bench-a', camera: 'main', orbit: 'overview', atMs: 1_760_000_005_000 })).toEqual({ method: 'views.camera', params: { camera: 'main', orbit: 'overview' }, site: 'bench-a', atMs: 1_760_000_005_000 });
    expect(callOf('layout_set', { tree: { kind: 'bench' }, atMs: 1_760_000_005_000 })).toEqual({ method: 'layout.set', params: { kind: 'bench' }, atMs: 1_760_000_005_000 });
    expect(callOf('layout_remove', { panel: 'signals', atMs: 1_760_000_005_000 })).toEqual({ method: 'layout.remove', params: { panel: 'signals' }, atMs: 1_760_000_005_000 });
    expect(callOf('layout_reset', { atMs: 1_760_000_005_000 })).toEqual({ method: 'layout.reset', params: {}, atMs: 1_760_000_005_000 });
    expect(callOf('sites_seek', { ago: 30, atMs: 1_760_000_005_000 })).toEqual({ method: 'sites.seek', params: { ago: 30 }, atMs: 1_760_000_005_000 });
    expect(callOf('bench_reset', { site: 'bench-a', atMs: 1_760_000_005_000 })).toEqual({ method: 'bench.reset', params: null, site: 'bench-a', atMs: 1_760_000_005_000 });
    // A verb is strict about its fields, so neither the site nor the moment is left among them.
    expect(callOf('layout_resize', { site: 'bench-a', panel: 'timeline', weight: 0.6, atMs: 1_760_000_005_000 })).toEqual({ method: 'layout.resize', params: { panel: 'timeline', weight: 0.6 }, site: 'bench-a', atMs: 1_760_000_005_000 });
    expect(callOf('bench_set', { site: 'bench-a', thing: 'Lamp', label: 'Desk lamp', atMs: 1_760_000_005_000 })).toEqual({ method: 'bench.set', params: { thing: 'Lamp', label: 'Desk lamp' }, site: 'bench-a', atMs: 1_760_000_005_000 });
    // Out of a tool's that takes none too, so that the console refuses it in words: motion, and a read.
    expect(callOf('servos_move', { site: 'bench-a', bus: 'SER', motor: 1, by: 10, atMs: 1_760_000_005_000 })).toEqual({ method: 'servos.move', params: { bus: 'SER', motor: 1, by: 10 }, site: 'bench-a', atMs: 1_760_000_005_000 });
    expect(callOf('console_changes', { since: 3, atMs: 1_760_000_005_000 })).toEqual({ method: 'console.changes', params: { since: 3 }, atMs: 1_760_000_005_000 });
    // As it was written, whatever it is: the console says what is wrong with it.
    expect(callOf('views_camera', { atMs: '14:02:11' })).toEqual({ method: 'views.camera', params: null, atMs: '14:02:11' });
    // Written as null it is not said, and the change is made now.
    expect(callOf('views_camera', { camera: 'main', atMs: null })).toEqual({ method: 'views.camera', params: { camera: 'main' } });
    expect(callOf('console_restore', { to: 3 })).toEqual({ method: 'console.restore', params: { to: 3 } });

    // A tool's call carries it to the console beside the parameters.
    await answerTo({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'views_camera', arguments: { site: 'bench-a', camera: 'main', orbit: 'overview', atMs: 1_760_000_005_000 } } }, call, server, METHODS);
    expect(asked.at(-1)).toEqual({ method: 'views.camera', params: { camera: 'main', orbit: 'overview' }, site: 'bench-a', atMs: 1_760_000_005_000 });
    await answerTo({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'layout_remove', arguments: { panel: 'signals' } } }, call, server, METHODS);
    expect(asked.at(-1)).toEqual({ method: 'layout.remove', params: { panel: 'signals' } });
    // What is waiting is read as any answer is: the words first, then the rest with when the answer is.
    const held = toolResult({
      ok: true,
      result: { waiting: { atMs: 1_760_000_005_000, method: 'views.camera', site: 'bench-a' }, words: 'Held: views.camera for bench-a will be made at 14:02:11, in 5.0 s.' },
      console: { nowMs: 1_760_000_000_000, change: 7, drawn: 7, waiting: 1 },
    });
    expect(held.isError).toBeUndefined();
    expect(held.content[0]!.text.split('\n\n')[0]).toBe('Held: views.camera for bench-a will be made at 14:02:11, in 5.0 s.');
    expect(JSON.parse(held.content[0]!.text.split('\n\n')[1]!)).toEqual({ waiting: { atMs: 1_760_000_005_000, method: 'views.camera', site: 'bench-a' }, console: { nowMs: 1_760_000_000_000, change: 7, drawn: 7, waiting: 1 } });
    // A client is told of it as it connects.
    expect(INSTRUCTIONS).toContain('`atMs`');
    expect(INSTRUCTIONS).toContain('At most 32 are held, 10 minutes ahead at most');
  });

  it('calls the method a tool names with the arguments it was given, and reads the result as a person would', async () => {
    const { call, asked } = consoleAnswering({ 'layout.get': { ok: true, result: { tree: { kind: 'bench' }, default: true, sketch: ['column', '  bench  [1000 × 800]'] } } });
    const callTool = (name: string, args: unknown = null) => answerTo({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name, arguments: args } }, call, server, METHODS) as Promise<{ result: ReturnType<typeof toolResult> }>;
    // The tree comes as the tool's one argument, wrapped so that it is an object, as MCP's arguments are.
    const set = await callTool('layout_set', { tree: { row: [{ kind: 'bench' }] } });
    expect(asked.at(-1)).toEqual({ method: 'layout.set', params: { row: [{ kind: 'bench' }] } });
    expect(set.result.isError).toBeUndefined();
    // A verb's arguments are the method's parameters as they were written; the site it is for comes out of them, to travel beside the rest.
    await callTool('layout_resize', { panel: 'bench', weight: 2 });
    expect(asked.at(-1)).toEqual({ method: 'layout.resize', params: { panel: 'bench', weight: 2 } });
    await callTool('layout_place', { site: 'bench-b-lan', kind: 'camera', key: 'Camera 1', beside: 'bench', besideSite: 'bench-a', side: 'right', weight: 0.5 });
    expect(asked.at(-1)).toEqual({ method: 'layout.place', params: { kind: 'camera', key: 'Camera 1', beside: 'bench', besideSite: 'bench-a', side: 'right', weight: 0.5 }, site: 'bench-b-lan' });
    await callTool('layout_swap', { panel: 'bench', with: 'signals', withSite: 'bench-b-lan' });
    expect(asked.at(-1)).toEqual({ method: 'layout.swap', params: { panel: 'bench', with: 'signals', withSite: 'bench-b-lan' } });
    await callTool('bench_set', { thing: 'bus:a|1', label: 'Left' });
    expect(asked.at(-1)).toEqual({ method: 'bench.set', params: { thing: 'bus:a|1', label: 'Left' } });
    // A verb that takes nothing but its site is called with no parameters.
    await callTool('bench_reset', { site: 'bench-b-lan' });
    expect(asked.at(-1)).toEqual({ method: 'bench.reset', params: null, site: 'bench-b-lan' });
    await callTool('bench_describe');
    expect(asked.at(-1)).toEqual({ method: 'bench.describe', params: null });
    // The site a call is for comes out of the arguments, to travel beside the rest; alone, it leaves no parameters.
    await callTool('bench_describe', { site: 'bench-b-lan' });
    expect(asked.at(-1)).toEqual({ method: 'bench.describe', params: null, site: 'bench-b-lan' });
    // Going back takes the number of a change, and it travels as it was given: it is about no one site.
    await callTool('console_restore', { to: 3 });
    expect(asked.at(-1)).toEqual({ method: 'console.restore', params: { to: 3 } });
    await callTool('bench_set', { site: 'bench-b-lan', thing: 'bus:a|1', label: 'Right' });
    expect(asked.at(-1)).toEqual({ method: 'bench.set', params: { thing: 'bus:a|1', label: 'Right' }, site: 'bench-b-lan' });
    await callTool('bench_paint', { site: 'bench-b-lan', thing: 'Left', link: 'wrist', part: 'servos', baseColor: '#111111', roughness: 0.4 });
    expect(asked.at(-1)).toEqual({ method: 'bench.paint', params: { thing: 'Left', link: 'wrist', part: 'servos', baseColor: '#111111', roughness: 0.4 }, site: 'bench-b-lan' });
    // A tool over several sites carries their ids in its parameters, like any other parameter.
    await callTool('sites_seek', { toMs: 1_760_000_000_000, sites: ['bench-a', 'bench-b-lan'] });
    expect(asked.at(-1)).toEqual({ method: 'sites.seek', params: { toMs: 1_760_000_000_000, sites: ['bench-a', 'bench-b-lan'] } });
    await callTool('sites_live');
    expect(asked.at(-1)).toEqual({ method: 'sites.live', params: null });
    // A station is attached by the address alone; a site to remove travels beside the call, as a bench call's site does.
    await callTool('sites_add', { address: 'robot.local:8889' });
    expect(asked.at(-1)).toEqual({ method: 'sites.add', params: { address: 'robot.local:8889' } });
    await callTool('sites_remove', { site: 'bench-a' });
    expect(asked.at(-1)).toEqual({ method: 'sites.remove', params: null, site: 'bench-a' });
    // The servo tools take the site out of their arguments too, and keep the bus and motor as parameters.
    await callTool('servos_list', { site: 'bench-a' });
    expect(asked.at(-1)).toEqual({ method: 'servos.list', params: null, site: 'bench-a' });
    await callTool('servos_move', { site: 'bench-a', bus: 'SER', motor: 1, by: 10 });
    expect(asked.at(-1)).toEqual({ method: 'servos.move', params: { bus: 'SER', motor: 1, by: 10 }, site: 'bench-a' });
    await callTool('servos_release', { site: 'bench-a', bus: 'SER' });
    expect(asked.at(-1)).toEqual({ method: 'servos.release', params: { bus: 'SER' }, site: 'bench-a' });
    // A robot and a joint by their names, and a step in degrees, travel as they were written: the console finds what they name.
    await callTool('servos_move', { site: 'bench-a', robot: 'Lamp', joint: 'shoulder', byDeg: 5 });
    expect(asked.at(-1)).toEqual({ method: 'servos.move', params: { robot: 'Lamp', joint: 'shoulder', byDeg: 5 }, site: 'bench-a' });
    // The lamp tools take the site out too; the lamp and what its light is to be travel as parameters.
    await callTool('lamps_list', { site: 'bench-a' });
    expect(asked.at(-1)).toEqual({ method: 'lamps.list', params: null, site: 'bench-a' });
    await callTool('lamps_light', { site: 'bench-a', lamp: '192.0.2.10', mode: 'off' });
    expect(asked.at(-1)).toEqual({ method: 'lamps.light', params: { lamp: '192.0.2.10', mode: 'off' }, site: 'bench-a' });
    await callTool('cameras_list', { site: 'bench-a', camera: 'Camera 1' });
    expect(asked.at(-1)).toEqual({ method: 'cameras.list', params: { camera: 'Camera 1' }, site: 'bench-a' });
    await callTool('cameras_format', { site: 'bench-a', camera: 'Camera 1', format: 'none' });
    expect(asked.at(-1)).toEqual({ method: 'cameras.format', params: { camera: 'Camera 1', format: 'none' }, site: 'bench-a' });
    // The view tools take the site out too; the camera and view travel as parameters.
    await callTool('views_list', { site: 'bench-a' });
    expect(asked.at(-1)).toEqual({ method: 'views.list', params: null, site: 'bench-a' });
    await callTool('views_camera', { site: 'bench-a', camera: 'close', orbit: { preset: 'close' } });
    expect(asked.at(-1)).toEqual({ method: 'views.camera', params: { camera: 'close', orbit: { preset: 'close' } }, site: 'bench-a' });
    await callTool('views_view', { site: 'bench-a', view: 'default', camera: 'close' });
    expect(asked.at(-1)).toEqual({ method: 'views.view', params: { view: 'default', camera: 'close' }, site: 'bench-a' });
    await callTool('views_remove', { site: 'bench-a', camera: 'close' });
    expect(asked.at(-1)).toEqual({ method: 'views.remove', params: { camera: 'close' }, site: 'bench-a' });
    await callTool('views_visibility', { site: 'bench-a', view: 'default', samples: 8 });
    expect(asked.at(-1)).toEqual({ method: 'views.visibility', params: { view: 'default', samples: 8 }, site: 'bench-a' });
    // The signal tools take the site out too; the signals and the stretch travel as parameters.
    await callTool('signals_history', { site: 'bench-a', signal: { robot: 'bus:a|1', joint: 3 }, fromFrame: 10, toFrame: 20 });
    expect(asked.at(-1)).toEqual({ method: 'signals.history', params: { signal: { robot: 'bus:a|1', joint: 3 }, fromFrame: 10, toFrame: 20 }, site: 'bench-a' });
    await callTool('signals_pin', { site: 'bench-a', signals: ['system#cpu[0].usage'], only: true });
    expect(asked.at(-1)).toEqual({ method: 'signals.pin', params: { signals: ['system#cpu[0].usage'], only: true }, site: 'bench-a' });
    await callTool('signals_pin', { site: 'bench-a', robot: 'Lamp', joint: 'shoulder', field: 'current' });
    expect(asked.at(-1)).toEqual({ method: 'signals.pin', params: { robot: 'Lamp', joint: 'shoulder', field: 'current' }, site: 'bench-a' });
    // A read's narrowing travels as it was written, its site beside the rest: the console finds what it names, and says what is not there.
    await callTool('console_describe', { site: 'bench-a', robot: 'Lamp', detail: 'problems' });
    expect(asked.at(-1)).toEqual({ method: 'console.describe', params: { robot: 'Lamp', detail: 'problems' }, site: 'bench-a' });
    await callTool('servos_list', { site: 'bench-a', robot: 'Lamp', joint: 'shoulder', detail: 'full' });
    expect(asked.at(-1)).toEqual({ method: 'servos.list', params: { robot: 'Lamp', joint: 'shoulder', detail: 'full' }, site: 'bench-a' });
    await callTool('signals_history', { site: 'bench-a', robot: 'Lamp', joint: 'shoulder', ago: 20 });
    expect(asked.at(-1)).toEqual({ method: 'signals.history', params: { robot: 'Lamp', joint: 'shoulder', ago: 20 }, site: 'bench-a' });
    await callTool('layout_get', { site: 'bench-b-lan' });
    expect(asked.at(-1)).toEqual({ method: 'layout.get', params: null, site: 'bench-b-lan' });
    // A tool that is about no site leaves a "site" where it is, with the arguments: the console says it was not expected.
    await callTool('library_list', { site: 'bench-b-lan' });
    expect(asked.at(-1)).toEqual({ method: 'library.list', params: { site: 'bench-b-lan' } });
    // A site that is not text reaches the console as it was written, to be refused there in words.
    await callTool('bench_describe', { site: 4 });
    expect(asked.at(-1)).toEqual({ method: 'bench.describe', params: null, site: '4' });
    // A drawing comes first, as the words an agent reads, and the rest as JSON after it.
    const got = await callTool('layout_get');
    expect(got.result.content).toEqual([{ type: 'text', text: 'column\n  bench  [1000 × 800]\n\n{\n  "tree": {\n    "kind": "bench"\n  },\n  "default": true\n}' }]);
  });

  it('says with every answer when it is and what state it shows, and in words where the screen is behind the latest change', () => {
    const text = (answer: AgentAnswer): string => toolResult(answer).content[0]!.text;
    const shown = { nowMs: 1_760_000_000_000, change: 4, drawn: 4 };
    const behind = { nowMs: 1_760_000_000_000, change: 5, drawn: 4 };
    // In the JSON an agent reads, after whatever the answer says.
    expect(text({ ok: true, result: { site: 'bench-a', lanes: [] }, console: shown })).toBe(JSON.stringify({ site: 'bench-a', lanes: [], console: shown }, null, 2));
    expect(text({ ok: true, result: { words: 'One lane.', site: 'bench-a' }, console: shown })).toBe(`One lane.\n\n${JSON.stringify({ site: 'bench-a', console: shown }, null, 2)}`);
    // A change's receipt reads the same way: its sentence, then the receipt and the stamp, and nothing of the state after.
    const receipt = { change: 4, by: 'agent', atMs: 1_760_000_000_000, doneAtMs: 1_760_000_000_000, changed: [{ site: 'bench-a', robot: 'bus:5A00000001', said: 'label is now "Lamp"' }] };
    expect(text({ ok: true, result: { receipt, words: 'Change 4: bench-a, robot bus:5A00000001: label is now "Lamp".' }, console: shown })).toBe(
      `Change 4: bench-a, robot bus:5A00000001: label is now "Lamp".\n\n${JSON.stringify({ receipt, console: shown }, null, 2)}`,
    );
    // A list has no place for it: it follows the list.
    expect(text({ ok: true, result: [1, 2], console: shown })).toBe(`${JSON.stringify([1, 2], null, 2)}\n\n${JSON.stringify({ console: shown })}`);
    // A refusal the console gave carries it too; one the console never answered has none to carry.
    expect(toolResult({ ok: false, error: { message: 'nothing in the tree was changed', problems: ['no such panel'] }, console: shown })).toEqual({
      content: [{ type: 'text', text: `nothing in the tree was changed\n- no such panel\n${JSON.stringify({ console: shown })}` }],
      isError: true,
    });
    expect(text({ ok: false, error: { message: 'the console has no window' } })).toBe('the console has no window');
    // Behind the latest change, an answer without words of its own is told so first; a drawing, after it.
    expect(text({ ok: true, result: { site: 'bench-a' }, console: behind })).toBe(`The screen shows change 4: change 5 is not drawn yet.\n\n${JSON.stringify({ site: 'bench-a', console: behind }, null, 2)}`);
    expect(text({ ok: true, result: { sketch: ['bench  [10 × 10]'], default: true }, console: behind })).toBe(`bench  [10 × 10]\n\nThe screen shows change 4: change 5 is not drawn yet.\n\n${JSON.stringify({ default: true, console: behind }, null, 2)}`);
  });

  it('says what is wrong once: a line each in the words, and beside them what each is about', () => {
    // Catches every problem said twice, in the words and again in the JSON beside them: it doubled what the cheapest read costs.
    const text = (answer: AgentAnswer): string => toolResult(answer).content[0]!.text;
    const wrong = [
      { site: 'bench-a', robot: 'Lamp', joint: 'shoulder', said: "Lamp's shoulder: motor 12 has status 8; clear the fault before moving it" },
      { site: 'bench-a', said: 'the station is not connected (reconnecting)' },
    ];
    const words = `What is wrong on the console:\n- ${wrong[0]!.said}\n- ${wrong[1]!.said}`;
    expect(text({ ok: true, result: { words, wrong } })).toBe(`${words}\n\n${JSON.stringify({ wrong: [{ site: 'bench-a', robot: 'Lamp', joint: 'shoulder' }, { site: 'bench-a' }] }, null, 2)}`);
    expect(text({ ok: true, result: { words: 'Nothing is wrong on the console.', wrong: [] } })).toBe('Nothing is wrong on the console.\n\n{\n  "wrong": []\n}');
    // An answer with no words of its own has nowhere else to say them, and keeps each whole.
    expect(text({ ok: true, result: { wrong } })).toBe(JSON.stringify({ wrong }, null, 2));
  });

  it('has a method that refuses as the tool error, in words, so that an agent reads why and goes on', async () => {
    const { call } = consoleAnswering({ 'layout.resize': { ok: false, error: { message: 'nothing in the tree was changed', problems: ['nothing on the screen is camera camera:9'] } } });
    const said = (await answerTo({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'layout_resize', arguments: { panel: 'camera camera:9', weight: 2 } } }, call, server, METHODS)) as { result: ReturnType<typeof toolResult> };
    expect(said.result).toEqual({ content: [{ type: 'text', text: 'nothing in the tree was changed\n- nothing on the screen is camera camera:9' }], isError: true });
  });

  it('says a tool the console has no more as wrong parameters, with the verbs that took its place', async () => {
    // Catches an agent that learned the console before its tools were verbs, left with "there is no tool" and a list to guess from.
    const { call, asked } = consoleAnswering();
    const gone = async (name: string, args: unknown) =>
      (await answerTo({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name, arguments: args } }, call, server, METHODS)) as { error: { code: number; message: string; data: { available: string[] } } };
    const edits = await gone('layout_apply', { edits: [{ op: 'remove', kind: 'signals' }] });
    expect(edits.error).toMatchObject({
      code: -32602,
      message: 'there is no tool "layout_apply" any more: the tree is changed a verb a call, with layout_place, layout_move, layout_swap, layout_remove, layout_resize, layout_options and layout_replace, and whole with layout_set',
    });
    expect(edits.error.data.available).toContain('layout_place');
    expect(edits.error.data.available).not.toContain('layout_apply');
    expect((await gone('bench_apply', { operations: [{ op: 'reset' }] })).error).toMatchObject({
      code: -32602,
      message: 'there is no tool "bench_apply" any more: a bench is changed a verb a call, with bench_place, bench_set, bench_paint, bench_remove, bench_link, bench_unlink and bench_reset',
    });
    expect((await gone('bench_orbit', { preset: 'overview' })).error).toMatchObject({
      code: -32602,
      message: 'there is no tool "bench_orbit" any more: a camera is given its orbit with views_camera, which takes the camera of the site\'s first bench view where it names none',
    });
    // The console was asked nothing by any of them.
    expect(asked).toEqual([]);
  });

  it('says a tool that is not there as wrong parameters, with the ones there are', async () => {
    const { call, asked } = consoleAnswering();
    const said = (await answerTo({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'station_fly' } }, call, server, METHODS)) as { error: { code: number; message: string; data: { available: string[] } } };
    expect(said.error.code).toBe(-32602);
    expect(said.error.message).toBe('there is no tool "station_fly"');
    expect(said.error.data.available).toContain('layout_place');
    expect((await answerTo({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: {} }, call, server, METHODS)) as { error: { code: number } }).toMatchObject({ error: { code: -32602 } });
    expect((await answerTo({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'layout_set', arguments: {} } }, call, server, METHODS)) as { error: { code: number; message: string } }).toMatchObject({ error: { code: -32602, message: expect.stringContaining('layout_set') } });
    // The console was asked nothing by any of them.
    expect(asked).toEqual([]);
  });

  it('gives a picture of the screen as a tool, taken by the console and asked for only in size and format', async () => {
    const { call, asked } = consoleAnswering();
    const taken: { scale: number; format: string }[] = [];
    const capture: Capture = async (askedFor) => {
      taken.push(askedFor);
      return { data: Buffer.from('a picture').toString('base64'), mimeType: askedFor.format === 'jpeg' ? 'image/jpeg' : 'image/png', width: 1616 * askedFor.scale, height: 1016 * askedFor.scale };
    };
    const withScreen = { ...server, capture };
    const shot = (args: unknown = undefined) => answerTo({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'screenshot', ...(args === undefined ? {} : { arguments: args }) } }, call, withScreen, METHODS) as Promise<{ result: { content: unknown[]; isError?: boolean } }>;
    // The window's own size and a png, where nothing is asked for.
    expect((await shot()).result).toEqual({ content: [{ type: 'text', text: "The console's window as it is now, 1616 × 1016 pixels: its own size." }, { type: 'image', data: Buffer.from('a picture').toString('base64'), mimeType: 'image/png' }] });
    expect(taken).toEqual([{ scale: 1, format: 'png' }]);
    expect((await shot({ scale: 0.5, format: 'jpeg' })).result).toEqual({ content: [{ type: 'text', text: "The console's window as it is now, 808 × 508 pixels: smaller than its own size." }, { type: 'image', data: Buffer.from('a picture').toString('base64'), mimeType: 'image/jpeg' }] });
    expect(taken.at(-1)).toEqual({ scale: 0.5, format: 'jpeg' });
    expect((await shot({ scale: 2 })).result.content[0]).toMatchObject({ text: expect.stringContaining('larger than its own size') });
    // The picture is taken where the window is, not asked of the page; the page is asked only which change is its latest, and to settle first.
    expect(asked).toEqual([1, 2, 3].flatMap(() => [{ method: 'agent.describe', params: null }, { method: 'console.wait', params: { timeout: 3 } }]));
    // Taken at once where asked not to wait: the console is asked only what its screen shows, which every answer says.
    expect((await shot({ settle: false })).result.content[0]).toMatchObject({ text: "The console's window as it is now, 1616 × 1016 pixels: its own size." });
    expect(asked.slice(6)).toEqual([{ method: 'agent.describe', params: null }]);

    // What is asked for wrongly is the protocol's error, said so that an agent corrects it; and nothing is taken for it.
    const wrong = async (args: unknown, message: string) => {
      const said = (await answerTo({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'screenshot', arguments: args } }, call, withScreen, METHODS)) as { error: { code: number; message: string } };
      expect(said, JSON.stringify(args)).toEqual({ jsonrpc: '2.0', id: 11, error: { code: -32602, message: expect.stringContaining(message) } });
    };
    await wrong({ scale: 0 }, '"scale" is a number from 0.25 to 2');
    await wrong({ scale: 'big' }, '"scale" is a number from 0.25 to 2');
    await wrong({ format: 'gif' }, '"format" is "png" or "jpeg"');
    await wrong({ rect: { x: 0, y: 0 } }, 'not "rect"');
    await wrong({ settle: 'yes' }, '"settle" is true or false');
    expect(taken).toHaveLength(4);

    // A screen that had not settled in time is pictured all the same, with what was still moving said beside it.
    const moving = consoleAnswering({ 'console.wait': { ok: true, result: { done: false, change: 41, waitedMs: 3000, doneAtMs: null, still: ['bench-a view default: robot r still arriving'] } } });
    const unsettled = (await answerTo({ jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'screenshot' } }, moving.call, withScreen, METHODS)) as { result: { content: { text?: string }[] } };
    expect(unsettled.result.content[0]!.text).toBe("The console's window as it is now, 1616 × 1016 pixels: its own size. The screen had not settled after 3 s; still on its way: bench-a view default: robot r still arriving.");

    // The caption says which change the picture shows and when its frame was drawn, as the console said in answering.
    const at = new Date(2026, 0, 5, 14, 2, 43).getTime();
    const shown = consoleAnswering({ 'console.wait': { ok: true, result: { done: true, change: 41, waitedMs: 40, doneAtMs: null, still: [], frameAtMs: at }, console: { nowMs: at + 20, change: 41, drawn: 41 } } });
    const captioned = (await answerTo({ jsonrpc: '2.0', id: 15, method: 'tools/call', params: { name: 'screenshot' } }, shown.call, withScreen, METHODS)) as { result: { content: { text?: string }[] } };
    expect(captioned.result.content[0]!.text).toBe("The console's window as it is now, 1616 × 1016 pixels: its own size. It shows change 41, frame drawn at 14:02:43.");
    // A screen that has not drawn the latest change gives a picture that is behind it, and the caption says so plainly.
    const behind = consoleAnswering({
      'console.wait': { ok: true, result: { done: false, change: 41, waitedMs: 3000, doneAtMs: null, still: ['the latest change is not yet sent to be drawn'], frameAtMs: at - 60_000 }, console: { nowMs: at, change: 41, drawn: 38 } },
      'agent.describe': { ok: true, result: [], console: { nowMs: at, change: 41, drawn: 38 } },
    });
    const stale = (await answerTo({ jsonrpc: '2.0', id: 16, method: 'tools/call', params: { name: 'screenshot' } }, behind.call, withScreen, METHODS)) as { result: { content: { text?: string }[] } };
    expect(stale.result.content[0]!.text).toBe(
      "The console's window as it is now, 1616 × 1016 pixels: its own size. It shows change 38, frame drawn at 14:01:43: the picture is behind the latest change, 41, which is not drawn yet. The screen had not settled after 3 s; still on its way: the latest change is not yet sent to be drawn.",
    );
    // It waited for the latest change by its number: a wait that names none waits for the changes held for a later moment too, and a picture is of the screen as it is.
    expect(behind.asked.at(-1)).toEqual({ method: 'console.wait', params: { change: 41, timeout: 3 } });
    // What is held is not in the picture, and the caption says so.
    expect(pictureSaid({ stamp: { nowMs: at, change: 41, drawn: 41, waiting: 1 } })).toBe(' It shows change 41, taken at 14:02:43. One change is held for a later moment, and not in it.');
    expect(pictureSaid({ stamp: { nowMs: at, change: 41, drawn: 41, waiting: 3 }, frameAtMs: at })).toBe(' It shows change 41, frame drawn at 14:02:43. 3 changes are held for a later moment, and not in it.');
    // Taken at once, it says when it was taken: nobody was asked when the frame was drawn.
    const atOnce = (await answerTo({ jsonrpc: '2.0', id: 17, method: 'tools/call', params: { name: 'screenshot', arguments: { settle: false } } }, behind.call, withScreen, METHODS)) as { result: { content: { text?: string }[] } };
    expect(atOnce.result.content[0]!.text).toBe("The console's window as it is now, 1616 × 1016 pixels: its own size. It shows change 38, taken at 14:02:43: the picture is behind the latest change, 41, which is not drawn yet.");

    // A window that cannot give a picture says so as the tool's error: an agent reads why and goes on.
    const broken = (await answerTo({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'screenshot' } }, call, { ...server, capture: async () => { throw new Error('the window did not give a picture in time'); } }, METHODS)) as { result: ReturnType<typeof toolResult> };
    expect(broken.result).toEqual({ content: [{ type: 'text', text: 'the window did not give a picture in time' }], isError: true });
    const windowless = (await answerTo({ jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'screenshot' } }, call, server, METHODS)) as { result: ReturnType<typeof toolResult> };
    expect(windowless.result).toEqual({ content: [{ type: 'text', text: 'the console cannot take a picture: it has no window' }], isError: true });
    // The server says what it is, and nothing of how it takes a picture: that is not a thing to send.
    const hello = (await answerTo({ jsonrpc: '2.0', id: 14, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, call, withScreen, METHODS)) as { result: { serverInfo: unknown } };
    expect(JSON.parse(JSON.stringify(hello.result.serverInfo))).toEqual(server);
  });

  it('has the screen as a thing to read, as the picture the tool takes at the window\'s own size', async () => {
    const { call, asked } = consoleAnswering();
    const taken: unknown[] = [];
    const capture: Capture = async (askedFor) => {
      taken.push(askedFor);
      return { data: Buffer.from('the screen').toString('base64'), mimeType: 'image/png', width: 1616, height: 1016 };
    };
    const screen = (await answerTo({ jsonrpc: '2.0', id: 7, method: 'resources/read', params: { uri: 'cockpit://screen' } }, call, { ...server, capture }, METHODS)) as { result: { contents: unknown[] } };
    expect(screen.result).toEqual({ contents: [{ uri: 'cockpit://screen', mimeType: 'image/png', blob: Buffer.from('the screen').toString('base64') }] });
    expect(taken).toEqual([{ scale: 1, format: 'png' }]);
    // Read without a window that can give it, the picture cannot be had: said as the server's error, for there is no picture to describe.
    const windowless = (await answerTo({ jsonrpc: '2.0', id: 7, method: 'resources/read', params: { uri: 'cockpit://screen' } }, call, server, METHODS)) as { error: { code: number; message: string } };
    expect(windowless).toEqual({ jsonrpc: '2.0', id: 7, error: { code: -32603, message: 'the console cannot take a picture: it has no window' } });
    expect(asked).toEqual([]);
  });

  it('gives a picture of one panel, cropped to the rectangle the page says it has, with the panel and the site said', async () => {
    const lamp = { site: 'bench-a', panel: 'servo-panel bus:5A00000001', kind: 'servo-panel', key: 'bus:5A00000001', title: 'Lamp', rect: { x: 10, y: 20, w: 300, h: 200 } };
    const { call, asked } = consoleAnswering({ 'screen.panel': { ok: true, result: lamp } });
    const taken: { scale: number; format: string; rect?: { x: number; y: number; w: number; h: number } }[] = [];
    const capture: Capture = async (askedFor) => {
      taken.push(askedFor);
      return { data: Buffer.from('a panel').toString('base64'), mimeType: askedFor.format === 'jpeg' ? 'image/jpeg' : 'image/png', width: 300 * askedFor.scale, height: 200 * askedFor.scale };
    };
    const withScreen = { ...server, capture };
    const shot = (args: unknown, page = call) => answerTo({ jsonrpc: '2.0', id: 30, method: 'tools/call', params: { name: 'screenshot', arguments: args } }, page, withScreen, METHODS) as Promise<{ result: { content: { text?: string }[]; isError?: boolean } }>;

    // The page is asked which panel that is and where the screen has it, after the wait; the picture is the window's, cropped to it.
    expect((await shot({ panel: 'Lamp' })).result).toEqual({
      content: [
        { type: 'text', text: "The panel servo-panel bus:5A00000001 (Lamp) of bench-a as it is now, cropped from the console's window, 300 × 200 pixels: its own size." },
        { type: 'image', data: Buffer.from('a panel').toString('base64'), mimeType: 'image/png' },
      ],
    });
    expect(asked).toEqual([
      { method: 'agent.describe', params: null },
      { method: 'console.wait', params: { timeout: 3 } },
      { method: 'screen.panel', params: { panel: 'Lamp', scale: 1, format: 'png' } },
    ]);
    expect(taken).toEqual([{ scale: 1, format: 'png', rect: { x: 10, y: 20, w: 300, h: 200 } }]);
    // The site travels beside what is asked, as it does for every call about one site; the size and the format are the picture's.
    expect((await shot({ site: 'bench-a', panel: ' servo-panel bus:5A00000001 ', scale: 0.5, format: 'jpeg', settle: false })).result).toEqual({
      content: [
        { type: 'text', text: "The panel servo-panel bus:5A00000001 (Lamp) of bench-a as it is now, cropped from the console's window, 150 × 100 pixels: smaller than its own size." },
        { type: 'image', data: Buffer.from('a panel').toString('base64'), mimeType: 'image/jpeg' },
      ],
    });
    expect(asked.slice(3)).toEqual([
      { method: 'agent.describe', params: null },
      { method: 'screen.panel', params: { panel: 'servo-panel bus:5A00000001', scale: 0.5, format: 'jpeg' }, site: 'bench-a' },
    ]);
    expect(taken.at(-1)).toEqual({ scale: 0.5, format: 'jpeg', rect: { x: 10, y: 20, w: 300, h: 200 } });
    // A panel that shows no title is said by what it is called alone: a bench view is one.
    const view = consoleAnswering({ 'screen.panel': { ok: true, result: { site: 'bench-a', panel: 'bench close', kind: 'bench', key: 'close', rect: { x: 0, y: 0, w: 300, h: 200 } } } });
    expect((await shot({ panel: 'bench close' }, view.call)).result.content[0]!.text).toBe("The panel bench close of bench-a as it is now, cropped from the console's window, 300 × 200 pixels: its own size.");

    // What is asked for wrongly is the protocol's error, said so that an agent corrects it; the page is asked nothing and nothing is taken.
    const before = { asked: asked.length, taken: taken.length };
    const wrong = async (args: unknown, message: string) => {
      const said = (await answerTo({ jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'screenshot', arguments: args } }, call, withScreen, METHODS)) as { error: { code: number; message: string } };
      expect(said, JSON.stringify(args)).toEqual({ jsonrpc: '2.0', id: 31, error: { code: -32602, message: expect.stringContaining(message) } });
    };
    await wrong({ panel: '' }, '"panel" is the one panel to picture');
    await wrong({ panel: 7 }, '"panel" is the one panel to picture');
    // A panel is a name: not a kind and a key apart, and not a rectangle.
    await wrong({ panel: { kind: 'camera', key: 'camera:top' } }, 'by its kind and its key ("bench", "bench close", "camera camera:top")');
    await wrong({ panel: 'bench', site: 3 }, '"site" is the id of the site the panel is in');
    await wrong({ site: 'bench-a' }, '"site" is the site of the panel a picture is of, and goes with "panel"');
    await wrong({ panel: 'bench', view: 'close' }, '"screenshot" takes site, panel, scale, format and settle; not "view"');
    await wrong({ panel: 'bench', scale: 3 }, "the picture's size as a multiple of the window's own, or of the panel's");
    expect({ asked: asked.length, taken: taken.length }).toEqual(before);

    // What the page refuses is the tool's error, in the page's words, and no picture is taken: a name that fits no panel
    // is answered with what the panels are called, and a panel with nothing to picture with why.
    for (const message of [
      'there is no panel "close" on site bench-a; its panels are bench, bench close, camera camera:top (Top camera), signals, timeline',
      'the panel timeline of bench-a shows nothing: the site has no recording to show yet',
      'the panel bench of bench-a has no rectangle on the screen yet: no scene has placed it; wait for the console to draw it',
    ]) {
      const refusing = consoleAnswering({ 'screen.panel': { ok: false, error: { message } } });
      // oxlint-disable-next-line no-await-in-loop
      expect((await shot({ panel: 'close' }, refusing.call)).result, message).toEqual({ content: [{ type: 'text', text: message }], isError: true });
    }
    expect(taken).toHaveLength(before.taken);
    const windowless = (await answerTo({ jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 'screenshot', arguments: { panel: 'bench' } } }, call, server, METHODS)) as { result: unknown };
    expect(windowless.result).toEqual({ content: [{ type: 'text', text: 'the console cannot take a picture: it has no window' }], isError: true });
    const broken = (await answerTo({ jsonrpc: '2.0', id: 33, method: 'tools/call', params: { name: 'screenshot', arguments: { panel: 'bench' } } }, call, { ...server, capture: async () => { throw new Error('the window gave an empty picture'); } }, METHODS)) as { result: unknown };
    expect(broken.result).toEqual({ content: [{ type: 'text', text: 'the window gave an empty picture' }], isError: true });

    // The caption says which change the panel's picture shows: what the page said with the panel's rectangle, the answer
    // nearest the picture; and what was still on its way where the wait ran out.
    const at = new Date(2026, 0, 5, 14, 2, 43).getTime();
    const stamped = consoleAnswering({
      'console.wait': { ok: true, result: { done: false, change: 7, waitedMs: 3000, doneAtMs: null, still: ['a change still gliding'], frameAtMs: at }, console: { nowMs: at, change: 7, drawn: 6 } },
      'screen.panel': { ok: true, result: lamp, console: { nowMs: at + 30, change: 7, drawn: 7 } },
    });
    expect((await shot({ panel: 'Lamp' }, stamped.call)).result.content[0]!.text).toBe(
      "The panel servo-panel bus:5A00000001 (Lamp) of bench-a as it is now, cropped from the console's window, 300 × 200 pixels: its own size. It shows change 7, frame drawn at 14:02:43. The screen had not settled after 3 s; still on its way: a change still gliding.",
    );

    // What the main process asks the page is no tool: named as one, it is refused as any name that is none.
    const noTool = (await answerTo({ jsonrpc: '2.0', id: 34, method: 'tools/call', params: { name: 'screen_panel', arguments: { panel: 'bench' } } }, call, withScreen, METHODS)) as { error: { code: number; message: string } };
    expect(noTool.error).toMatchObject({ code: -32602, message: 'there is no tool "screen_panel"' });
    // Nor is there a tool for one view's picture any more, under its old name: the tools there are are listed, `screenshot` among them.
    const noView = (await answerTo({ jsonrpc: '2.0', id: 35, method: 'tools/call', params: { name: 'view_snapshot', arguments: { view: 'close' } } }, call, withScreen, METHODS)) as { error: { code: number; message: string; data: { available: string[] } } };
    expect(noView.error).toMatchObject({ code: -32602, message: 'there is no tool "view_snapshot"' });
    expect(noView.error.data.available).toContain('screenshot');
  });

  it('gives a station camera\'s panel as the frame it is showing, at the frame\'s own size, and says what the frame is', async () => {
    const at = new Date(2026, 0, 5, 14, 2, 43).getTime();
    const data = Buffer.from('a frame').toString('base64');
    const top = {
      site: 'bench-a',
      panel: 'camera camera:top',
      kind: 'camera',
      key: 'camera:top',
      title: 'Top camera',
      // The panel is a small rectangle of the screen; the picture is not of it.
      rect: { x: 10, y: 20, w: 176, h: 180 },
      frame: { data, mimeType: 'image/png', width: 1280, height: 720, frameWidth: 1280, frameHeight: 720, stream: 'video', atMs: at - 1000 + 0.4, recorded: false },
    };
    const heat = {
      site: 'bench-a',
      panel: 'thermal camera:heat',
      kind: 'thermal',
      key: 'camera:heat',
      title: 'Heat',
      rect: { x: 200, y: 20, w: 176, h: 180 },
      frame: { data, mimeType: 'image/jpeg', width: 128, height: 96, frameWidth: 256, frameHeight: 192, stream: 'thermal', atMs: at - 60_000, recorded: true, celsius: { least: 16.8, most: 58.9, centre: 19.5 } },
    };
    const taken: unknown[] = [];
    const capture: Capture = async (askedFor) => {
      taken.push(askedFor);
      return { data: 'the window', mimeType: 'image/png', width: 1, height: 1 };
    };
    const shot = (args: unknown, answers: Record<string, AgentAnswer>) => {
      const page = consoleAnswering(answers);
      return { asked: page.asked, said: answerTo({ jsonrpc: '2.0', id: 40, method: 'tools/call', params: { name: 'screenshot', arguments: args } }, page.call, { ...server, capture }, METHODS) as Promise<{ result: { content: { type: string; text?: string; data?: string; mimeType?: string }[]; isError?: boolean } }> };
    };

    // The picture is the frame the page handed back, as it is: the window is not pictured, and nothing is cropped or scaled here.
    const live = shot({ panel: 'Top camera' }, { 'screen.panel': { ok: true, result: top, console: { nowMs: at, change: 7, drawn: 7 } } });
    expect((await live.said).result).toEqual({
      content: [
        {
          type: 'text',
          text: `The panel camera camera:top (Top camera) of bench-a: the camera's own frame as the panel shows it, and not the screen, 1280 × 720 pixels: the frame's own size. It is live: the newest frame the camera's stream gave, from 14:02:42 by the station's clock (${at - 1000} ms). It shows change 7, taken at 14:02:43.`,
        },
        { type: 'image', data, mimeType: 'image/png' },
      ],
    });
    expect(taken).toEqual([]);
    // The size and the format asked for go to the page, which has the frame: they are the frame's to take.
    expect(live.asked).toEqual([
      { method: 'agent.describe', params: null },
      { method: 'console.wait', params: { timeout: 3 } },
      { method: 'screen.panel', params: { panel: 'Top camera', scale: 1, format: 'png' } },
    ]);

    // A thermal camera's, smaller and as a JPEG, held at a recorded frame while the timeline is paused: said so, with the
    // moment of that frame; and what was still on its way where the wait ran out, and that the screen is behind.
    const held = shot(
      { site: 'bench-a', panel: 'thermal', scale: 0.5, format: 'jpeg' },
      {
        'console.wait': { ok: true, result: { done: false, change: 9, waitedMs: 3000, doneAtMs: null, still: ['a change still gliding'], frameAtMs: at - 5 }, console: { nowMs: at, change: 9, drawn: 8 } },
        'screen.panel': { ok: true, result: heat, console: { nowMs: at, change: 9, drawn: 8 } },
      },
    );
    expect((await held.said).result).toEqual({
      content: [
        {
          type: 'text',
          text: `The panel thermal camera:heat (Heat) of bench-a: the thermal camera's own frame as the panel draws it, in its palette, and not the screen, 128 × 96 pixels: smaller than the frame's own 256 × 192. It is the frame recorded at the moment the timeline is paused on, from 14:01:43 by the station's clock (${at - 60_000} ms). It measures 16.8 to 58.9 °C, centre 19.5 °C. It shows change 8, taken at 14:02:43: the picture is behind the latest change, 9, which is not drawn yet. The screen had not settled after 3 s; still on its way: a change still gliding.`,
        },
        { type: 'image', data, mimeType: 'image/jpeg' },
      ],
    });
    expect(held.asked.at(-1)).toEqual({ method: 'screen.panel', params: { panel: 'thermal', scale: 0.5, format: 'jpeg' }, site: 'bench-a' });
    // A thermal camera that is not calibrated says plainly that its picture gives no temperatures.
    const raw = shot({ panel: 'Heat', settle: false }, { 'screen.panel': { ok: true, result: { ...heat, frame: { ...heat.frame, celsius: null } } } });
    expect((await raw.said).result.content[0]!.text).toContain(`(${at - 60_000} ms). It measures no temperatures: not calibrated.`);

    // A frame whose entry carried no moment says so; one asked larger says how it stands to the frame's own size.
    const unstamped = shot({ panel: 'Top camera', scale: 2 }, { 'screen.panel': { ok: true, result: { ...top, frame: { ...top.frame, width: 2560, height: 1440, atMs: null } } } });
    expect((await unstamped.said).result.content[0]!.text).toBe(
      "The panel camera camera:top (Top camera) of bench-a: the camera's own frame as the panel shows it, and not the screen, 2560 × 1440 pixels: larger than the frame's own 1280 × 720. It is live: the newest frame the camera's stream gave; the stream gave no moment for it.",
    );
    // A camera that has shown no frame is the tool's error, in the page's words: no picture, and not the window's in its place.
    const none = shot({ panel: 'Top camera' }, { 'screen.panel': { ok: false, error: { message: 'the panel camera camera:top (Top camera) of bench-a has no frame to picture: the camera has shown no frame yet; its stream is connecting' } } });
    expect((await none.said).result).toEqual({ content: [{ type: 'text', text: 'the panel camera camera:top (Top camera) of bench-a has no frame to picture: the camera has shown no frame yet; its stream is connecting' }], isError: true });
    expect(taken).toEqual([]);
  });

  it('has the layout, the bench and the console as things to read before an agent changes anything', async () => {
    const { call, asked } = consoleAnswering({ 'layout.get': { ok: true, result: { sketch: ['column', '  bench  [1000 × 800]'], default: true } }, 'bench.describe': { ok: true, result: { words: 'The station has 1 bus.', robots: [] } } });
    const listed = (await answerTo({ jsonrpc: '2.0', id: 7, method: 'resources/list' }, call, server, METHODS)) as { result: { resources: Array<{ uri: string; name: string; mimeType: string; description?: string }> } };
    expect(listed.result.resources.map((resource) => [resource.uri, resource.name, resource.mimeType])).toEqual([
      ['cockpit://screen', 'Screen', 'image/png'],
      ['cockpit://layout', 'Layout', 'text/plain'],
      ['cockpit://library', 'Library', 'application/json'],
      ['cockpit://bench', 'Bench', 'text/plain'],
      ['cockpit://console', 'Console', 'application/json'],
    ]);
    expect(listed.result.resources.every((resource) => resource.description !== undefined)).toBe(true);
    const layout = (await answerTo({ jsonrpc: '2.0', id: 8, method: 'resources/read', params: { uri: 'cockpit://layout' } }, call, server, METHODS)) as { result: { contents: { uri: string; text: string; mimeType: string }[] } };
    expect(layout.result.contents).toEqual([{ uri: 'cockpit://layout', mimeType: 'text/plain', text: 'column\n  bench  [1000 × 800]\n\n{\n  "default": true\n}' }]);
    const bench = (await answerTo({ jsonrpc: '2.0', id: 8, method: 'resources/read', params: { uri: 'cockpit://bench' } }, call, server, METHODS)) as { result: { contents: { text: string }[] } };
    expect(bench.result.contents[0]!.text).toBe('The station has 1 bus.\n\n{\n  "robots": []\n}');
    await answerTo({ jsonrpc: '2.0', id: 8, method: 'resources/read', params: { uri: 'cockpit://library' } }, call, server, METHODS);
    // The console is asked which sites it shows, so that the bench of each can be told; one is told as it is.
    expect(asked.map((one) => one.method)).toEqual(['layout.get', 'bench.describe', 'console.describe', 'library.list']);
    // A resource is the whole of what it names, as it was before a read answered a summary; which sites there are, the summary says.
    expect(asked.map((one) => one.params)).toEqual([{ detail: 'full' }, { detail: 'full' }, null, { detail: 'full' }]);
    await answerTo({ jsonrpc: '2.0', id: 8, method: 'resources/read', params: { uri: 'cockpit://console' } }, call, server, METHODS);
    expect(asked.at(-1)).toEqual({ method: 'console.describe', params: { detail: 'full' } });
    const missing = (await answerTo({ jsonrpc: '2.0', id: 9, method: 'resources/read', params: { uri: 'cockpit://nowhere' } }, call, server, METHODS)) as { error: { code: number; data: { available: string[] } } };
    expect(missing.error.data.available).toEqual(resourcesOf().map((resource) => resource.uri));
  });

  it('tells the bench of every site where the console shows several, each asked for by its id', async () => {
    const said = { words: 'The station has 1 bus.', robots: [] as unknown[] };
    const { call, asked } = consoleAnswering({
      'console.describe': { ok: true, result: { sites: [{ id: 'bench-a', label: 'bench-a.lan' }, { id: 'bench-b-lan', label: 'bench-b.lan' }] } },
      'bench.describe': { ok: true, result: said },
    });
    const read = (await answerTo({ jsonrpc: '2.0', id: 8, method: 'resources/read', params: { uri: 'cockpit://bench' } }, call, server, METHODS)) as { result: { contents: { text: string }[] } };
    expect(asked.filter((one) => one.method === 'bench.describe')).toEqual([
      { method: 'bench.describe', params: { detail: 'full' } },
      { method: 'bench.describe', params: { detail: 'full' }, site: 'bench-b-lan' },
    ]);
    expect(read.result.contents[0]!.text).toBe('{\n  "sites": [\n    {\n      "id": "bench-a",\n      "label": "bench-a.lan",\n      "bench": {\n        "words": "The station has 1 bus.",\n        "robots": []\n      }\n    },\n    {\n      "id": "bench-b-lan",\n      "label": "bench-b.lan",\n      "bench": {\n        "words": "The station has 1 bus.",\n        "robots": []\n      }\n    }\n  ]\n}');
  });

  it('answers nothing to a notification, an error to what is not a message or not a method, and keeps the id of what it answers', async () => {
    const { call, asked } = consoleAnswering();
    const quiet = await Promise.all([{ jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1, reason: 'x' } }].map((notification) => answerTo(notification, call, server, METHODS)));
    expect(quiet).toEqual([null, null]);
    expect(asked).toEqual([]);
    const unknown = (await answerTo({ jsonrpc: '2.0', id: 'a', method: 'resources/subscribe' }, call, server, METHODS)) as { error: { code: number; message: string } };
    expect(unknown).toMatchObject({ jsonrpc: '2.0', id: 'a', error: { code: -32601, message: 'there is no method "resources/subscribe"' } });
    const notObject = (await answerTo('initialize', call, server, METHODS)) as { error: { code: number; message: string } };
    expect(notObject).toEqual({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'a message is an object' } });
    const wrongVersion = (await answerTo({ jsonrpc: '1.0', id: 7, method: 'ping' }, call, server, METHODS)) as { id: unknown; error: { code: number } };
    expect(wrongVersion).toMatchObject({ id: 7, error: { code: -32600, message: '"jsonrpc" is "2.0"' } });
    expect(readMessage({ jsonrpc: '2.0', id: { an: 'object' }, method: 'ping' }).wrong).toBe('"id" is text, a number or null');
    // A null id is a request with no id to answer to, as the protocol has it; it is answered with null.
    expect(readMessage({ jsonrpc: '2.0', id: null, method: 'ping' }).request).toEqual({ jsonrpc: '2.0', id: null, method: 'ping' });
    expect(parseError('Unexpected token')).toEqual({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'the body is not JSON: Unexpected token' } });
  });

  it('answers an array of messages in order, each by its id, and with nothing where nothing in it asks', async () => {
    const { call } = consoleAnswering();
    const answers = await answerAll([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 2, method: 'no/such' }, 'nothing'], call, server, METHODS);
    expect(answers!.map(id)).toEqual([1, 2, null]);
    expect(answers!.map((answer) => ('error' in answer ? answer.error.code : 'result' in answer ? 'ok' : '?'))).toEqual(['ok', -32601, -32600]);
    expect(await answerAll([{ jsonrpc: '2.0', method: 'notifications/initialized' }], call, server, METHODS)).toBeNull();
    expect(await answerAll([], call, server, METHODS)).toMatchObject([{ error: { code: -32600 } }]);
    expect((await answerAll({ jsonrpc: '2.0', id: 9, method: 'ping' }, call, server, METHODS))!.map(id)).toEqual([9]);
  });
});

describe('the link as an HTTP endpoint', () => {
  const profiles: string[] = [];
  const profile = (): string => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cockpit-link-'));
    profiles.push(dir);
    return dir;
  };
  const links: Awaited<ReturnType<typeof startAgentLink>>[] = [];
  const start = async (userData: string, port?: number, answers: Record<string, AgentAnswer> = {}, waitMs = 0, capture?: Capture) => {
    const { call, asked } = consoleAnswering(answers);
    const link = await startAgentLink({ userData, call, port, server, portWaitMs: waitMs, capture });
    links.push(link);
    // With what the console was asked, in its order.
    return Object.assign(link, { asked });
  };
  const post = (url: string, body: string, headers: Record<string, string> = {}) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });

  it('keeps its token from one start to the next, where only its user may read it, and writes what a client needs', async () => {
    const userData = profile();
    const first = await start(userData, 0);
    const kept = readFileSync(tokenFile(userData), 'utf8').trim();
    expect(kept).toBe(first.token);
    // Windows has no such mode bits: there the profile folder is the user's own.
    if (process.platform !== 'win32') {
      expect(statSync(tokenFile(userData)).mode & 0o077).toBe(0);
      expect(statSync(agentFile(userData)).mode & 0o077).toBe(0);
    }
    expect(JSON.parse(readFileSync(agentFile(userData), 'utf8'))).toEqual({ url: first.url, token: first.token, guide: first.guide, start: first.start, mcp: first.mcp });
    expect(first.start).toBe(`${first.url}/mcp.md`);
    expect(first.mcp).toMatchObject({ type: 'http', url: `${first.url}/mcp`, headers: { Authorization: `Bearer ${first.token}` } });
    expect(first.guide).toBe(`${first.url}/agent/${first.token}`);
    first.close();
    // Another run: the same token, so a client's configuration stays true; the address too where the port was said.
    const again = await start(userData, first.port);
    expect(again.token).toBe(first.token);
    expect(again.url).toBe(first.url);
    again.close();
    expect(agentFile(userData).startsWith(userData)).toBe(true);
    // Written afresh at every start, and taken away at every close: what is left behind opens nothing while nothing listens.
    expect(() => statSync(agentFile(userData))).toThrow();
    expect(readFileSync(tokenFile(userData), 'utf8').trim()).toBe(kept);
  });

  it('serves the guide to whoever holds the token, in the path or the header, and to no one else', async () => {
    const link = await start(profile(), 0);
    const guide = await fetch(link.guide);
    expect(guide.status).toBe(200);
    expect(guide.headers.get('content-type')).toContain('text/markdown');
    expect(guide.headers.get('cache-control')).toBe('no-store');
    const text = await guide.text();
    // The page says what the console is, how to connect, and what the methods are.
    expect(text).toContain('# NormaCore Cockpit: an agent guide');
    expect(text).toContain(link.mcp.url);
    expect(text).toContain(`Bearer ${link.token}`);
    expect(text).toContain('sites_add');
    expect(text).toContain('sites_remove');
    expect(text).toContain('console_describe');
    expect(text).toContain('cockpit://screen');
    expect(text).toContain('mcp-remote');
    expect(text).toContain('servos_list');
    expect(text).toContain('servos_move');
    expect(text).toContain('servos_pose');
    expect(text).toContain('servos_release');
    expect(text).toContain('Moving servos');
    expect(text).toContain('goal write also enables torque');
    expect(text).toContain('views_list');
    expect(text).toContain('views_camera');
    expect(text).toContain('views_view');
    expect(text).toContain('views_visibility');
    expect(text).toContain('## Finding when something happened');
    expect(text).toContain('### `signals_history`');
    expect(text).toContain('### `signals_pin`');
    // How to land changes on a beat: when a call says its change is to be made, and what is never set for later.
    expect(text).toContain('## Landing changes on a beat');
    expect(text).toContain('"atMs": 1760000005000');
    expect(text).toContain('At most 32 changes are held, each at most 10 minutes ahead');
    expect(text).toContain('Motion is never set for a later moment');
    // The tree and the bench are changed a verb a call: each verb has its heading, the guide shows each at work, and no tool
    // that is gone is named as one to call.
    expect(text).toContain('## Arranging the screen');
    for (const verb of ['layout_place', 'layout_move', 'layout_swap', 'layout_remove', 'layout_resize', 'layout_options', 'layout_replace', 'bench_place', 'bench_set', 'bench_paint', 'bench_remove', 'bench_link', 'bench_unlink', 'bench_reset']) {
      expect(text, verb).toContain(`### \`${verb}\``);
      expect(text.split('## Methods')[0], verb).toContain(`\`${verb}\``);
    }
    expect(text).toContain('{"name":"bench_paint","arguments":{"thing":"Left arm","link":"gripper","part":"body","baseColor":"#ffffff"}}');
    // A part is painted a call, by a material's fields: nowhere is a part an argument with its material inside.
    expect(text).not.toMatch(/"(body|servos|plate)":/);
    expect(text).not.toMatch(/layout_apply|bench_apply|bench_orbit|"op":|"operations"/);
    // The same page at /agent for a client that has the token in the header.
    const header = await fetch(`${link.url}/agent`, { headers: { authorization: `Bearer ${link.token}` } });
    expect(header.status).toBe(200);
    expect(await header.text()).toBe(text);
    // Nothing without the token, and nothing to a page in a browser, even with it.
    expect((await fetch(`${link.url}/agent`)).status).toBe(404);
    expect((await fetch(`${link.url}/agent/${'0'.repeat(48)}`)).status).toBe(404);
    expect((await fetch(link.guide, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    expect((await fetch(link.guide, { method: 'POST' })).status).toBe(405);
  });

  it('serves the guide without the key to anything on this machine, and says where the key is kept', async () => {
    const userData = profile();
    const link = await start(userData, 0);
    const keyless = await fetch(link.start);
    expect(keyless.status).toBe(200);
    expect(keyless.headers.get('content-type')).toContain('text/markdown');
    expect(keyless.headers.get('cache-control')).toBe('no-store');
    const text = await keyless.text();
    // The same guide, but the key is nowhere in it: only the file it is kept in, and where it goes.
    expect(text).toContain('# NormaCore Cockpit: an agent guide');
    expect(text).toContain('sites_add');
    expect(text).toContain(link.mcp.url);
    expect(text).not.toContain(link.token);
    expect(text).toContain('This page holds no key');
    expect(text).toContain(asWritten(agentFile(userData)));
    expect(text).toContain('Authorization: Bearer <token>');
    expect(text).toContain(`claude mcp add --transport http station-cockpit ${link.mcp.url}`);
    // The page with the key says how to add it too, and is a key.
    const keyed = await (await fetch(link.guide)).text();
    expect(keyed).toContain(`claude mcp add --transport http station-cockpit ${link.mcp.url} --header "Authorization: Bearer ${link.token}"`);
    expect(keyed).toContain('## This page is a key');
    // Read with GET, never by a page in a browser, and never by a name that is not this machine's: a page that made its own name
    // point here would send its name as the host.
    expect((await fetch(link.start, { method: 'POST' })).status).toBe(405);
    expect((await fetch(link.start, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    const byName = (host: string): Promise<number> =>
      new Promise((resolve, reject) => {
        const asked = httpRequest(link.start, { headers: { host } }, (answer) => {
          answer.resume();
          resolve(answer.statusCode ?? 0);
        });
        asked.on('error', reject);
        asked.end();
      });
    expect(await byName(`evil.example:${link.port}`)).toBe(403);
    expect(await byName(`localhost:${link.port}`)).toBe(200);
    // Nothing else is answered without the token.
    expect((await fetch(`${link.url}/mcp.md/`)).status).toBe(404);
  });

  it('writes a path under the home folder as a person does, naming no user', () => {
    const home = path.join(path.sep, 'home', 'someone');
    const file = path.join(home, 'Library', 'Application Support', 'NormaCore Cockpit', 'agent.json');
    expect(asWritten(file, home)).toBe('~/Library/Application Support/NormaCore Cockpit/agent.json');
    expect(asWritten(path.join(`${home}2`, 'agent.json'), home)).toBe(path.join(`${home}2`, 'agent.json'));
    expect(asWritten(file, '')).toBe(file);
  });

  it('stands on the port it is given, and on any free one where that is taken for good', async () => {
    const taken = await start(profile(), 0);
    const other = await start(profile(), taken.port);
    expect(taken.port).not.toBe(DEFAULT_PORT);
    expect(other.port).not.toBe(taken.port);
    expect(other.port).toBeGreaterThan(0);
    expect(DEFAULT_PORT).toBe(47632);
  });

  it('waits for its port where it is taken as it starts, and takes it when it is let go', async () => {
    // Catches a console started the moment the last one closed standing on another port, and so out of reach of a client's configuration.
    const held = createServer();
    await new Promise<void>((resolve) => held.listen(0, '127.0.0.1', resolve));
    const address = held.address();
    if (address === null || typeof address === 'string') {
      throw new Error('no port');
    }
    // Let go of it a moment into the wait.
    setTimeout(() => held.close(), 400).unref();
    const link = await start(profile(), address.port, {}, 3_000);
    expect(link.port).toBe(address.port);
  });

  it('speaks MCP to whoever holds the token, and nothing to anyone else', async () => {
    const link = await start(profile(), 0, { 'layout.get': { ok: true, result: { sketch: ['bench'], default: true } }, 'layout.resize': { ok: false, error: { message: 'nothing in the tree was changed', problems: ['nothing on the screen is camera camera:9'] } } });
    const { url, token } = link;
    const auth = { authorization: `Bearer ${token}` };
    const rpc = async (body: string, headers: Record<string, string> = {}) => {
      const response = await post(`${url}/mcp`, body, { ...auth, ...headers });
      const text = await response.text();
      return { status: response.status, type: response.headers.get('content-type'), body: text === '' ? null : JSON.parse(text) };
    };

    // Without the token there is nothing here at all; a page in a browser is refused, and the body it could post unnoticed.
    expect((await fetch(`${url}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(404);
    expect((await rpc('{}', { authorization: 'Bearer ' + '0'.repeat(48) })).status).toBe(404);
    expect((await rpc('{}', { origin: 'https://evil.example' })).status).toBe(403);
    expect((await rpc('{}', { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await fetch(`${url}/mcp`, { headers: auth })).status).toBe(405);
    expect((await fetch(`${url}/mcp`, { method: 'DELETE', headers: auth })).status).toBe(405);

    // The handshake: initialize answered with JSON, the notification with nothing to write back.
    const hello = await rpc(JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } }), { 'mcp-protocol-version': '2025-06-18' });
    expect(hello).toMatchObject({ status: 200, type: 'application/json; charset=utf-8', body: { jsonrpc: '2.0', id: 0, result: { protocolVersion: '2025-06-18', serverInfo: server } } });
    expect(await rpc(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))).toMatchObject({ status: 202, body: null });
    // A version this server does not speak is not answered, as the transport says.
    expect((await rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }), { 'mcp-protocol-version': '1999-01-01' })).status).toBe(400);
    const tools = await rpc(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }));
    expect(tools.body.result.tools.map((tool: { name: string }) => tool.name)).toContain('layout_resize');
    const refused = await rpc(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'layout_resize', arguments: { panel: 'camera camera:9', weight: 2 } } }));
    expect(refused.body).toMatchObject({ id: 3, result: { isError: true, content: [{ type: 'text', text: 'nothing in the tree was changed\n- nothing on the screen is camera camera:9' }] } });
    // What is not JSON, and an array of messages, answered as one.
    expect((await rpc('{')).body).toMatchObject({ error: { code: -32700 } });
    const batch = await rpc(JSON.stringify([{ jsonrpc: '2.0', id: 4, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }]));
    expect(batch.body).toEqual([{ jsonrpc: '2.0', id: 4, result: {} }]);
    // A client may send its messages as events.
    const events = await fetch(`${url}/mcp`, { method: 'POST', headers: { ...auth, 'content-type': 'text/event-stream' }, body: 'event: message\ndata: {"jsonrpc":"2.0","id":5,"method":"ping"}\n\n' });
    expect(await events.json()).toEqual({ jsonrpc: '2.0', id: 5, result: {} });

    // The other two ways in are as they were.
    const answer = await post(`${url}/rpc`, JSON.stringify({ method: 'layout.get', params: null }), auth);
    expect(await answer.json()).toMatchObject({ ok: true, result: { default: true } });
    // A call on /rpc says the site it is for and when its change is to be made beside its parameters, and both reach the console so.
    const timed = await post(`${url}/rpc`, JSON.stringify({ method: 'views.camera', params: { camera: 'main', orbit: 'overview' }, site: 'bench-a', atMs: 1_760_000_005_000 }), auth);
    expect(await timed.json()).toEqual({ ok: true, result: { method: 'views.camera', params: { camera: 'main', orbit: 'overview' } } });
    expect(link.asked.at(-1)).toEqual({ method: 'views.camera', params: { camera: 'main', orbit: 'overview' }, site: 'bench-a', atMs: 1_760_000_005_000 });
    // As it was written; and written as null, or not at all, it is not said.
    await post(`${url}/rpc`, JSON.stringify({ method: 'views.camera', params: null, atMs: 'soon' }), auth);
    expect(link.asked.at(-1)).toEqual({ method: 'views.camera', params: null, atMs: 'soon' });
    await post(`${url}/rpc`, JSON.stringify({ method: 'views.camera', params: null, atMs: null }), auth);
    expect(link.asked.at(-1)).toEqual({ method: 'views.camera', params: null });
    // Over MCP it is an argument of the tool, and reaches the console the same way.
    await rpc(JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'layout_reset', arguments: { atMs: 1_760_000_005_000 } } }));
    expect(link.asked.at(-1)).toEqual({ method: 'layout.reset', params: {}, atMs: 1_760_000_005_000 });
    // What is no call says what a call is.
    expect(await (await post(`${url}/rpc`, JSON.stringify({ params: null }), auth)).json()).toEqual({ ok: false, error: { message: 'a call is { "method": "...", "params": ..., "site"?: "...", "atMs"?: a moment on the console\'s clock }' } });
    const stream = await fetch(`${url}/events`, { headers: auth });
    expect(stream.headers.get('content-type')).toContain('text/event-stream');
    await stream.body!.cancel();
  });

  it('names who calls, by what an MCP client says in initialize, the header on /rpc, or the user agent', async () => {
    const told: unknown[] = [];
    const { call } = consoleAnswering();
    let release = (): void => {};
    const slow = async (method: string, params: unknown, site?: string, atMs?: unknown): Promise<AgentAnswer> => {
      if (method === 'servos.pose') {
        await new Promise<void>((done) => (release = done));
      }
      return call(method, params, site, atMs);
    };
    const link = await startAgentLink({ userData: profile(), call: slow, port: 0, server, portWaitMs: 0, onCallers: (callers) => told.push(callers) });
    links.push(link);
    const auth = { authorization: `Bearer ${link.token}` };
    // The name an MCP client gives comes back as a session id, which names its later requests.
    const hello = await post(`${link.url}/mcp`, JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2' } } }), auth);
    const session = hello.headers.get('mcp-session-id');
    expect(session).toMatch(/^[0-9a-f]{32}$/);
    expect(link.callers()).toEqual([{ name: 'claude-code', lastMs: expect.any(Number), calling: [] }]);
    // While a call is answered its caller is calling it, by the tool's name.
    const moving = post(`${link.url}/mcp`, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'servos_pose', arguments: { robot: 'Lamp', poses: [] } } }), { ...auth, 'mcp-session-id': session! });
    await vi.waitFor(() => expect(link.callers()[0]).toMatchObject({ name: 'claude-code', calling: ['servos_pose'] }));
    release();
    await moving;
    expect(link.callers()[0]).toMatchObject({ name: 'claude-code', calling: [] });
    // An id the link does not know, or none, is answered all the same, and named by its user agent.
    const stranger = await post(`${link.url}/mcp`, JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }), { ...auth, 'mcp-session-id': 'f'.repeat(32), 'user-agent': 'some-client/1.0' });
    expect(stranger.status).toBe(200);
    expect(stranger.headers.get('mcp-session-id')).toBeNull();
    // On /rpc a caller names itself in a header.
    await post(`${link.url}/rpc`, JSON.stringify({ method: 'layout.get', params: null }), { ...auth, 'x-cockpit-caller': 'agent.mjs' });
    expect(link.callers().map((one) => one.name).sort()).toEqual(['agent.mjs', 'claude-code', 'some-client']);
    // Whoever listens is told each time.
    expect(told.length).toBeGreaterThanOrEqual(5);
  });

  it('carries a picture of the screen to whoever holds the token, and says where there is none to carry', async () => {
    const link = await start(profile(), 0, {}, 0, async (asked) => ({ data: Buffer.from('a picture').toString('base64'), mimeType: asked.format === 'jpeg' ? 'image/jpeg' : 'image/png', width: 808, height: 508 }));
    const call = (arguments_: unknown) => post(`${link.url}/mcp`, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'screenshot', arguments: arguments_ } }), { authorization: `Bearer ${link.token}` });
    expect(await (await call({ scale: 0.5, format: 'jpeg' })).json()).toEqual({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: "The console's window as it is now, 808 × 508 pixels: smaller than its own size." }, { type: 'image', data: Buffer.from('a picture').toString('base64'), mimeType: 'image/jpeg' }] } });
    const screen = await post(`${link.url}/mcp`, JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'resources/read', params: { uri: 'cockpit://screen' } }), { authorization: `Bearer ${link.token}` });
    expect(await screen.json()).toEqual({ jsonrpc: '2.0', id: 2, result: { contents: [{ uri: 'cockpit://screen', mimeType: 'image/png', blob: Buffer.from('a picture').toString('base64') }] } });
    // What the main process asks the page before a picture of one panel is no method of the link's: named there, it is
    // refused as any name that is none, and never carried to the console, which would answer it.
    const internal = await (await post(`${link.url}/rpc`, JSON.stringify({ method: 'screen.panel', params: { panel: 'bench' } }), { authorization: `Bearer ${link.token}` })).json();
    expect(internal).toEqual({ ok: false, error: { message: expect.stringMatching(/^there is no method "screen\.panel"; the methods are agent\.describe, /) } });
    expect(Object.keys(METHODS)).not.toContain('screen.panel');
    // A console that cannot take a picture is not a different server: it says so, the one time it is asked.
    const bare = await start(profile(), 0);
    expect(await (await post(`${bare.url}/mcp`, JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'screenshot' } }), { authorization: `Bearer ${bare.token}` })).json()).toMatchObject({ result: { isError: true, content: [{ type: 'text', text: 'the console cannot take a picture: it has no window' }] } });
    expect((await (await post(`${bare.url}/mcp`, JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list' }), { authorization: `Bearer ${bare.token}` })).json()).result.tools).toContainEqual(expect.objectContaining({ name: 'screenshot' }));
  });

  it('waits for a servo move as long as the motion guard may take, and for anything else the usual time', () => {
    expect(answerMsOf('servos.list')).toBe(ANSWER_MS);
    expect(answerMsOf('no.such')).toBe(ANSWER_MS);
    // A chain of 12 poses may take some 125 s at worst: 2 s to arm, 8 s for each pose and each of 3 nudges, 1.5 s to hold.
    expect(answerMsOf('servos.pose')).toBeGreaterThanOrEqual(2_000 + (12 + 3) * 8_000 + 1_500);
    // One move: 2 s to arm, 8 s to settle with its nudges, 1.5 s to hold, and its stop.
    expect(answerMsOf('servos.move')).toBeGreaterThan(ANSWER_MS);
    // A format command waits 12 s for the camera's queue, after reading the station's cameras.
    expect(answerMsOf('cameras.format')).toBeGreaterThanOrEqual(12_000 + 10_000);
    // A restore answers at once: what it set gliding is waited for with console.wait.
    expect(answerMsOf('console.restore', { to: 0 })).toBe(ANSWER_MS);
    // A wait is given the time it was asked to last and the time to say how it ended, and never less than any other call.
    expect(answerMsOf('console.wait')).toBe(ANSWER_MS);
    expect(answerMsOf('console.wait', { timeout: 5 })).toBe(ANSWER_MS);
    expect(answerMsOf('console.wait', { timeout: 20 })).toBe(20_000 + WAIT_MARGIN_MS);
    expect(answerMsOf('console.wait', { timeout: 30 })).toBe(30_000 + WAIT_MARGIN_MS);
    // Two minutes is the longest wait: a beat held 40 s ahead is waited for in one call.
    expect(answerMsOf('console.wait', { timeout: 120 })).toBe(120_000 + WAIT_MARGIN_MS);
    // A timeout the console refuses is refused at once, so nothing more is given than the longest wait there is.
    expect(answerMsOf('console.wait', { timeout: 500 })).toBe(120_000 + WAIT_MARGIN_MS);
    expect(answerMsOf('console.wait', { timeout: 'long' })).toBe(ANSWER_MS);
    expect(mcpAnswerMs({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'console_wait', arguments: { timeout: 20 } } })).toBe(20_000 + WAIT_MARGIN_MS);
    expect(mcpAnswerMs([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'console_wait', arguments: { timeout: 30 } } }])).toBe(30_000 + WAIT_MARGIN_MS);
    const pose = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'servos_pose', arguments: { site: 'bench-a', bus: '5A', poses: [{ 1: 2048 }] } } };
    expect(mcpAnswerMs(pose)).toBe(answerMsOf('servos.pose'));
    expect(mcpAnswerMs([{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'servos_list', arguments: {} } }, pose])).toBe(answerMsOf('servos.pose'));
    expect(mcpAnswerMs({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'servos_list', arguments: {} } })).toBe(ANSWER_MS);
    expect(mcpAnswerMs({ jsonrpc: '2.0', id: 1, method: 'ping' })).toBe(ANSWER_MS);
    expect(mcpAnswerMs({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'no_such' } })).toBe(ANSWER_MS);
    expect(mcpAnswerMs('nothing')).toBe(ANSWER_MS);
    expect(mcpAnswerMs(null)).toBe(ANSWER_MS);
  });

  it('gives back a token that was kept for it, and makes one where none was', async () => {
    const userData = profile();
    writeFileSync(tokenFile(userData), `${'a'.repeat(48)}\n`, { mode: 0o600 });
    expect((await start(userData, 0)).token).toBe('a'.repeat(48));
    const fresh = profile();
    writeFileSync(path.join(fresh, 'agent.token'), 'not a token');
    expect((await start(fresh, 0)).token).toMatch(/^[0-9a-f]{48}$/);
  });

  // The bug it guards: every call had 15 s at the link, a wait could be asked to last 30, and one that had not finished
  // by 15 s was answered by the link as late (over MCP, an HTTP 500) in place of what was still on its way.
  it('lets a wait longer than any other call may take run out, and carries its own answer of what is still on its way', async () => {
    const stuck: AgentAnswer = {
      ok: true,
      result: { done: false, change: 41, waitedMs: 20_000, still: ['bench-a view default: robot r still arriving'], doneAtMs: null, words: 'Change 41 is not done after 20.0 s; still on its way: bench-a view default: robot r still arriving.' },
      console: { nowMs: 1_760_000_020_000, change: 41, drawn: 41 },
    };
    // A console whose screen never comes to rest: it answers the wait when the time asked for has run out, and not before.
    let arrived: () => void = () => {};
    const call = (method: string, params: unknown): Promise<AgentAnswer> =>
      new Promise((resolve) => {
        const seconds = (params as { timeout?: number } | null)?.timeout ?? 5;
        setTimeout(() => resolve(method === 'console.wait' ? stuck : { ok: false, error: { message: `not asked for in this test: ${method}` } }), seconds * 1000);
        arrived();
      });
    const link = await startAgentLink({ userData: profile(), call, port: 0, server, portWaitMs: 0 });
    links.push(link);
    const auth = { authorization: `Bearer ${link.token}` };
    // Only the waiting is on a clock moved by hand: the sockets run as they do.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      /** The response to one request, once the console has been asked and twenty seconds have gone by. */
      const after20s = async (url: string, body: unknown): Promise<Response> => {
        const asked = new Promise<void>((resolve) => {
          arrived = resolve;
        });
        const response = post(url, JSON.stringify(body), auth);
        await asked;
        await vi.advanceTimersByTimeAsync(20_000);
        return response;
      };
      const plain = await after20s(`${link.url}/rpc`, { method: 'console.wait', params: { timeout: 20 } });
      expect(plain.status).toBe(200);
      expect(await plain.json()).toEqual(stuck);

      const tool = await after20s(`${link.url}/mcp`, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'console_wait', arguments: { timeout: 20 } } });
      expect(tool.status).toBe(200);
      const said = (await tool.json()) as { result: { isError?: boolean; content: { text: string }[] } };
      expect(said.result.isError).toBeUndefined();
      expect(said.result.content[0]!.text).toContain('Change 41 is not done after 20.0 s; still on its way: bench-a view default: robot r still arriving.');
      expect(said.result.content[0]!.text).toContain('"done": false');
    } finally {
      vi.useRealTimers();
    }
  });

  // The bug it guards: a call the console could not carry was never answered over /rpc, and the agent's request hung.
  it('answers a call the console could not carry, in the words it failed with', async () => {
    const call = (): Promise<AgentAnswer> => Promise.reject(new Error('the window went away before the call reached it'));
    const link = await startAgentLink({ userData: profile(), call, port: 0, server, portWaitMs: 0 });
    links.push(link);
    const answer = await post(`${link.url}/rpc`, JSON.stringify({ method: 'console.describe' }), { authorization: `Bearer ${link.token}` });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ ok: false, error: { message: 'the window went away before the call reached it' } });
  });

  // After each test the servers are closed and the profiles taken away: a link left open keeps the process up.
  afterEach(() => {
    for (const link of links.splice(0)) {
      link.close();
    }
    for (const dir of profiles.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
