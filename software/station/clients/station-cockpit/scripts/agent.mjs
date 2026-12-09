#!/usr/bin/env node
// Calls the console's agent link from a terminal: for a person, a script, or an agent whose client has not been
// given the console's MCP server. Every method is also an MCP tool; `mcp-config` prints a client's configuration for it.
//
//   node scripts/agent.mjs agent.describe
//   node scripts/agent.mjs console.describe                  # a few lines a site, and what is wrong on the console
//   node scripts/agent.mjs console.describe '{"detail":"problems"}'   # only what is wrong, or that nothing is
//   node scripts/agent.mjs console.describe '{"detail":"full"}'       # everything, as every read answers it in full
//   node scripts/agent.mjs bench.describe --site bench-b-lan       # another site's bench than the first: where each thing is
//   node scripts/agent.mjs bench.describe '{"robot":"Lamp","detail":"full"}'   # one robot whole, with where each of its links is and which way its axes point
//   node scripts/agent.mjs layout.resize '{"panel":"bench","weight":2}'                 # a panel by its name, as screenshot takes it
//   node scripts/agent.mjs layout.place '{"kind":"camera","key":"Camera 1","beside":"bench","side":"right"}'
//   node scripts/agent.mjs bench.set '{"thing":"bus:5A00000001","label":"Lamp"}'       # what a thing of the bench is called
//   node scripts/agent.mjs bench.place '{"thing":"Lamp","at":{"x":0,"y":0,"z":-0.3}}'   # where it stands, said whole
//   node scripts/agent.mjs views.camera '{"orbit":{"points":["overhead","front"],"dwell":4}}'   # the first bench view's camera
//   node scripts/agent.mjs --site bench-a views.list
//   node scripts/agent.mjs --site bench-a views.camera '{"camera":"hero","shot":{"shot":"arc","arc":180}}'
//   node scripts/agent.mjs --site bench-a views.visibility '{"view":"default","samples":16}'
//   node scripts/agent.mjs --site bench-a servos.list            # a line a joint: its name, ticks, degrees by the description, free or holding, which way more ticks move it on the bench
//   node scripts/agent.mjs --site bench-a servos.list '{"robot":"Lamp","joint":"shoulder"}'   # one joint's servo, and what is wrong with it
//   node scripts/agent.mjs --site bench-a signals.history '{"robot":"Lamp","joint":"shoulder","ago":20}'   # what the joint did in the last 20 s, in ticks and degrees
//   node scripts/agent.mjs --site bench-a servos.move '{"robot":"Lamp","joint":"shoulder","byDeg":5}'   # a robot by its label, a joint by its name
//   node scripts/agent.mjs --site bench-a servos.pose '{"robot":"Lamp","posesDeg":[{"shoulder":72},{"shoulder":70}]}'   # a chain of poses in degrees by the description
//   node scripts/agent.mjs --site bench-a servos.pose '{"robot":"Lamp","stepsDeg":[{"shoulder":3},{"shoulder":0}]}'   # out 3 degrees from where it stands, and back
//   node scripts/agent.mjs --site bench-a signals.pin '{"robot":"Lamp","joint":"shoulder","field":"current"}'
//   node scripts/agent.mjs console.wait '{"change":41}'      # until that change is done; the latest where none is named
//   node scripts/agent.mjs console.changes '{"since":41}'    # what was changed after it, by whom, a line each
//   node scripts/agent.mjs console.restore '{"to":40}'       # the screen's arrangement back as it stood after that change; 0 for as found
//   node scripts/agent.mjs views.camera '{"orbit":"overhead"}' --in 20   # held, and made twenty seconds from now
//   node scripts/agent.mjs layout.reset --at 1760000005000   # held until that moment on the console's clock
//   node scripts/agent.mjs --events                      # what the link tells of, as it happens
//
// The console must be running. The link's address and token are read from agent.json in the console's
// user data: where COCKPIT_USER_DATA says, or where Electron keeps this app's.
//   --userData <dir>   another place to read agent.json from
//   --site <id>        the site a call about one is for; the first where none is named
//   --at <ms>          when a change is to be made: a moment on the console's clock, in milliseconds since the
//                      epoch, as "console.nowMs" in every answer gives it; the call is held until then
//   --in <seconds>     the same, said as seconds from now
//   --raw              the answer as it came, on one line, for a program to read
//   node scripts/agent.mjs mcp-config
//                      the console as an MCP server, as a client's configuration has it (ZCode, Claude
//                      Desktop, anything that speaks MCP over HTTP with a header for the token)
//   node scripts/agent.mjs screenshot [file] [--panel <name>] [--site <id>] [--scale 0.5] [--format jpeg]
//                      a picture of the console's window as it is now, through the MCP server (it is its
//                      `screenshot` tool): the whole window at its own size unless --scale says, as a png
//                      unless --format says; written to the file, cockpit-screen.png where none is named.
//                      With --panel, a picture of that one panel: named as the line drawing names it
//                      ("bench", "bench close", "camera camera:top"), by the title it shows, or by its kind
//                      where its site has one; in the site --site names, the first where none is named.
//                      A station camera's panel is pictured as the frame it shows, at the frame's own size.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const flags = new Set();
const rest = [];
const said = {};
// These take the word after them; every other flag stands on its own.
const withAWord = new Set(['--userData', '--scale', '--format', '--site', '--panel', '--at', '--in']);
for (let index = 0; index < args.length; index += 1) {
  if (withAWord.has(args[index])) {
    said[args[index]] = args[index + 1];
    index += 1;
  } else if (String(args[index]).startsWith('--')) {
    flags.add(args[index]);
  } else {
    rest.push(args[index]);
  }
}
const at = said['--userData'] ?? null;
const [method, paramsText] = rest;

const name = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).name;
const defaults = { darwin: path.join(os.homedir(), 'Library', 'Application Support', name), linux: path.join(os.homedir(), '.config', name), win32: path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), name) };
const userData = at ?? process.env.COCKPIT_USER_DATA ?? defaults[process.platform];
const file = path.join(userData, 'agent.json');

if (!fs.existsSync(file)) {
  console.error(`No agent link at ${file}.
The console has to be running, and not started with COCKPIT_AGENT=0; it writes its link's address and token there.
(Pass --userData <dir> where it keeps another profile.)`);
  process.exit(2);
}
const { url, token, mcp, guide, start } = JSON.parse(fs.readFileSync(file, 'utf8'));
// The link names its callers for the tray by this header; an MCP client is named by what it says in `initialize`.
const headers = { authorization: `Bearer ${token}`, 'x-cockpit-caller': 'agent.mjs' };

// The console as an MCP server, written as a client's configuration has it. It carries the token: it is
// printed for whoever runs this, to paste into a client, and by nothing else.
if (method === 'mcp-config') {
  const server = 'station-cockpit';
  const entry = { type: 'http', url: mcp.url, headers: mcp.headers };
  const startLine = typeof start === 'string' ? `\nFor a coding agent on this machine, this URL (it holds no key, and says where the key is kept):\n${start}\n` : '';
  const guideLine = typeof guide === 'string' ? `\nFor one on another machine, this URL (it carries the token):\n${guide}\n` : '';
  console.log(JSON.stringify({ mcpServers: { [server]: entry } }, null, 2));
  console.error(`
Claude Desktop, or an .agents/mcp.json: the "mcpServers" object above, as it is.
ZCode: the same entry under "mcp.servers" in ~/.zcode/cli/config.json (or Settings -> MCP):
    "mcp": { "servers": { "${server}": ${JSON.stringify(entry)} } }
A client that only speaks to a server over its input and output: npx -y mcp-remote ${mcp.url} --header "Authorization: ${mcp.headers.Authorization}"
The console is speaking at ${mcp.url} while it runs; the address and the token stay the same from one run to the next.${startLine}${guideLine}`);
  process.exit(0);
}

// The picture of the window, as the MCP server gives it to any client: two messages over HTTP, with no SDK.
if (method === 'screenshot') {
  const format = said['--format'] ?? 'png';
  if (!['png', 'jpeg'].includes(format)) {
    console.error('--format is png or jpeg.');
    process.exit(2);
  }
  const scale = Number(said['--scale'] ?? 1);
  const picture = paramsText ?? `cockpit-screen.${format === 'jpeg' ? 'jpg' : 'png'}`;
  const ask = async (message, protocol) => {
    const response = await fetch(mcp.url, { method: 'POST', headers: { ...headers, authorization: mcp.headers.Authorization, 'content-type': 'application/json', ...(protocol === null ? {} : { 'mcp-protocol-version': protocol }) }, body: JSON.stringify(message) });
    if (!response.ok) {
      throw new Error(`the MCP server answered ${response.status}`);
    }
    return response.json();
  };
  let answer;
  try {
    const hello = await ask({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'agent.mjs', version: '0' } } }, null);
    // The one panel to picture, and its site, where they are said: without a panel the picture is of the whole window, and
    // a site said without one is the server's to refuse, in its words.
    const panel = { ...(said['--panel'] === undefined ? {} : { panel: said['--panel'] }), ...(said['--site'] === undefined ? {} : { site: said['--site'] }) };
    answer = await ask({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'screenshot', arguments: { ...panel, scale, format } } }, hello.result.protocolVersion);
  } catch (error) {
    console.error(`No picture from ${mcp.url}: is the console running, and of a version that has the screenshot tool? (${error.cause?.code ?? error.message})`);
    process.exit(2);
  }
  const result = answer.result ?? answer.error;
  const image = result?.content?.find((part) => part.type === 'image');
  if (answer.error || result.isError || !image) {
    console.error(`No picture: ${answer.error?.message ?? result?.content?.map((part) => part.text ?? '').join('; ') ?? 'nothing was answered'}`);
    process.exit(1);
  }
  const bytes = Buffer.from(image.data, 'base64');
  fs.writeFileSync(picture, bytes);
  console.log(`${result.content.find((part) => part.type === 'text')?.text ?? ''}  Written to ${path.resolve(picture)} (${Math.round(bytes.length / 1024)} KB, ${image.mimeType}).`);
  process.exit(0);
}

if (flags.has('--events')) {
  const response = await fetch(`${url}/events`, { headers });
  if (!response.ok) {
    console.error(`The link answered ${response.status}.`);
    process.exit(1);
  }
  console.log(`Waiting on ${url} for events. Ctrl-C to stop.`);
  const decoder = new TextDecoder();
  let buffer = '';
  // One line is read at a time: an event ends with an empty line.
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end = buffer.indexOf('\n\n');
    while (end !== -1) {
      const text = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.*)$/m.exec(text)?.[1] ?? 'event';
      const data = /^data: (.*)$/m.exec(text)?.[1] ?? '{}';
      console.log(`${new Date().toLocaleTimeString()}  ${event}  ${data}`);
      end = buffer.indexOf('\n\n');
    }
  }
  process.exit(0);
}

if (!method) {
  console.error('usage: agent.mjs <method> [params as JSON] [--site <id>] [--at <ms> | --in <seconds>] [--userData <dir>] [--raw]   |   agent.mjs --events   |   agent.mjs mcp-config   |   agent.mjs screenshot [file] [--panel <name>] [--site <id>] [--scale 0.5] [--format jpeg]');
  process.exit(2);
}
if (said['--at'] !== undefined && said['--in'] !== undefined) {
  console.error('--at and --in both say when: one of them.');
  process.exit(2);
}
if (said['--in'] !== undefined && !Number.isFinite(Number(said['--in']))) {
  console.error('--in is seconds from now, as a number.');
  process.exit(2);
}
// When the change is to be made, beside the parameters. A moment is sent as it was written, for the console to
// say what is wrong with it. Seconds from now are counted on this machine's clock, which is the console's: the
// link answers on this machine only.
const atMs = said['--at'] !== undefined ? (Number.isFinite(Number(said['--at'])) ? Number(said['--at']) : said['--at']) : said['--in'] !== undefined ? Date.now() + Number(said['--in']) * 1000 : undefined;
let params = null;
if (paramsText !== undefined) {
  try {
    params = JSON.parse(paramsText);
  } catch (error) {
    console.error(`The parameters are not JSON: ${error.message}`);
    process.exit(2);
  }
}

let response;
try {
  // The site a call about one is for travels beside the parameters; the console takes the first site's where none is named.
  const site = said['--site'];
  response = await fetch(`${url}/rpc`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ method, params, ...(site === undefined ? {} : { site }), ...(atMs === undefined ? {} : { atMs }) }) });
} catch (error) {
  console.error(`Nothing answered at ${url}: is the console running? (${error.cause?.code ?? error.message})`);
  process.exit(2);
}
const answer = await response.json();
if (flags.has('--raw')) {
  console.log(JSON.stringify(answer));
} else {
  // As an agent reads an answer over MCP: the tree's drawing or the words first, then the rest as JSON, and nothing said twice.
  // What is wrong is a line each in the words, so beside them each problem keeps only what it is about.
  const result = typeof answer.result === 'object' && answer.result !== null && !Array.isArray(answer.result) ? answer.result : {};
  const { sketch, words, ...others } = result;
  const first = [...(Array.isArray(sketch) ? [sketch.join('\n')] : []), ...(typeof words === 'string' ? [words] : [])];
  if (first.length === 0) {
    console.log(JSON.stringify(answer, null, 2));
  } else {
    const beside = typeof words === 'string' && Array.isArray(others.wrong) ? { ...others, wrong: others.wrong.map(({ said: _said, ...about }) => about) } : others;
    console.log(`${first.join('\n\n')}\n\n${JSON.stringify({ ...answer, result: beside }, null, 2)}`);
  }
  for (const problem of answer.error?.problems ?? result.problems ?? result.warnings ?? []) {
    console.log(`! ${problem}`);
  }
}
process.exit(answer.ok ? 0 : 1);
