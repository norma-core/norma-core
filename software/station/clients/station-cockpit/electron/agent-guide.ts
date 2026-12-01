/**
 * The page at `GET /agent/<token>`: what the console is, how to connect to
 * it, and what an agent may ask of it. It is written from the methods
 * themselves (`METHODS`) and from the MCP server's resources, so the page
 * says what the console says.
 *
 * The page carries the link's token: it is the key the person copied into
 * their agent's chat. The link serves it only on this machine, and only to a
 * request that holds the token.
 */
import { METHODS } from '../shared/agent-methods';
import { INSTRUCTIONS, resourcesOf } from './mcp';

export interface GuideInput {
  /** The link's address, without a path: `http://127.0.0.1:47632`. */
  url: string;
  token: string;
  /** What the console calls itself, as the MCP server says it. */
  server?: { name: string; version: string };
}

/** A method's name as an MCP tool names it: its dot becomes an underscore. */
const toolName = (method: string): string => method.replace('.', '_');

/**
 * The guide as Markdown. Every method's words come from `METHODS`, and every
 * resource from the MCP server, so a method added or reworded is in the page
 * the next time it is read.
 */
export function agentGuide({ url, token, server }: GuideInput): string {
  const mcpUrl = `${url}/mcp`;
  const authorization = `Bearer ${token}`;
  const entry = { type: 'http' as const, url: mcpUrl, headers: { Authorization: authorization } };
  const config = JSON.stringify({ mcpServers: { 'station-cockpit': entry } }, null, 2);
  const zcode = JSON.stringify({ mcp: { servers: { 'station-cockpit': entry } } }, null, 2);
  const remote = `npx -y mcp-remote ${mcpUrl} --header "Authorization: ${authorization}"`;
  const named = server === undefined || server.version === '' ? '' : ` (${server.name} ${server.version})`;
  const lines: string[] = [];
  const add = (...said: string[]): void => {
    lines.push(...said);
  };

  add(
    '# NormaCore Cockpit: an agent guide',
    '',
    `This page is served by a running NormaCore Cockpit${named} on this machine.`,
    'The console is the screen of one or more robotics benches: each station is a site of its own, with its own bench and its own recording.',
    'An agent can read the console, arrange the screen, say what a bench is, attach or remove stations, and, where a person allows motion on a site, move its servo joints in small guarded steps.',
    '',
    '## Connect',
    '',
    '### MCP (recommended)',
    '',
    'The console speaks the Model Context Protocol over Streamable HTTP:',
    '',
    `- Endpoint: \`${mcpUrl}\``,
    `- Header: \`Authorization: ${authorization}\``,
    '',
    'For a client that takes an `mcpServers` entry:',
    '',
    '```json',
    config,
    '```',
    '',
    'ZCode keeps the same entry under `mcp.servers` in `~/.zcode/cli/config.json`, or it can be added through Settings -> MCP:',
    '',
    '```json',
    zcode,
    '```',
    '',
    'A client that only speaks to a server over its input and output reaches it through `mcp-remote`:',
    '',
    '```bash',
    remote,
    '```',
    '',
    "The address and the token stay the same while this console's profile is kept.",
    '',
    '### The API without MCP',
    '',
    'The same methods are answered on `POST /rpc` with `{ "method": "...", "params": ..., "site": "..." }` and the same `Authorization` header. `GET /events` streams what changes as Server-Sent Events.',
    '',
    '```bash',
    `curl -s ${url}/rpc \\`,
    `  -H 'Authorization: ${authorization}' \\`,
    "  -H 'content-type: application/json' \\",
    `  -d '{"method":"console.describe","params":null}'`,
    '```',
    '',
    'A site named beside a call (`"site": "..."`) is the site the call is about; left out, it is the first site\'s. The ids are in `console_describe`.',
    '',
    '## Read first',
    '',
    "1. `screenshot` (or the `cockpit://screen` resource) shows the console's window as a person sees it.",
    "2. `console_describe` says which sites there are, each station's queues, robots, cameras, signals and timeline, the window and the layout. If it shows no site, ask the person for a station address and call `sites_add`.",
    '3. `layout_get` and `library_list` say what is on the screen and what may be placed.',
    '4. `bench_describe`, one site at a time, says what its bench is taken to be and where each fact came from.',
    '5. If you mean to move a joint, read `servos_list` and the "Moving servos" section below first.',
    '',
    '## From the first screen: attach a station',
    '',
    'A console with no site still answers. Ask the person for the address of a station (for example `robot.local:8889`, or the address of its web interface) and call:',
    '',
    '```json',
    '{"method":"sites.add","params":{"address":"robot.local:8889"}}',
    '```',
    '',
    'The console connects by itself; `console_describe` says how the site stands. To take a site out, name it beside the call:',
    '',
    '```json',
    '{"method":"sites.remove","site":"bench-b-lan","params":null}',
    '```',
    '',
    'Neither call sends anything to the station: the console only reads it, as it does when a person connects one.',
    '',
    '## Moving servos',
    '',
    "Motion is off for every site until a person turns it on in the console's Motion panel. `servos_list` says which sites are allowed; a move on a site that is not is refused in words.",
    '',
    'On a site where motion is allowed:',
    '',
    '- `servos_list` shows every bus by its adapter serial and port, and every motor\'s position, goal, calibrated range, torque, status, current, voltage and temperature, with the robot and joint it drives where the bench knows it.',
    '- `servos_move` moves one motor by at most 64 ticks (about 5.6 degrees) a call, at 10-150 steps a second (80 by default), acceleration 1-20 (6), and a torque limit of 50-400 of 1000 (300). A target must lie inside the joint\'s calibrated range with an 8-tick margin. A joint already outside its range may only be walked toward it, 64 ticks a call.',
    '- The tool writes the measured pose as the goal first and checks that the joint did not jump: on these servos a goal write also enables torque. It then moves, watches current, temperature, voltage, status and direction, nudges out the shortfall the servo leaves, and leaves the joint holding at the pose it reached.',
    '- Only the motor being moved is driven. Every other joint is free and can move under gravity; the answer names any motor on the bus that moved more than 25 ticks while this one did.',
    '- Call `servos_release` when the joint may be let go. It writes the measured pose and switches torque off; the joint may move under gravity after. A motor already free is left alone, because a goal write would arm it.',
    '- Refused: a motor with no calibrated range, a status other than zero, a bus below 11 V, a motor above 55 C, or a move asked while a move is already running on the site.',
    '- If a move fails, the tool stops the motor where it is and leaves it holding; the answer says what it saw and where. Read `servos_list` again before another move.',
    '',
    'The console is not a safety system: a person must watch anything that moves. Motion is off again whenever the site\'s station is not connected, and after the console is restarted.',
    '',
    '## Methods',
    '',
    'Each method is an MCP tool with dots as underscores (`layout.apply` is `layout_apply`) and an RPC method under its dotted name. `agent.describe` is the one method that is no tool: over MCP, `tools/list` answers the same.',
    '',
  );

  for (const [method, said] of Object.entries(METHODS)) {
    add(`### \`${toolName(method)}\`${method === 'agent.describe' ? ' (RPC only)' : ''}`, '', said.what, '', `Parameters: ${said.params}`, '');
  }

  add('## Resources', '');
  for (const resource of resourcesOf()) {
    add(`- \`${resource.uri}\` (${resource.mimeType}): ${resource.description ?? resource.name}`);
  }

  add(
    '',
    '## What to read before changing anything',
    '',
    INSTRUCTIONS,
    '',
    '## This page is a key',
    '',
    'The URL contains the token. It is reachable only from this machine, but anyone on this machine who holds it can arrange the console and, on sites where Motion is allowed, move servos. Paste it only into an agent you trust, and do not share it.',
    '',
  );
  return lines.join('\n');
}
