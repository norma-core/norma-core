/**
 * The guide: what the console is, how to connect to it, and what an agent may
 * ask of it. It is written from the methods themselves (`METHODS`) and from
 * the MCP server's resources, so the page says what the console says.
 *
 * It is served twice, the same but for the key:
 *
 *   - `GET /mcp.md` holds no key, and says only where it is kept: in
 *     `agent.json`, which only this machine's user may read. It is the URL a
 *     person gives a coding agent on this machine, and the tray copies.
 *   - `GET /agent/<token>` carries the token, for an agent that cannot read
 *     that file: one on another machine, reaching the link through a
 *     forwarded port. The link serves it only to a request that holds the
 *     token.
 */
import { FRUSTUMS_ASKED, FRUSTUM_WORDS, METHODS, MOST_AHEAD_MS, MOST_HELD } from '../shared/agent-methods';
import { COLOUR_WORDS, MATERIAL_FIELDS, stylesWords } from '../shared/materials';
import { INSTRUCTIONS, resourcesOf } from './mcp';

export interface GuideInput {
  /** The link's address, without a path: `http://127.0.0.1:47632`. */
  url: string;
  /**
   * The key as the page gives it: the token itself, or only the file it is kept in, written as a person would
   * (`~/…` under the home folder, so the page names no user).
   */
  key: { token: string } | { file: string };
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
export function agentGuide({ url, key, server }: GuideInput): string {
  const mcpUrl = `${url}/mcp`;
  const file = 'file' in key ? key.file : undefined;
  // Where the page holds no key, it writes where the token goes, and says where to read it.
  const authorization = `Bearer ${'token' in key ? key.token : '<token>'}`;
  const entry = { type: 'http' as const, url: mcpUrl, headers: { Authorization: authorization } };
  const config = JSON.stringify({ mcpServers: { 'station-cockpit': entry } }, null, 2);
  const zcode = JSON.stringify({ mcp: { servers: { 'station-cockpit': entry } } }, null, 2);
  const remote = `npx -y mcp-remote ${mcpUrl} --header "Authorization: ${authorization}"`;
  // A shell reads the token from the file as the client is added, so the key is never written in a chat.
  const inShell = file === undefined ? '' : file.startsWith('~/') ? `"$HOME/${file.slice(2)}"` : `"${file}"`;
  const added = `claude mcp add --transport http station-cockpit ${mcpUrl} --header "Authorization: ${file === undefined ? authorization : `Bearer $(node -p 'require(process.argv[1]).token' ${inShell})`}"`;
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
    'An agent can read the console, arrange the screen, say what a bench is, give a site\'s bench several views through named cameras, attach or remove stations, and, where a person allows motion on a site, move its servo joints in small guarded steps.',
    '',
    '## Connect',
    '',
    ...(file === undefined
      ? []
      : [
          `This page holds no key. The key is kept in \`${file}\`, a file only this computer's user can read, as its \`token\`, beside the link's address (\`url\`) and the MCP entry ready to add (\`mcp\`, its header and all). Read it there: where this page writes \`<token>\`, the file's \`token\` goes. The file is written afresh at every start of the console.`,
          '',
        ]),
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
    'Claude Code adds it with:',
    '',
    '```bash',
    added,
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
    'The same methods are answered on `POST /rpc` with `{ "method": "...", "params": ..., "site"?: "...", "atMs"?: ... }` and the same `Authorization` header. `GET /events` streams what changes as Server-Sent Events.',
    '',
    '```bash',
    `curl -s ${url}/rpc \\`,
    `  -H 'Authorization: ${authorization}' \\`,
    "  -H 'content-type: application/json' \\",
    `  -d '{"method":"console.describe","params":null}'`,
    '```',
    '',
    'A site named beside a call (`"site": "..."`) is the site the call is about; left out, it is the first site\'s. The ids are in `console_describe`. A moment said beside a call (`"atMs": ...`) is when its change is to be made; left out, it is made now ("Landing changes on a beat", below).',
    '',
    '## Read first',
    '',
    "1. `screenshot` (or the `cockpit://screen` resource) shows the console's window as a person sees it. The tool first waits, up to 3 s, for the latest change to be done (`console_wait`), and says what was still moving where it was not, or that the drawing is failing (the picture may then be blank); `settle: false` takes it at once. Its caption says which change the picture shows and when its frame was drawn, plainly where the picture is behind the latest change, and how many changes are held for a later moment and so not in it. The resource never waits. With `panel` the picture is of one panel, cropped from the window: `{ \"panel\": \"timeline\" }`. Name it as the line drawing of `layout_get` and a receipt name it, by its kind and key (`bench`, `bench close`, `camera camera:top`), by the title it shows on the screen, or by its kind alone where its site has one of that kind; `site` says which site's, the first where none is named. A name that fits no panel is answered with what the site's panels are called. A station camera's panel (a `camera` or a `thermal`) is pictured as the frame it is showing, at the frame's own size and not the panel's: look at that, not at the whole window, to see what a camera sees. Its caption says whether the frame is live or the one recorded at the moment the timeline is paused on, and the station's moment of it; a thermal one's what it measures. A panel with nothing to picture is an error that says why.",
    '2. `console_describe` answers a few lines a site (its station, Motion, its timeline, its robots, cameras and lanes), the screen in a line, and what is wrong on the console: a sentence a problem, and in `wrong` what each is about (its site, and its robot, joint, camera or panel). Read that thing next. If it shows no site, ask the person for a station address and call `sites_add`.',
    '3. Every read answers such a summary where nothing is said, and takes the same narrowing: `site`, `robot`, `joint` (with its robot), and `detail`: `"problems"` for only what is wrong in what it reads, `"full"` for everything. A site, a robot or a joint that is not there is refused with what there is. One fact needs no full read: `console_describe` takes `camera` in place of a robot (`{ "camera": "Thermal 1" }`: the site\'s line and that camera\'s, a thermal one with its least, most and centre in °C), and `bench_describe` takes `link` with its robot (`{ "robot": "Lamp", "link": "gripper" }`: that link\'s origin and axes, in the bench\'s words and the robot\'s); a robot\'s summary names its links. `layout_get` draws the tree, each panel by its name with why it shows nothing where it does; `library_list` names what may be placed; `bench_describe`, one site at a time, says where each thing is; `servos_list` has a line a joint; `views_list` says each site\'s bench views and named cameras.',
    '4. Ask for `"detail": "full"` where a summary does not have what you need, and narrowly (`{ "robot": "Lamp", "detail": "full" }` is one robot\'s): each station\'s queues, signals and recording (`console_describe`); a kind\'s options and the orbits (`library_list`); the tree as JSON and each panel\'s rectangle (`layout_get`); where each fact of a bench came from, what each thing is made of and each robot\'s link frames (`bench_describe`: for every link of a robot the console has drawn, where its origin is and where its x, y and z axes point on the bench, as unit vectors and in words, at the pose it is drawn in now; read it before placing a thing on a link or aiming along one); every register of a servo (`servos_list`); a signal\'s samples (`signals_history`).',
    '5. If you mean to move a joint, read `servos_list` and the "Moving servos" section below first.',
    '',
    '## Names, ticks and degrees',
    '',
    'A call names things as the screen does, and an answer says them back the same way. Every key and number a read gives goes on working.',
    '',
    '- A robot is its label on the screen (`"Lamp"`) or its key (`"bus:…"`); a station camera is its label or its key (`"camera:…"`). A label two things of a site share is refused with their keys, and an answer names such a thing by its key.',
    '- A joint is its name in the robot\'s description (`"shoulder"`) or its number counted from 1 at the base; a link is its name there (`"head"`). `servos_list` gives every joint\'s name and `bench_describe` in full every link\'s. A name that is not there is refused with the ones there are.',
    '- A servo\'s reading is its robot, joint and field: `{ "robot": "Lamp", "joint": "shoulder", "field": "current" }`. Its lane shows it as "Lamp shoulder · current" ("Lamp shoulder" for the position), and that name finds it too.',
    '- Ticks and degrees go together. `servos_move` takes `to` and `by` in ticks or `toDeg` and `byDeg` in degrees, `servos_pose` takes `poses` in ticks, `posesDeg` in degrees or `stepsDeg` in steps of degrees from where each joint stands, and the answers of `servos_list`, `servos_move` and `servos_release` give both, and `servos_pose` the angles each joint settled at (`settledDeg`), as `signals_history` does for a joint\'s position. A step\'s degrees are the servo\'s own (`stepDeg`: 4096 ticks are a turn). An angle is under `byDescription`: the limits of the robot\'s description laid over the servo\'s calibrated range, which is the angle the joint is drawn at and never a measurement. The console knows which way a joint goes from its own description of the robot, and the limits once it has drawn the robot; where it has no angle to give, `byDescription.why` says why.',
    '- Which way a joint goes is said in the bench\'s words. `servos_list` says what a few more ticks do to each joint of a robot the console has drawn, in the robot\'s own directions (its left, up and front, the way it faces, as `bench_place` has them) and from the pose it stands in now: "more ticks turn the turntable and all it carries to the robot\'s left (counterclockwise seen from above)", "more ticks tip the head back and a little up". Fewer ticks go the other way. More degrees go the way more ticks do, except where the line says "more ticks (fewer degrees)": so `byDeg` and `stepsDeg` take their sign from the line as it is. The words are of the pose read last, so read them again after a joint has gone far.',
    '',
    '## Changes, receipts and when an answer is',
    '',
    'Everything that alters what the console shows is a change, and the console numbers them from 1 in the order they are made, whoever makes them: an agent over this link, a person at the screen, or the station by what its connection did. Change 0 is the console as it was found when it started.',
    '',
    '- A call that changes something answers with the change\'s receipt, and with nothing of the state after: `{ "receipt": { "change": 41, "by": "agent", "atMs": …, "doneAtMs": …, "changed": [{ "site": "bench-a", "robot": "Lamp", "said": "label is now \\"Lamp\\"" }] }, "words": "Change 41: …" }`. `changed` names each thing the change altered, asked for or not, in the words a read names it by: a robot and a station camera by its label where no other of its site has the same, and by its key where one has; lanes by their signals\' ids, with the names the lanes show in the sentence. What could not be done is in `problems` or `warnings`. A call that changed nothing answers no receipt, and says so. What the console is now is read with a read: `layout_get`, `bench_describe`, `views_list`, `console_describe`, `servos_list`.',
    '- `doneAtMs` is the moment the screen shows the change at rest: later than `atMs` by the glides whose length is known as the change is made (panels moving to a new arrangement, robots gliding to a new place, a camera going to the first point of an orbit just set). `console_wait` — `{ "change": 41 }` answers when it is done.',
    '- Every answer, a refusal too, says when it is and what state the screen shows: `"console": { "nowMs": …, "change": 41, "drawn": 40 }`, the console\'s clock, the number of the latest change, and the number of the change the screen has drawn. On `/rpc` it stands beside `result` or `error`; over MCP it is in the JSON of the tool\'s text. Where `drawn` is behind `change` the words say so, and so does a picture\'s caption.',
    '- `console_changes` — `{ "since": 41 }` lists the changes made after that one, a line each, with who made each and when: what a person did at the screen while you looked away is there. The latest 500 are kept. After them it lists the changes still held for a later moment.',
    '- `console_restore` — `{ "to": 40 }` puts the screen\'s arrangement back as it stood after that change, and `{ "to": 0 }` as the console was found: the panels, the kinds defined on the way, and each site\'s bench, view cameras, lanes and timeline, each where it is not as it stood then. It is the one way back, and it takes `to` and nothing else. To take change 41 back, restore to 40. A restore is a change with its own number, so restoring to the number before it puts back what it undid. Its receipt lists everything it put back, each with whose change that was: `"said": "back as after change 40; altered since by change 41 (the agent) and change 43 (a person)"`. It puts a person\'s changes back as it does yours: read the receipt, and say so to the person. Never put back: which sites are attached (a site attached since is left as it is, one taken out since is not attached again; `warnings` says either, by its id), whether Motion is allowed, and where any servo is. So `{ "to": 0 }` does not reach a site attached after the console opened, from its form or with `sites_add`: to put the screen back as you found it, restore to the `change` in the `console` of your first answer. Lanes that were the console\'s own choice then are its choice again, and what it chooses now may not be what it chose then. Refused for a change not made yet and for one no longer kept; the refusal says which is. It drops whatever is held for a later moment, and its receipt says each.',
    '- A servo move is a change too: its receipt\'s `atMs` and `doneAtMs` are when the move began and when it ended, on the console\'s clock, as `signals_history` takes a stretch.',
    '',
    '## Landing changes on a beat',
    '',
    'You are slow between calls: twenty seconds, a minute, more. A change made by calling lands whenever the call happens to arrive. To land changes on a beat, a second apart or all at once, ask for each ahead of time, and say when.',
    '',
    '- Any call that changes what the console shows may say `atMs`: a moment on the console\'s clock, in milliseconds since the epoch. Read the clock off `console.nowMs` in any answer and add to it. It stands beside the parameters, as `site` does: an argument of the MCP tool, and on `/rpc` `{ "method": "views.camera", "params": { "camera": "main", "orbit": "overhead" }, "site": "bench-a", "atMs": 1760000005000 }`. No method has it among its own parameters.',
    '- Every verb of the tree and of the bench is such a call, as is `layout_set`, `layout_reset`, `views_camera` and the rest that answer a receipt: `{"name":"layout_resize","arguments":{"panel":"timeline","weight":0.6,"atMs":1760000005000}}`. Reading (`layout_get`, `bench_describe`) is not. A verb takes only the fields it names, so on `/rpc` a moment written inside `params` refuses the call, and says where it goes.',
    '- The call answers at once, with no receipt: `{ "waiting": { "atMs": …, "method": "views.camera", "site": "bench-a" }, "words": "Held: … will be made at 14:02:11, in 20.0 s. …" }`. Nothing is checked yet. At its moment the console makes the change exactly as a call made then would be: the same checks, the same events, your change, with the number it gets then.',
    '- `console_changes` is where you read what became of it. Made, its entry says the moment asked for (`forMs`) and its line how late it was made, to the millisecond. Refused at its moment, or with nothing to change, it is an entry that altered nothing, with why in `problem`. What is still held is listed after the changes (`waiting`), and every answer counts it in `console.waiting`.',
    '- `console_wait` with no change named waits until nothing is held and the last change made is drawn and at rest; where its time runs out first it says what is still held and until when. With a change named it waits for that one alone.',
    '- `console_restore` drops every held change, unmade, and its receipt says each. A restore may itself say `atMs`.',
    `- At most ${MOST_HELD} changes are held, each at most ${MOST_AHEAD_MS / 60_000} minutes ahead; more, or further, is refused. A moment already past is made at once, with a warning of how long ago it was. Held changes are the page's: none outlives the console reloading or restarting.`,
    '- Motion is never set for a later moment: `servos_move`, `servos_pose` and `servos_release` refuse `atMs` in words. A read takes none either.',
    '- `sites_seek` has a moment of its own, the one to show: `toMs`, or `ago` in seconds before now, counted when the seek is made. So `{ "ago": 30 }` with `atMs` shows, at that moment, what was thirty seconds before it.',
    '',
    '## From the first screen: attach a station',
    '',
    'A console with no site still answers. Ask the person for the address of a station (for example `robot.local:8889`, or the address of its web interface) and call:',
    '',
    '```json',
    '{"method":"sites.add","params":{"address":"robot.local:8889"}}',
    '```',
    '',
    'The console connects by itself; the receipt names the new site by its id (`changed[].site`), and `console_describe` says how it stands. To take a site out, name it beside the call:',
    '',
    '```json',
    '{"method":"sites.remove","site":"bench-b-lan","params":null}',
    '```',
    '',
    'Neither call sends anything to the station: the console only reads it, as it does when a person connects one.',
    '',
    '## Arranging the screen',
    '',
    'The screen is a tree of rows and columns of panels, and it is changed a verb a call. Each verb is one change with one receipt, made whole or refused whole in a sentence that says why; a verb takes the arguments it names and nothing else. The tree after it is read with `layout_get`.',
    '',
    'A panel is named as `screenshot` takes one: by its kind and key as the line drawing of `layout_get` and a receipt name it (`bench`, `bench close`, `camera camera:top`), by the title it shows on the screen (`Lamp`), or by its kind alone where its site has one of that kind (`timeline`). It is looked for in the site the call names (`site`), the first where it names none; a second panel in the same call has a site of its own (`besideSite`, `withSite`), which is the call\'s where none is said.',
    '',
    '- `layout_place` — `{ "kind": "camera", "key": "Camera 1", "beside": "bench", "side": "right", "weight": 0.5 }` brings a component that is not on the screen to that side of a panel that is; without `beside`, beside the whole screen. `site` is the new component\'s. A robot or a station camera is its key or its label, and a bench view\'s key is a name of your own. One that is on the screen already is refused: move it.',
    '- `layout_move` — `{ "panel": "Camera 1", "beside": "timeline", "side": "above" }` takes a panel out of where it is and puts it beside another, or beside the whole screen.',
    '- `layout_swap` — `{ "panel": "bench", "with": "signals" }` has two panels change places, each with the share the other had.',
    '- `layout_resize` — `{ "panel": "timeline", "weight": 0.6 }` gives a panel more or less room beside its siblings, and `min` the least it is given, in pixels.',
    '- `layout_options` — `{ "panel": "Thermal 1", "options": { "palette": "arctic" } }` gives a panel its options, all of them, or with `"merge": true` these beside the ones it has. `library_list` in full says what each kind takes.',
    '- `layout_replace` — `{ "panel": "signals", "withKind": "robot", "withKey": "Lamp" }` puts another component in a panel\'s place, with the panel\'s share.',
    '- `layout_remove` — `{ "panel": "bench close" }` takes a panel off the screen. The last one is not taken away.',
    '- `layout_set` shows a whole tree at once, and `layout_reset` the one made from what is connected.',
    '',
    'A receipt of the tree has an entry for each panel it altered, named as a read names it: placed, taken off, its options said anew, moved (`"said": "moved right of bench-b\'s panel signals in bench-b\'s part of the screen"`: what it now stands right or left of, or below or above), or given another share or least size, with what it was (`"its share is now 0.6 (was 0.15)"`). A panel that stands elsewhere only because another was placed or taken off did not move, and a tree that shows the same screen changes nothing. A panel any change leaves showing less than it holds is named in the receipt with what it does not show (smaller than its kind needs, or lanes a `signals` panel has no height for), and stays in what is wrong until it has room.',
    '',
    '## Saying where things are',
    '',
    'A robot and a station camera are placed alike, with `bench_place`: what the thing is on, where on it, and which way it is turned. The thing is named by its label on the screen (`"thing": "Lamp"`) or its key (`"bus:…"`, `"camera:…"`), a robot and a camera the one way. Every frame is an origin with y its up and z its front:',
    '',
    '- the bench: the middle of its floor; x to the right, y up, z towards the operator;',
    '- a robot (`"on"`: its label or its key): the underside of its base, on its first joint\'s axis; y its up, z the way it faces, x its left;',
    '- a link of a robot (`"link"`, as `bench_describe` in full lists them, each with where its frame is on the bench): the link\'s own frame, which moves with the link.',
    '',
    '`at` is where the thing\'s origin is (a robot\'s base, a camera\'s lens), `up` where its top points and `front` where it faces. Say only what the setup needs: the rest is upright and facing +z, turned with what was said the shortest way. A place is said whole: what a call leaves out is the default, not what was said before, and a call that names the thing alone takes its place back.',
    '',
    'An arm on the far wall, 0.4 m up: its top out of the wall, so it hangs facing down.',
    '',
    '```json',
    '{"name":"bench_place","arguments":{"thing":"Left arm","at":{"x":0,"y":0.4,"z":-0.6},"up":{"x":0,"y":0,"z":1}}}',
    '```',
    '',
    'An arm on the ceiling, upside down, facing the operator; and a camera on its wrist, which moves with it. A call each:',
    '',
    '```json',
    '{"name":"bench_place","arguments":{"thing":"Left arm","at":{"x":0,"y":1.2,"z":0},"up":{"x":0,"y":-1,"z":0}}}',
    '{"name":"bench_place","arguments":{"thing":"Camera 1","on":"Left arm","link":"gripperframe","at":{"x":0,"y":0.03,"z":0}}}',
    '```',
    '',
    'What a thing is, is said with `bench_set`: what the screen calls it and whether the console shows it, and for a robot its model, its role and which motor drives each joint (`{ "thing": "bus:…", "label": "Left arm", "role": "follower" }`). What a call does not name stays as it is. `bench_link` and `bench_unlink` say which robot drives which (`{ "from": "Leader", "to": "Left arm" }`), `bench_remove` takes back everything said of one thing, and `bench_reset` everything said of the site\'s bench. A verb of the bench is one site\'s: the one the call names, or the first.',
    '',
    'Robots around a sphere: each one\'s `at` is a point on its surface and its `up` the way out from its middle; `front` picks which way round each faces. A robot on another robot\'s link moves as that link does.',
    '',
    '`bench_describe` says where each thing ended up, in the words of its frame ("on the bench at x 0.00 m, y 0.40 m, z -0.60 m, its top towards the operator, facing down"), and which way a placed station camera looks on the bench and, on a robot, to that robot as it stands now ("it looks down (to Lamp: down and a little forward)"). Check it, and a `screenshot` of the view\'s panel (`"panel": "bench"`), against the real bench. A link the robot has not, a robot on itself, and a ring of robots each on the next are refused in words.',
    '',
    '## Saying what things are made of',
    '',
    'What a thing is made of is said with `bench_paint`, as its place is with `bench_place`: a fact about the real bench. A robot has three parts, `body` (its printed parts), `servos` and `plate` (what it is fixed by); one of its links, named with `link` as `bench_describe` in full lists them, has its own `body` and `servos`; a camera has a `body`. A call paints one of them, named as `part`, and says its material by the fields beside it:',
    '',
    ...MATERIAL_FIELDS.map((field) => `- \`${field.name}\`: ${field.kind === 'colour' ? 'a colour' : '0 to 1'}, ${field.what};`),
    '',
    `in the words glTF, Blender and Unreal use. A colour is ${COLOUR_WORDS}. The part is said whole: a field the call leaves out is as it would be without it, which for a link's part is the robot's part, for the plate the servos', and for the rest the theme's. A call that says no field takes the part back, a link's to the robot's and the robot's to the theme's. What was said of every other part, and of the other links, stays. \`bench_describe\` gives a part's material by the same fields, so what it says of one part can be said of another field by field; where it gives a colour on its own, that is the part's \`baseColor\`.`,
    '',
    'An arm printed in orange, with black servos and a brushed aluminium plate; then its gripper, white:',
    '',
    '```json',
    '{"name":"bench_paint","arguments":{"thing":"Left arm","part":"body","baseColor":"#f26b1d"}}',
    '{"name":"bench_paint","arguments":{"thing":"Left arm","part":"servos","baseColor":"#1b1b1b"}}',
    '{"name":"bench_paint","arguments":{"thing":"Left arm","part":"plate","baseColor":"#c8ccd0","metallic":1,"roughness":0.35}}',
    '{"name":"bench_paint","arguments":{"thing":"Left arm","link":"gripper","part":"body","baseColor":"#ffffff"}}',
    '```',
    '',
    'The gripper back as the rest of the arm is:',
    '',
    '```json',
    '{"name":"bench_paint","arguments":{"thing":"Left arm","link":"gripper","part":"body"}}',
    '```',
    '',
    'A camera in the theme\'s warning colour, which changes with the theme; it is drawn in it on the bench and as the dot before its name on its picture:',
    '',
    '```json',
    '{"name":"bench_paint","arguments":{"thing":"Camera 1","part":"body","baseColor":"warn"}}',
    '```',
    '',
    `How the bench is drawn is the person's choice, and each style draws what it can: ${stylesWords()}. A camera is drawn flat, and shows its colour only. \`bench_describe\` in full says what each thing is said to be made of, and what of it the bench, as it is drawn, does not show.`,
    '',
    '## Moving servos',
    '',
    "Motion is off for every site until a person turns it on in the console's Motion panel. `servos_list` says which sites are allowed; a move on a site that is not is refused in words.",
    '',
    'On a site where motion is allowed:',
    '',
    '- `servos_list` has a line a joint: where its servo is in ticks and in degrees by the description, whether it is free or holding, and which way more ticks move it on the bench; then what is wrong with the servos it read, which is what a move would be refused for. In full it shows every bus by its adapter serial and port, and every motor\'s position, goal, calibrated range, torque, status, current, voltage, its own voltage floor and temperature, with the robot and joint it drives where the bench knows it; for a robot the console has a description of, each joint has its name, its angle in degrees by the description with the angles at either end of its calibrated range (`byDescription`), and which way a few more ticks move it on the bench (`turns`), and `words` has a line a joint. It tells the station\'s own connection (`station`) apart from the freshness of its readings (`readings.fresh` and `readings.ageMs`): a quiet moment is not a lost station. A motor whose torque is off says `goal: null` and `goalHeld: false`, because its goal register is stale then, not a command of zero.',
    '- `servos_move` moves one joint, named by its robot and joint (`{ "robot": "Lamp", "joint": "shoulder", "byDeg": 5 }`) or by its bus and motor (`{ "bus": "…", "motor": 2, "by": 57 }`), by at most 64 ticks (about 5.6 degrees) a call, at 10-150 steps a second (80 by default), acceleration 1-20 (6), and a torque limit of 50-400 of 1000 (300). Where it goes is said once: `to` or `by` in ticks, or `toDeg` or `byDeg` in degrees, which are made ticks before anything is judged; an angle outside the joint\'s range by the description is refused with the range. A target must lie inside the joint\'s calibrated range with an 8-tick margin. A joint already outside its range may only be walked toward it, 64 ticks a call. The answer names the robot and the joint, and gives the step in degrees and the angles by the description beside `from`, `to` and `settled` in ticks.',
    '- `servos_pose` moves several joints of one robot together through a chain of 1-12 poses, each an absolute target in ticks for some of its joints by name (`{ "robot": "Lamp", "poses": [{ "shoulder": 2400, "elbow": 1900 }, { "shoulder": 2440 }] }`) or for some of the bus\'s motors by id (`{ "bus": "…", "poses": [{ "1": 2400, "3": 1900 }, { "1": 2440 }] }`), or in degrees by the description in place of ticks (`{ "robot": "Lamp", "posesDeg": [{ "shoulder": 80, "elbow": -20 }] }`), or as steps in degrees from where each joint stands as the call begins, signed as `byDeg` (`{ "robot": "Lamp", "stepsDeg": [{ "shoulder": 3 }, { "shoulder": 5 }, { "shoulder": 0 }] }` goes 5 degrees out and back), made ticks before anything is judged, or by a plan\'s number from `servos_plan` (`{ "plan": 4 }`; "Moving by goal" below); a joint a pose leaves out stays where the pose before sent it. No pose may be more than 64 ticks from the one before for any joint (from where the joint is, for the first), and every target lies inside the calibrated range with the same margin. The console spaces nothing itself: a pose too far is refused, for `stepsDeg` with the pose, the joint and its step in degrees. Every pose is given about the time the chain\'s longest step takes at the speed asked, so poses spaced closer at a gesture\'s ends go slower and ease it in and out; the joint that goes furthest in a pose goes at the pose\'s speed and the others slower, so that they arrive together; a joint going on the same way is given its next mark as it nears this one, so the chain flows, and one that turns back only once it is at rest. Every joint is armed and watched as `servos_move` watches one, and whatever stops one stops them all where they are, holding. A joint outside its range is walked in with `servos_move` first. The answer is a move\'s, in a few lines: each joint\'s angles from and to and the ticks it settled at, what it was asked where it settled elsewhere, and where it was read on the way where that went past its two ends (`wentFurther`), so a joint that went out and came back is not said to have stayed; beside the words, `from`, `asked` and `settled` in the shape a pose takes, each joint by its name to its ticks. A servo\'s registers are `servos_list`\'s.',
    '- A move writes the measured pose as the goal first and checks that the joint did not jump: on these servos a goal write also enables torque. It then moves, watches current, temperature, voltage, status and direction, nudges out the shortfall the servo leaves to within a tick (three nudges at most; a joint they bring no nearer than 4 ticks is taken as there), and leaves the joint holding at the pose it reached.',
    '- Only the motors being moved are driven. Every other joint is free and can move under gravity; the answer names any motor on the bus that moved more than 25 ticks while they did.',
    '- Call `servos_release` when the joint may be let go, named as a move names it (`{ "robot": "Lamp", "joint": "shoulder" }`; every servo of the robot where no joint is named). It writes the measured pose and switches torque off; the joint may move under gravity after. A motor already free is left alone, because a goal write would arm it.',
    '- Refused: a motor with no calibrated range, a status other than zero, a bus below the servo\'s voltage floor (its own configured minimum where that is higher, otherwise 4.5 V on a 5 V leader bus and 11 V on a 12 V one; `servos_list` reports the floor it used), a motor above 55 C, a reading older than 1.5 s, or a move asked while a move is already running on the site.',
    '- If a move fails, the tool stops every motor it was moving where it is and leaves it holding; the answer says what it saw and where. Read `servos_list` again before another move.',
    '',
    '### Moving by goal: say where, see the plan, move it, see where it went',
    '',
    'The way to move a robot to a place, an aim or a pose. Joint by joint (`servos_move`) and pose by pose (`servos_pose`) stay as they are, for small steps and for what no goal says.',
    '',
    '- **A robot\'s point.** A robot whose description names one has a point: a link, and an axis of it that it points along (the Lamp\'s is its `head`, and its light shines along the head\'s -z, the way the shade opens). `servos_list` gives a line a robot of where its point is and where it points; with `towardX`, `towardY`, `towardZ` (a place in metres in the bench\'s frame), how far that place is and how many degrees the axis is off it. `bench_describe` names the point with the robot.',
    '- **Say where.** `servos_plan` takes one goal: where the point goes (`x`, `y`, `z`, or a step `byX`, `byY`, `byZ`), where its axis points (`lookX`, `lookY`, `lookZ`, or `keepLook`: as it points now, all the way), both, a pose by joint names in degrees (`toDeg`), or the pose it stood in after a change (`asAt`: the number a receipt gave, 0 for as the console first read it for an agent; with `straight: true` the point goes back along a straight line). `fixed` keeps joints where they are. A place is reached along a straight line unless `straight: false`.',
    '- **See the plan.** Nothing moves. The answer has the plan\'s number, how near it comes all the way (the point from its line or its place, the axis from its aim), how far the servos\' settling can move the point along it, each joint\'s steps (in all, the first from where it stands, the largest from pose to pose), the joints near a limit, where a line runs out and which joint stops it, and where the point and its axis end. Read it before moving: the first step is what the robot does first.',
    '- **Move it.** `servos_pose` with the plan\'s number (`{ "plan": 4, "speed": 36 }`; the plan names its robot). It goes in chains of at most 12 poses, standing still a moment between two, at most 36 poses a plan. A plan is moved only from where the robot stood when it was made: once any joint has moved more than 3 ticks from it, it is refused, with the change that moved it, and nothing moves. After any move, plan again: planning is quick.',
    '- **See where it went.** The answer of `servos_pose` with a plan says, as the station\'s frames read the point on the way, how far it went off the plan\'s way at worst (`way.offM`), and where it ended against the plan\'s end (`way.end`: how far, how much of that past it or short of it along the way, `pastM`, and to the side, `sideM`). Servos settle a few ticks short of where they are sent, which can leave the point a few millimetres past or short of a line\'s end while it stays on the line: going on past the end along the way is not off it. It ends, as every `servos_pose` of a robot with a point does, with the point\'s line as `servos_list` gives it. These are the truth; a plan is the description\'s arithmetic. The chain is in the plan\'s answer too (`posesDeg`), for a part of it or a plan too long to move by its number.',
    '- **Between poses the joints go straight**, so the point\'s way between two poses bends a little; a straight-line plan puts its poses at most 5 mm apart and checks the way between them. The servos settle a few ticks short of where they are sent, most where a joint turns back, which moves the point a few millimetres on an arm at full stretch; each plan says how far.',
    '',
    'The console is not a safety system: a person must watch anything that moves. Motion is off again whenever the site\'s station is not connected, and after the console is restarted.',
    '',
    '## Inverse kinematics, by the station',
    '',
    'A station may solve inverse kinematics itself, for the robots it has descriptions of. It is the station\'s solver, not the console\'s arithmetic: `servos_plan` works a robot the bench has drawn, from where its servos read; `kinematics_solve` asks the station where a model\'s joints would be for its tip at a place, and for some models whether the robot would touch itself or its table.',
    '',
    '- `kinematics_models` says the models the station solves for: each by its id, its joints by name with their ranges, the link that is its tip, and whether the station has shapes to check it with (`collisionChecked`). A model is a description, not a robot of the bench.',
    '- `kinematics_solve` takes a model and a place (`"x"`, `"y"`, `"z"`, metres), in the frame of the model\'s base link as its description has it: the robot\'s own frame, not the bench\'s. `"quaternion"` (`[x, y, z, w]`) turns the tip link; left out, the place alone is solved for, which reaches more. `"toolX"`, `"toolY"`, `"toolZ"` put a point of the tip link at the place in its stead, as the tips of a gripper\'s jaws.',
    '- **Say where it starts.** `"robot"` is one of the site\'s robots as it stands now, its joints taken by the model\'s names; `"fromDeg"` is a pose by joint names. For a model with shapes the whole motion from that pose is then checked (`pathChecked`), as the one where all joints move in proportion. Without a pose only the joints at the end are checked, and not the way there.',
    '- **It moves nothing, and needs no Motion.** It is a question written to the station\'s queue for its solver alone. The answer\'s `status` is `converged` (with `toDeg`, joints by name in degrees), `collision` (with the two parts that would touch, and how far along the motion) or `no-convergence`, which does not show the place is out of reach. A collision asked again answers the same: ask for another place, another turn, or a way in two moves.',
    '- **To move there**, give `toDeg` to `servos_plan`, see its plan, and move that with `servos_pose`. The plan is the console\'s own and is checked its own way; the two agree on the pose at the end.',
    '- The station\'s check knows the robot and its table, and nothing else on the bench: not what stands there, what is held, or a cable.',
    '- **The other way**, `kinematics_pose` says where joints put a model\'s point and how they turn its tip link: `"robot"`, as it stands now, or `"atDeg"`, a pose by joint names. It answers `position` (metres) and `quaternion` (`[x, y, z, w]`) in the model\'s base link frame, the frame `kinematics_solve` takes a place in. Nothing is solved, checked or moved.',
    '- **To calibrate a space**, `kinematics_pose` is the measuring step. A person sets the robot\'s tip on a point whose place is known (a mark on the bench, a corner of a fixture, a point a camera sees), then `kinematics_pose` with `"robot"` says where that point is in the robot\'s own frame. Take several points, not in one line, and keep each beside where it is known to be: the robot\'s place in that space is worked out from those pairs. No tool does that working out, so say the pairs and do it yourself. A place answered is as true as the description and the servos\' calibration: it is worked from the joints as read, not measured at the tip, so say so with any frame you give.',
    '',
    '## Wi-Fi lamps',
    '',
    'A station may have Wi-Fi lamps: lamps with a controller of their own, which the station reads and drives over the network. A Wi-Fi lamp is named by its address, as its station names it (`192.0.2.10`). It is no robot of the bench: a robot there may be called "Lamp" and be another thing, an arm on a servo bus that `servos_list` tells of.',
    '',
    '- `lamps_list` says each lamp of a site, or of every site: whether its station reaches it, its light (its mode, colour and brightness of 255) and the modes it knows; then what is wrong with the lamps. A station reads a lamp every few seconds, so a light changed at the lamp itself is told after the next reading.',
    '- `lamps_light` sets a light: `{ "mode": "off" }` turns it off, another of its modes turns it on (`{ "mode": "solid" }` is a steady light in its colour), and `"color"` (`"#rrggbb"`) and `"brightness"` (0-255) give it those; what is left out stays, and an unlit lamp keeps its colour and brightness for when it is lit again. `"lamp"` names the lamp, and may be left out where the site has one.',
    '- It is a command to a station, so it stands behind Motion as a move does: refused, in words, on a site where a person has not allowed motion. It is made at once and takes no `atMs`.',
    '- The console waits for what became of the command, 8 s at most, and answers what the light is now and what it was, as the lamp itself answered the command. Refused, with why, where the station cannot reach the lamp, the lamp has no such mode, the lamp did not take the command, or the station recorded no answer to it in that time.',
    '- Only the light is set. Nothing in the console moves a Wi-Fi lamp: its joints, where it has them, are numbers to read (`signals_history`), and its gestures, poses and torque are not sent.',
    '',
    '## Camera formats',
    '',
    'A station\'s USB cameras (`usbvideo`) and Raspberry Pi CSI cameras (`ov5647`) each capture with one of the formats they offer: a pixel format, a size and a rate. A station camera is named here by its label on the screen, its key (`camera:…`) or its unique id, as its station knows it.',
    '',
    '- `cameras_list` says, for each camera of a site or of every site, what it does now (capturing with its active format from `usbvideo/rx` and frame size; starting; disabled; or not capturing), the newest answered format command for it, and the names of the formats it offers.',
    '- `cameras_format` sets it: `{ "camera": "Camera 1", "format": "MJPG 1280x720 30 fps" }` is one of its formats by name (manual mode overrides the station config and accepts optional `"frameSkip"` and `"resizeTarget"`, both defaulting to `0`: keep every frame, no resizing), `{ "format": "automatic" }` restores the station\'s configured format selection, resize target and frame skip, and `{ "format": "none" }` stops its capture. `"camera"` may be left out where the site has one.',
    '- It is a command to a station, so it stands behind Motion as a move does: refused, in words, on a site where a person has not allowed motion. It is made at once and takes no `atMs`.',
    '- A format change restarts only that camera for a moment without interrupting other cameras on the station.',
    '- `"none"` disables the camera: it leaves the station\'s frames, the bench and its panel, and `usbvideo/rx` reports it as disabled with its offered formats so `cameras_list` still shows it (even across a console reload). Undo it with `"automatic"` or one of its formats, naming the camera by its unique id or label. A station captures every camera by its own choice again after it restarts.',
    '- The driver answers each command by `command_id` on `usbvideo/rx` (`ET_COMMAND_SUCCESS`, `ET_COMMAND_REJECTED`, or `ET_COMMAND_FAILED`). The console waits up to 12 s on `usbvideo/rx` without reading video frames and reports the station\'s answer or rejection/failure reason.',
    '- Stations without a `usbvideo/rx` queue do not support live USB camera format control. A format the camera does not offer, or a disconnected camera, is refused before anything is sent.',
    '',
    '## Views and cameras',
    '',
    "A site's bench can be shown more than once: each view is a bench component with its own key, rectangle and named camera. A camera belongs to the console, not the station; it holds an orbit, or a cinematic shot expanded into one, and any number of views may look through it. Changing the camera moves every view that uses it; a view's own rectangle only changes what that view frames.",
    '',
    '- `views_list` says the views and cameras of a site: each view\'s key, camera and rectangle, the frustums it is asked for and what those come to (`draws`, and `undrawn` with why), and each camera\'s orbit or shot.',
    '- `views_camera` — `{ "camera": "close", "orbit": "close" }` makes or changes a camera; `{ "camera": "hero", "shot": { "shot": "arc", "subject": "bench", "arc": 180 } }` gives it a cinematic shot, of the whole bench or of one robot (`"subject": "Lamp"`). Where no camera is named it is the one the site\'s first bench view looks through: `{ "orbit": { "points": ["overhead", "front"], "dwell": 4 } }` has the bench\'s own view walk that orbit. A shot is expanded into an orbit; its distance is a multiple of the fit computed from what is actually on the bench, so it keeps its subject as the bench changes. A point of an orbit may look at a robot, or at one of its links, where the link is as the camera comes to the point: `"target": { "robot": "Lamp", "link": "head" }`. `{ "through": "Camera 1" }` stands the camera at a placed station camera instead, looking through it with its field of view, wherever an arm carries it; the receipt says the field and what was assumed. `library_list` names the shots and fields.',
    `- \`views_view\` — \`{ "view": "close", "camera": "main", "frustums": "all" }\` points a view at another camera and has it draw other views' frustums; "frustums" is ${FRUSTUMS_ASKED}. ${FRUSTUM_WORDS}. A station camera's frustum (\`"frustums": ["Camera 1"]\`) is drawn from where it is, in its colour, 60° across and the shape of its frames where nothing says its own, which the receipt says. A name that is nothing of the site is refused, with what there is to name. To see where the cameras stand, give one view \`"frustums": "all"\` and leave the others without: an overhead view so asked shows each other view's eye, its name, and what it covers.`,
    '- `views_remove` takes a named camera out when no view uses it; the default `main` stays.',
    '- `views_visibility` — `{ "view": "close", "samples": 16 }` samples the camera\'s orbit and reports, per robot and overall, the fraction of samples in which its box is in frame. It is a framing aid: a box is in frame or not, and occlusion is not considered. `frustums` says the same of the eye of each frustum the view draws.',
    '- `screenshot` with the view\'s panel — `{ "panel": "bench close" }`, or `"bench"` for the unkeyed view — returns a picture of one view, cropped to its rectangle, labels and frustum overlay included.',
    '- `console_wait` — `{ "change": 41, "timeout": 5 }` waits until that change is done; where none is named, the latest, once nothing is held for a later moment any more: the moment its receipt gave as `doneAtMs` has passed, the screen has drawn it, and nothing is still on its way (the layout done moving, robots risen or still arriving, the camera done reframing). A camera gliding to the first point of an orbit just set is waited for, since the receipt says when it arrives; its walk on from there is not. It waits up to 120 s, so a beat held or a camera walking that far ahead is waited for whole. Where the time runs out first it answers `done: false` with what is still on its way and until when; where the drawing is failing it answers at once, `done: false`, with what is wrong (`failing`). Call it before reading anything off the screen after a change that a picture does not follow.',
    '',
    "A layout written before named cameras, with `options.orbit` inline, still works: the orbit becomes the camera the view names, or the view's own name where it has none.",
    '',
    '## Finding when something happened',
    '',
    "A site's recording can be read back, so the moment something happened is found from the numbers, not from pictures. A signal is named by its id (`console_describe` in full lists a site's signals, and its servos a bus at a time), by the name its lane shows (\"Lamp elbow\"), or a servo's reading by its robot and joint, `{ \"robot\": \"Lamp\", \"joint\": \"elbow\", \"field\": \"current\" }` (the robot by its label or its key, the joint by its name or its number counted from 1 at the base, as `servos_list` gives them; the field is the position where none is said), or by its bus and motor, `{ \"bus\": \"5A00000001\", \"motor\": 3, \"field\": \"position\" }`. One servo's reading may be named among a tool's own arguments, as below.",
    '',
    '- `signals_history` — `{ "robot": "Lamp", "joint": "elbow" }` reads the whole recording at 30 evenly spaced moments (`samples`, 2 to 60) and says, for each signal, the first and last, least and most values, and its first and last change (`firstChange`, `lastChange`: when it began to move and when it came to rest), each change with the two moments and the two frames it fell between. A joint\'s position is given in degrees by the description beside its ticks (`valueDeg`, `fromDeg`, `toDeg`), and where it has no angle, `noAngle` says why. `words` says the same in a sentence a signal. With `"detail": "full"` each signal has its samples too (`[moment, ticks, degrees]` for a joint\'s position), its largest changes (`steps`) and where it was recorded (`recorded`).',
    '- Read again over the frames of the change: `{ "signal": …, "fromFrame": <firstChange.fromFrame>, "toFrame": <firstChange.toFrame> }`. Each read is about thirty times closer; once `framesApart` is 1, a change is between two neighbouring frames, and its `toMs` is the first moment of the new value. A stretch may also be said by moments (`fromMs`, `toMs`), or as seconds before now, read from then until now (`"ago": 20`, to see what a joint just did; counted as `sites_seek` counts them); a change\'s frames are exact where a moment is found in the recording by the timeline\'s own measure.',
    '- `sites_seek` — `{ "toMs": <firstChange.toMs> }` puts the site\'s cursor there (`{ "ago": 30 }` shows the moment thirty seconds before now), and `signals_pin` — `{ "robot": "Lamp", "joint": "elbow" }` shows the signal as a lane, so the person sees the trace and the robot as they were. Lanes the console chose stay beside it, as said from now on, and the receipt says so; `"only": true` shows it alone.',
    '',
    "Every moment given and returned is on the console's clock, as `sites_seek` takes it. A station may keep a queue for less time than its recording: one bench kept its servo buses for the last few minutes of a day-long recording. A sample is null where nothing was kept, and `recorded` says how many samples hold the signal, from which frame, and the empty sample just before (`beganAfter`): read from that frame on to see where its record begins, and the moves within it. A change that came and went between two samples is not seen: when a signal looks still, read a shorter stretch. A site's reads go one at a time, since the station walks each through; a read not answered in time goes on, and the same call asked again within a minute is answered from it rather than read twice (a stretch said as `ago` is read anew once its read is in); `signals_pin` and `signals_unpin` change only the screen. A site's lanes are the console's own choice (the signals that move the most) until someone pins or unpins one; `signals_unpin` with no signal named leaves them to the console again, and `console_describe` says which they are, and whether they are the console's choice (`lanesAutomatic` in full).",
    '',
    '## The tree over RPC and over MCP',
    '',
    'The MCP tool `layout_set` wraps the tree under `"tree"`, because an MCP tool call is one object of arguments: `{"name":"layout_set","arguments":{"tree":{"row":[...]}}}`. On `/rpc` the method takes the tree itself and is not wrapped: `{"method":"layout.set","params":{"row":[...]}}`. A call on `/rpc` with `{"params":{"tree":...}}` is refused with a reminder of which call takes which.',
    '',
    '## Methods',
    '',
    'Each method is an MCP tool with dots as underscores (`layout.place` is `layout_place`) and an RPC method under its dotted name. `agent.describe` is the one method that is no tool: over MCP, `tools/list` answers the same. A tool is one verb, and its arguments are names and numbers; the site a call is about is one of a tool\'s arguments, and on `/rpc` it travels beside the parameters. `layout.apply`, `bench.apply` and `bench.orbit` are methods no more: a call that names one is refused with the verbs that took its place.',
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
    ...(file === undefined
      ? [
          '## This page is a key',
          '',
          'The URL contains the token. It is reachable only from this machine, but anyone on this machine who holds it can arrange the console and, on sites where Motion is allowed, move servos, set the light of a Wi-Fi lamp and set or stop the capture of a camera. Paste it only into an agent you trust, and do not share it.',
        ]
      : [
          '## This page holds no key',
          '',
          'Anything on this machine may read this page, and it says only where the key is kept. Whoever holds the key can arrange the console and, on sites where Motion is allowed, move servos, set the light of a Wi-Fi lamp and set or stop the capture of a camera: give it only to an agent you trust, and do not share it.',
        ]),
    '',
  );
  return lines.join('\n');
}
