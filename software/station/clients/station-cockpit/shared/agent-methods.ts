import { COLOUR_WORDS, MATERIAL_FIELDS, ROBOT_PARTS, fieldsWords, stylesWords } from './materials';

/** How a call names a robot and a joint of it: said once, for every method that takes them. */
const ROBOT_WORDS =
  'A robot is its label on the screen ("Lamp", "DOGZILLA Lite") or its key ("bus:…", "dogzilla:…"), and a joint its name in the robot\'s description ("shoulder") or its number counted from 1 at the base, as servos.list gives all four; a label two robots of a site share is refused with their keys';

/** How a call names a signal: said once, for every method that takes one. */
const SIGNAL_WORDS =
  'A signal is its id as console.describe gives it (a servo\'s reading is `<queueId>#buses[<bus>].motors[<id>].<field>`), or the name its lane shows it by ("Lamp shoulder", "Lamp shoulder · current"), or a servo\'s reading as { "robot": "Lamp", "joint": "shoulder", "field"? }, or as { "bus", "motor", "field"? }, "bus" as servos.list shows it (its adapter serial, its key or its port) and "motor" the servo\'s id on it. ' +
  `${ROBOT_WORDS}. "field" is position, place, goal, speed, current, voltage or temperature; position where none is said`;

/** Which cameras have a format to set, and how a call names one: said once, for both methods that tell of it. */
const CAPTURE_WORDS =
  'A station camera is its label on the screen ("Camera 1"), its key ("camera:…") or its unique id, as its station knows it. Only a USB camera has a format to set: one the station\'s usbvideo driver records';

/** What a Wi-Fi lamp is, and how a call names one: said once, for every method that tells of one. */
const LAMP_WORDS =
  'A Wi-Fi lamp is a lamp with a controller of its own, which its station reads and drives over the network. It is named by its address, as its station names it, and is no robot of the bench, whatever a robot there is called';

/** How a call names a panel on the screen: said once, for every verb of the tree that takes one. */
const PANEL_WORDS =
  'A panel is named as screenshot takes it: by its kind and its key, as a receipt and the line drawing of layout.get name it ("bench", "bench close", "camera camera:top"), by the title it shows on the screen ("Lamp"), or by its kind alone where its site has one of that kind ("timeline"). It is looked for in the site the call names, which travels beside the parameters as "site", and in the first site where it names none';

/** The sides a component goes on, of a panel or of the whole screen. */
const SIDE_WORDS = '"side": "left" | "right" | "above" | "below"';

/** How a call names a thing on a site's bench: said once, for every verb of the bench that takes one. */
const THING_WORDS =
  'A thing is a robot or a station camera of the site\'s bench, by its label on the screen ("Lamp", "DOGZILLA Lite", "Camera 1") or its key ("bus:…", "dogzilla:…", "camera:…"), as bench.describe lists them; a label two things of a site share is refused with their keys';

/** How much a read answers: said once, for every read that takes it. */
const DETAIL_WORDS =
  '"detail"?: "summary" (what is answered where none is said: a few lines of words that end with what is wrong in what was read), "problems" (only what is wrong there, or that nothing is) or "full" (everything)';

/** What a read's summary and its problems carry beside their words: said once, for every read that has them. */
const WRONG_WORDS =
  'what is wrong is console.describe\'s one list narrowed to what this read is about, with how many more things are wrong elsewhere; beside the words, `wrong` has each problem with what it is about as a read names it ("site", and "robot", "joint", "camera", "lamp" or "panel")';

/** One servo's reading named among a call's own fields, for every method that takes a signal. */
const READING_WORDS = 'one servo\'s reading among the call\'s own fields, as { "robot": "Lamp", "joint": "shoulder", "field"? }';

/** What a robot's point is: said once, for every method that tells of it or plans for it. */
const POINT_WORDS =
  "A robot's point is the link its description names as the robot's own, with the axis of it that points: the Lamp's is its head, and its light shines along the head's -z, the way the shade opens.";

/**
 * How a view is asked for frustums: said once, for every text that takes
 * "frustums". "all" was said three ways (every view, every view camera, every
 * other camera), and only the bench kind's own option said what is drawn.
 */
export const FRUSTUMS_ASKED =
  '"all" (every other view of the site), a list of names (another view of the site, a camera another view looks through, or a station camera on the bench by its label or its key), or null for none';

/**
 * What a frustum is, whose a view draws and whose it does not, and what the
 * view does to show them: said once, for every text that tells of frustums.
 */
export const FRUSTUM_WORDS =
  'A frustum is what a camera takes in, drawn in another view: a faint volume from the camera\'s eye out past what it looks at, its edges as lines, and at the eye the name of the view it is of. ' +
  'A view draws the frustums of its site\'s other views, each named by its own name or by the camera it looks through, and of station cameras on the bench, which are drawn only where they are named, since what each takes in is assumed. ' +
  'A view never draws its own, which is the whole of what it shows: "all" on a site\'s only view, the view itself, and a camera no other view looks through, draw nothing, and the receipt, views.list and what is wrong say so with why. ' +
  'A view that looks at the bench as a whole stands back to keep in frame the eye of each view whose frustum it draws, the whole way round that camera\'s orbit; not where it looks closely at a robot or a place, and not the eye of a view that draws a view\'s frustum itself, since two views cannot each show where the other stands (`eyeKept` in views.list). views.visibility says whether each eye is in frame';

/** How many changes the console holds for a later moment at once; one more is refused. */
export const MOST_HELD = 32;

/** How far ahead of now a change may be asked for, in milliseconds: ten minutes. A moment further off is refused. */
export const MOST_AHEAD_MS = 10 * 60_000;

/**
 * The methods the console answers, and what each takes and does. Said
 * here, between the renderer and the main process, because both tell of
 * them: the renderer to an agent on the link (`agent.describe`), and the
 * main process, as MCP tools, to an MCP client.
 */
export const METHODS = {
  'agent.describe': {
    params: 'nothing',
    what: `the methods there are, with what each takes and does. A site is a station with its own bench and recording; the site a call about one is for travels beside its parameters as "site" (an id from console.describe), and where none is named it is the first site's. A call that changes what the console shows answers with the change's receipt, and with nothing of the state after: { "receipt": { "change": its number, "by": "agent", "atMs": when it was made, "doneAtMs": when the screen shows it at rest, "changed": [each thing it altered, named as a read names it, with what became of it] }, "words": the same in a sentence }, and what it could not do in "problems" or "warnings"; what the console is now is read with a read. A call that changed nothing answers no receipt, and says so. A call that changes what the console shows may say when its change is to be made, as "atMs" beside its parameters where "site" is, never among them: a moment on the console's clock in milliseconds since the epoch, as "console.nowMs" gives it, ${MOST_AHEAD_MS / 60_000} minutes ahead at most. It is then held, and answered at once with no receipt: { "waiting": { "atMs", "method", "site"? }, "words" }. At its moment it is made as a call made then would be, checked then and not before, and gets its number then: console.changes lists what is held and says what became of each, console.wait with no change named waits for them, and console.restore drops them. At most ${MOST_HELD} are held, and none outlives the console reloading or restarting. A moment already past is made at once, with a warning of how long ago it was. A read takes no "atMs", and a command to a station never does: servos.move, servos.pose, servos.release, lamps.light, dogzilla.action and dogzilla.stop are made at once or not at all. Every answer, a refusal too, says beside its result when it is and what state the screen shows: "console": { "nowMs": the console's clock, "change": the number of the latest change, "drawn": the number of the change the screen has drawn, "waiting"?: how many changes are held, where any is }`,
  },
  'console.describe': {
    params: `{ "robot"?: one of the site's robots, by its label or its key, "camera"?: in place of a robot, one of the site's station cameras, by its label (its panel's title) or its key, ${DETAIL_WORDS} }; the site travels beside the call, and every site is told of where none is named`,
    what:
      'the console. In "summary": for each site a line of its station (connected or not, how old its readings are), whether Motion is allowed and where its timeline is; its robots by label with what each is, its cameras with what each shows (a thermal one with what its picture measures: "16.8 to 58.9 °C, centre 19.5 °C", or "no temperatures: not calibrated"), its Wi-Fi lamps with each one\'s light where it has any, and its lanes; the screen in a line; and what is wrong. With a robot named, the site\'s line and that robot; with a camera, the site\'s line and that camera, and in full that camera alone. ' +
      'What is wrong is one list, the same whichever read answers it, each read narrowing it to what it read: a sentence a problem, and in `wrong` what each is about as a read names it ("site", and "robot", "joint", "camera" or "panel"), so that the next read is of exactly that thing. It is what the console itself judges: a station not connected, readings gone stale, a queue that could not be read or is of a kind it cannot decode, what the bench warns of, a robot not drawn and why, what keeps a servo from being moved (an error, a fault, a voltage under its floor, heat, current at rest, no calibrated range, an old reading), a camera nothing places on the bench or whose panel shows no frame, a Wi-Fi lamp its station cannot reach, a panel that shows nothing, a panel that shows less than it holds (smaller than the least its kind needs, or a signals panel with lanes it has no height to draw), with both sizes, a bench view asked for a frustum it does not draw, with why, a site the tree places nowhere. "problems" is only that list, or that nothing is wrong. ' +
      '"full" is everything: its sites (each a station with its own bench and recording, by its id and label: its endpoint, every queue it showed in its latest frame, its robots and where they stand, its cameras and what each records (light, placed as a `camera`; heat, placed as a `thermal`; or a stream no component shows, placed as nothing), whether each shows live frames or, while the timeline is paused, a recorded one, and what a thermal camera\'s picture measures: the least, the most, the centre and the average of it in degrees Celsius where the camera is calibrated, with the moment of its frame, its signals, the lanes its `signals` component shows, each by its signal\'s id and by the name the lane shows it by (a servo\'s reading by its robot and joint: "Lamp shoulder"), and whether they are the console\'s own choice or as said (`lanesAutomatic`), and what is read off each servo bus: position, place, goal, speed, current, voltage, temperature, a motor at a time; and its Wi-Fi lamps (`lamps`), each by its address with whether its station reaches it and its light), the window, and the layout as it is. A site\'s recording says whether its timeline follows live, the window and cursor, `extent` (the history the console knows) with `extentKnown`, `shapeSampling` (the console is still sampling the shape of that history; it says nothing of what the station writes), and the station\'s clock offset',
  },
  'console.wait': {
    params: '{ "change"?: the number of a change, as its receipt gives it; where none is named, the latest and every change held for a later moment, "timeout"?: seconds; 5 by default, 0.1 to 120: enough for a change held, or a camera\'s walk to its point, that far ahead }',
    what: 'waits until a change is done, the latest where none is named: the moment its receipt gave as `doneAtMs` has passed (the panels done moving, robots glided to where they were put, a camera arrived at the first point of an orbit just set), the screen has drawn it, and nothing else on the screen is still on its way: robots and camera stands risen into place or still arriving, ghosts faded, each bench camera done moving to take in a changed bench. A camera walking its orbit on from its first point is not waited for (an orbit may walk for good). Says `done`, the `change` it waited for, how long it waited (`waitedMs`), when the screen shows that change at rest (`doneAtMs`; null for change 0, the console as found, and for a change no longer kept), and what was still on its way where the time ran out first (`still`: a change still gliding is said with the moment it ends). Where the drawing is failing (the graphics device rejecting what it is sent, or lost; a frame that throws), it answers at once, `done: false`, with what is wrong (`failing`): the screen then shows less than it was sent, or nothing. A screen still starting, or a renderer slow to answer (where software draws, or models are still being read), is waited for like anything else on its way, and said in `still`. A change not made yet is refused. Where no change is named, the changes held for a later moment are waited for too: it is done once nothing is held and the latest change, by then the last of them made, is done; where the time runs out first, `still` says each one held and until when, and `waiting` lists them. Where a change is named, that one alone is waited for. The link waits for this call as long as it was asked to last and five seconds more, so a wait that runs out answers what is still on its way, not that the console was late. `screenshot` waits for the latest change first by itself, and not for what is held: its caption says how many are',
  },
  'console.changes': {
    params: '{ "since"?: the number of a change: the changes made after it are answered; every change kept where none is named }',
    what: 'the changes made to what the console shows, in the order they were made, whoever made them: each with its number (`change`), who made it (`by`: "agent" over this link, "person" at the screen, "station" by what its connection did), when (`atMs`), when the screen shows it at rest (`doneAtMs`) and each thing it altered (`changed`), named as a read names it: a robot and a station camera by its label where no other of its site has the same and by its key where one has, either of which a call takes; lanes by their signals\' ids, with the names the lanes show in the sentence beside them; and `words`, the same as a list, one line a change. A change is anything that alters what the console shows: the tree, a bench, the lanes, a timeline, a view or its camera, the library, the sites, Motion allowed or withdrawn, a servo moved by an agent. A read is no change, nor are the station\'s frames arriving; the console as it was found is change 0. The latest 500 are kept: where older ones that were asked for are gone, `dropped` says their numbers, from and to. One continuous gesture of a person (a drag along a timeline) is kept as the one change it came to, so a number may be missing between two that are kept. Every answer says the number of the latest, as `console.change`: ask with the last one read as "since" to learn what a person did meanwhile. A number no change has yet is refused: a console started again counts from 1. A change that was asked for a later moment says the moment asked for (`forMs`), and its line how late it was made; what of it could not be done is its `problem`. One that could not be made at its moment, refused then or with nothing to change, is an entry all the same: it altered nothing (`changed` is empty) and its `problem` says why. `waiting` lists the changes still held, in the order of their moments, each { "atMs", "method", "site"? }; `words` says them after the changes',
  },
  'console.restore': {
    params: '{ "to": the number of a change, as its receipt gives it; 0 for the console as it was found when it started }',
    what: 'puts the screen\'s arrangement back as it stood after that change, as one change of its own: the tree, the kinds defined on the way, and each site\'s bench, view cameras, lanes and timeline, each where it is not as it stood then. It is the one way back. To take a change back, restore to the number before it: the receipt\'s `change` minus one, where that one is still kept (console.changes lists the ones that are; a refusal says which is). A restore is itself a change with its own number, so restoring to the number before it puts back what it undid. The receipt lists everything it put back, each with the changes after "to" that altered it and who made each: it puts a person\'s changes back as it does the agent\'s, and says so. Never put back: which sites are attached (a site attached since is left as it is and one taken out since is not attached again; either is said, in `warnings` too, by its id), whether Motion is allowed, and where any servo is. So 0 does not reach a site attached after the console opened, from its form or with sites.add: to put the screen back as you found it, restore to the `change` in the `console` of your first answer. Lanes that were the console\'s own choice then are its choice again, and it chooses anew: they may not be the ones it chose then. Refused for a change not made yet, and for one whose arrangement is no longer kept: the latest 500 changes\' are, and 0 always is. It drops every change held for a later moment, unmade: each was asked for over the arrangement it goes back from. Its receipt says each one dropped, `dropped` lists them ({ "atMs", "method", "site"? }), and they stay dropped whatever is restored after. Where the console is as it stood then already, nothing changed, unless something was held: dropping it is then the change. It answers at once: wait for what it set gliding with console.wait',
  },
  'library.list': {
    params: `{ ${DETAIL_WORDS} }`,
    what:
      'the library, which is the console\'s own and no site\'s. In "summary": the kinds of component that may be placed, a line each with its name, what it is keyed by and what it shows; the parts a kind made on the way is built of; and the orbit\'s presets and viewpoints, the shots and their framings, by name. Nothing of the library is ever wrong: "problems" says so, and how many things are wrong elsewhere. ' +
      '"full" is everything of each: the kinds of component that may be placed, with the queues each needs, the least room each takes and the options each takes (a thermal camera\'s palette, among others), and for a kind defined on the way what it is made of; the parts such a kind is made of; and the camera orbit: its named viewpoints, its selectable presets and their orbits, its fields and their defaults, and the cinematic shots a view camera may be given',
  },
  'component.define': {
    params:
      'a kind of component made on the way: { "name": "servo-panel", "what": "one sentence", "of"?: "robot" | "nothing", "title"?: "Servos of $label", "min"?: { "w", "h" }, "parts": a part, or a row or a column of them, as a tree is written }. A part is { "readout": { "signal" | "bus", "motor", "field" } } | { "bars": { "signal" | "bus", "motor"?, "field" | "fields"?, "min"?, "max"? } } | { "table": { "signal" | "bus", "motor"?, "field" | "fields"? } }, each with a weight and a min. "signal" is a signal\'s id; "bus" is a robot\'s key with "bus:" left off, or "$key" for the key of the placed component; a field is position, place, goal, speed, current, voltage or temperature. "of": "robot" places it once for each robot, by its key',
    what: 'puts the kind in the library, where it is placed like any other: { "kind": "servo-panel", "key": "bus:…" }. Nothing in it is code: it says which signals each part shows, and the console draws them',
  },
  'component.remove': {
    params: '{ "name": "servo-panel" }',
    what: 'takes a kind made on the way out of the library; not while a component of it is on the screen, and not a kind the console was built with',
  },
  'layout.get': {
    params: `{ ${DETAIL_WORDS} }; with a site beside the call, that site's panels alone`,
    what:
      'the tree of station. In "summary": its line drawing, each panel on a line by its name (its kind, and its key where it has one: what a call names a panel by) with the share it asked for, the size it was given and the title it shows, for a panel that shows nothing, why, and for one that shows less than it holds, what; then what is wrong on the screen: ' +
      `${WRONG_WORDS}. "problems" is only that. ` +
      '"full" is the tree as JSON, the drawing with the size each component was given, and each panel ("panels": its name, its title, its rectangle on the screen, and in "empty" why it draws nothing where it draws nothing). A change to the tree answers its receipt; this is where the tree after it is read',
  },
  'layout.set': {
    params: 'a whole tree: { "row": [...] } or { "column": [...] } of components ({ "kind": "...", "key": "...", "site": "...", "options": { ... }, "weight": 2, "min": 200 }), with weight, min and gap on splits. A component\'s "site" is the id of the site it is in; left out, the first site\'s. Where a kind is placed once for each robot or station camera, its "key" is the robot\'s or the camera\'s key ("bus:…", "camera:…") or its label on the screen ("Lamp"); the tree keeps the key',
    what: 'shows that tree from now on, if every component in it can be placed. Its receipt has an entry for each panel the change altered, named as a receipt names a panel (`site`, `panel`, and `view` for a bench): placed, taken off; or, for one on both screens, each option said anew, "moved" with what it now stands right or left of in a row, or below or above in a column (and in which site\'s part of the screen, where that is another site\'s), and its share or least size with what it was ("its share is now 2 (was 1)"). A panel that stands elsewhere only because another was placed or taken off did not move. A panel the change leaves showing less than it holds is named too, with what it does not show, as with every change to the screen. A tree that shows the same screen as the one shown (a weight of 1, no least size or the default gap written out) changes nothing; one that only gives a row or a column other room says the panels are arranged anew. The MCP tool `layout_set` takes the tree under "tree" ({ "tree": { "row": [...] } }); on /rpc the tree is the params itself, not wrapped',
  },
  'layout.place': {
    params:
      `{ "kind": a kind of the library, "key"?: which one, where the kind has several, "options"?: { name: value, ... } as the kind takes them, "beside"?: a panel on the screen, "besideSite"?: the site that panel is in, where it is not the call's, ${SIDE_WORDS}, "weight"?: its share of the row or column it lands in, 0.01 to 1000; 1 where none is said }. ` +
      `The site beside the call is the new component's. Where a kind is placed once for each robot or station camera, "key" is the robot's or the camera's key ("bus:…", "camera:…") or its label on the screen ("Lamp"), and the tree keeps the key; a bench view's key is a name of your own. ${PANEL_WORDS}`,
    what: 'puts a component that is not on the screen on that side of a panel that is: into the panel\'s own row or column where that divides the way the side is on, and round the panel in a new split where it does not. Without "beside" it goes beside the whole screen. Refused where the component cannot be placed (library.list says what each kind needs), and where it is on the screen already: layout.move moves it',
  },
  'layout.move': {
    params: `{ "panel": the panel that moves, "beside"?: the panel it goes beside, "besideSite"?: the site that one is in, where it is not the call's, ${SIDE_WORDS}, "weight"?: its share where it lands, 0.01 to 1000; the one it had where none is said }. ${PANEL_WORDS}`,
    what: 'takes a panel out of where it is and puts it on that side of another, with its options; without "beside", beside the whole screen. What it leaves takes up its room. The least size it was given ("min") stays behind, being a size along the row or column it left: layout.resize says one where it lands',
  },
  'layout.swap': {
    params: `{ "panel": one panel, "with": the panel it changes places with, "withSite"?: the site that one is in, where it is not the call's }. ${PANEL_WORDS}`,
    what: 'has two panels change places: each takes the place and the share the other had',
  },
  'layout.remove': {
    params: `{ "panel": the panel that goes }. ${PANEL_WORDS}`,
    what: 'takes a panel off the screen, and what is left takes up its room. The last panel of the screen is not taken away: layout.replace puts another in its place',
  },
  'layout.resize': {
    params: `{ "panel", "weight"?: its share of its row or column beside its siblings', 0.01 to 1000, "min"?: the least it is given along that row or column, in pixels, 0 to 100000 }; one of the two at least. ${PANEL_WORDS}`,
    what: 'changes how much room a panel takes beside its siblings; nothing else in the tree moves',
  },
  'layout.options': {
    params: `{ "panel", "options": { name: value, ... } as the panel's kind takes them (library.list in full says which), "merge"?: true to add them to the options the panel has; without it they are all it has }. ${PANEL_WORDS}`,
    what: 'gives a panel its options: a thermal camera its palette, the recordings band its sites. A bench view\'s camera and frustums are options too, and views.view sets them by the view\'s name; what its frustums come to is said in the receipt, whichever call sets them',
  },
  'layout.replace': {
    params: `{ "panel": the panel that goes, "withKind": the kind that comes in its place, "withKey"?: which one, as layout.place takes "key", "withOptions"?: { name: value, ... } as that kind takes them, "withSite"?: the site the new component is in; the call's where none is said }. ${PANEL_WORDS}`,
    what: 'puts another component where a panel is, with the panel\'s share of the screen. Refused where the component cannot be placed, and where it is on the screen already: layout.swap has two panels change places',
  },
  'sites.add': {
    params: '{ "address": "robot.local:8889" }',
    what: 'attaches the console to another station, as a site of its own: the address is what a person types in the console\'s form. A port may be left out, and the console tries the station\'s default and the usual proxy ports, plain and secure, at once. It connects by itself, and console.describe says how it stands; the receipt names the new site by the id it is known by from then on (`changed[].site`). No command is sent to the station',
  },
  'sites.remove': {
    params: 'the site, by its id as "site": over MCP it is the tool\'s argument; on /rpc it travels beside the parameters. It must be named',
    what: 'takes a site out of the console, letting its station go; what the tree placed in it is placed nowhere until the tree changes. The site must be named: the first is not removed by leaving it out',
  },
  'sites.seek': {
    params: '{ "toMs": a moment on the console\'s clock, in milliseconds since the epoch, or "ago": seconds before now, counted on the console\'s clock as the seek is made; exactly one of the two, "sites"?: [id, ...] }; every site where none is named',
    what: 'puts the cursor of each site at that moment, each by its own station\'s clock as the console has measured it, pausing what followed live; a moment outside a site\'s window moves the window to hold it. The same as a drag on the recordings band. The moment to show is "toMs" or "ago", and never "atMs", which says when a change is to be made. The receipt says the moment each site shows as a time of day and in milliseconds on its station\'s clock. A site that could not be sought is said in `warnings`',
  },
  'sites.live': {
    params: '{ "sites"?: [id, ...] }; every site where none is named',
    what: 'has each site follow its station live again',
  },
  'signals.pin': {
    params:
      `{ "signals": [signal, ...], "only"?: true }, or { "signal": signal } for one, or ${READING_WORDS}; the site travels beside the call. ${SIGNAL_WORDS}`,
    what: 'shows each signal as a lane of the site\'s `signals` component, after the lanes there are, as a person pins one in the Signals list; a servo\'s reading is a signal here like any other. "only" takes every other lane away and leaves these, in the order named. A site has room for 8 lanes; what cannot be pinned is said, and the rest are. Where the lanes were the console\'s choice, those it chose stay beside the ones pinned, as said from now on, and the receipt says so; "only" shows the ones named alone. The receipt names each lane by its signal\'s id, which a call takes, and its sentence by the name the lane shows. A lane\'s trace is the window\'s history and the live samples, so a moment sought with sites.seek shows on it. console.describe says the lanes there are, and whether they are the console\'s own choice (`lanesAutomatic`): a lane pinned or unpinned makes them as said, and the console chooses them no more until signals.unpin names nothing',
  },
  'signals.unpin': {
    params: `{ "signals": [signal, ...] } or { "signal": signal }, each named as signals.pin takes it, or ${READING_WORDS}; or nothing, for the lanes to be the console's choice again`,
    what: 'takes those lanes off the site\'s `signals` component. With no signal named, the lanes go back to automatic: the ones that were said go and the console pins the signals that move the most, as it does for a station nobody has pinned a lane of; at once where it has seen enough of the station, and else once it has. What it chooses now may not be what it chose before. An empty list is refused: it names nothing, and is not the same as naming none',
  },
  'signals.history': {
    params:
      `{ "signals": [signal, ...] (one to 8) or { "signal": signal }, each named as signals.pin takes it, or ${READING_WORDS}; ` +
      'the stretch as "ago": seconds before now, counted on the console\'s clock as the read is made, as sites.seek counts them, and read from then until now; or as "fromMs" and "toMs", moments on the console\'s clock in milliseconds since the epoch, as sites.seek takes "toMs"; or as "fromFrame" and "toFrame", frames of the recording as a step gives them; the whole recording where none is said; "samples"?: 2 to 60, 30 by default; ' +
      `${DETAIL_WORDS} }`,
    what:
      'what each signal was over a stretch of the site\'s recording, read back from the station; the screen does not change. In "summary": a sentence a signal, and beside it each signal with the name its lane shows it by ("label"), the first and the last, the least and the most and when each was, and its first and last change ("firstChange", "lastChange": when it began to move, and when it came to rest), each change with the two moments and the two frames it fell between; no samples. A servo\'s position of a joint the console has a description of is given in degrees by the description beside its ticks, in the sentence ("2048 ticks (0.0°)") and in each value ("valueDeg"; a change\'s "fromDeg" and "toDeg"); where the joint has no angle, its name in the sentence and "noAngle" say why. Then what is wrong with the joint it read, where it named one by "robot" and "joint", and else with the site\'s station: ' +
      `${WRONG_WORDS}. "problems" is only that, and reads nothing of the station. ` +
      '"full" adds to each signal its evenly spaced samples ([moment, value], the value null where none was recorded; [moment, value, degrees] for a joint\'s position given in degrees), its largest changes ("steps"), where in the stretch it was recorded ("recorded") and the servo it is a reading of. Every moment is on the console\'s clock, as sites.seek takes it. A station may keep a queue for less time than its recording (one kept a servo bus for its last few minutes of a day): a value is null where none was kept, and "recorded" says how many samples hold one, the first and last that do, and the empty sample before the first ("beganAfter"): read from that one\'s frame on to see where its record begins. A change that came and went between two samples is not seen: to find when something happened, read the whole recording, then a change\'s frames ("fromFrame", "toFrame"), and so on until "framesApart" is 1 and the change is between two neighbouring frames; its "toMs" is then the moment to seek. One read at a time per site, each a sampled read of the station\'s index and of each queue once: a sample costs a real station a tenth of a second or more, more while the timeline reads its own overview, so the default takes some seconds and 60 can take most of the time an answer is waited for. A read the console did not answer in time goes on; the same call asked again within a minute is answered from it, as soon as it is in, but a stretch said as "ago", which is read anew once its read is in, since now has moved on',
  },
  'layout.reset': { params: 'nothing', what: 'leaves the tree to the one made from what is connected; like any change, it is taken back with console.restore to the number before it' },
  'bench.describe': {
    params: `{ "robot"?: one of the site's robots, by its label or its key, "link"?: with "robot", one of its links by name, ${DETAIL_WORDS} }; the site travels beside the call`,
    what:
      'the site\'s bench. In "summary": where each thing is, in words, a line a robot and a line a station camera, in the bench\'s own frame (x to the operator\'s right, y up, z towards the operator), a placed station camera with which way it looks in the bench\'s words and, on a robot, in that robot\'s own (left, right, forward and back as the robot faces, as it stands now), and which robot drives which; of one robot, the cameras on it and its links by name where one is named; then what is wrong on the bench: ' +
      `${WRONG_WORDS}. "problems" is only that. ` +
      '"full" is the bench as the console sees it: every robot the station has with what it is taken to be, where it is (its place, and the links a thing may be placed on), where each fact came from (the station, the console\'s default, or what someone said), its motors, what it is made of ("materials", as said, and the "parts" a material may be said for); the cameras and where each is, a placed one with which way it looks (`faces`: "bench", the direction in the bench\'s frame, "said", it in the bench\'s words, and "robot", for one on a robot, that robot\'s key, label and words; or "why" that is not known), with a line a camera in the words; and the bench in words, where each thing ended up said in the words of the frame it is in, and what a thing is said to be made of that the style the bench is drawn in does not show. ' +
      'And for each robot its link frames ("frames"), at the pose it is drawn in now: for each link, from the base outwards, where the origin of the link\'s frame is ("at", in metres) and where its x, y and z axes point, as unit vectors in the bench\'s frame ("x", "y", "z") and in a few words ("said": "x points right, y points up, z points towards the operator"); the words have a line a link. A robot the console cannot place has "why" in their place: it has no description of it, has not read it yet, or the robot is on something that is not there. ' +
      'With a link named, that link alone, in a few lines: where its origin is, and where its axes point, as unit vectors, in the bench\'s words and in the robot\'s own; in full with its frame beside them (`frame`, as "frames" has it, and "robotSaid"). A robot\'s point is the link its description names as the robot\'s own, with the axis of it that points: the Lamp\'s is its head, and its light shines along the head\'s -z, the way the shade opens; servos.list says where it is and servos.plan plans for it',
  },
  'bench.place': {
    params:
      `{ "thing", "on"?: "bench" (the default) or a robot by its label or its key, "link"?: a link of that robot by its name, as bench.describe in full lists them, "at"?: { "x", "y", "z" } in metres, "up"?: { "x", "y", "z" }, "front"?: { "x", "y", "z" } }. ${THING_WORDS}`,
    what:
      'says where a thing is and which way it is turned, whole: what the call leaves out is the default, and a call that names the thing alone puts it back where the console stands it (a camera nothing places is on no bench, and shown live only). ' +
      'A place is in the frame of what the thing is on, each frame an origin with y its up and z its front: the bench (the middle of its floor, x to the right, y up, z towards the operator), a robot (the underside of its base on its first joint\'s axis, y its up, z the way it faces, x its left), or one of that robot\'s links (the link\'s own frame, which moves with it). ' +
      '"at" is where the thing\'s origin is (a robot\'s the underside of its base, a camera\'s its lens); left out, a robot on the bench stands at its default spot and anything else at the origin of what it is on. ' +
      '"up" is where its top points and "front" where it faces (a camera looks along its front), each a direction of any length: both said, the up is kept and the front squared to it; one said, the other turns with it the shortest way from upright and facing +z; neither, it is upright and faces +z. ' +
      'A robot on a wall has its up out of the wall; on a ceiling, { "x": 0, "y": -1, "z": 0 }. Refused: a link the robot has not, a robot on itself, or on a ring of robots each on the next. A thing on a link moves with it, and bench.describe says in words where each thing ended up',
  },
  'bench.set': {
    params:
      `{ "thing", "label"?: what the screen calls it, up to 64 characters, "hidden"?: true | false, and for a robot "model"?: "so101" | "elrobot" | "lamp" | "unknown" | "none", "role"?: "leader" | "follower" | "standalone", "jointMotors"?: [the id of the motor that drives each joint, in the order of the robot's description] }; one of them at least. ${THING_WORDS}`,
    what: 'says what a thing on the bench is: what it is called, whether the console shows it, and for a robot its model, its role and which motor drives each joint. What the call does not name stays as it is. Every fact bench.describe gives in full says where it came from: the station, the console\'s default, or what someone said',
  },
  'bench.paint': {
    params:
      `{ "thing", "link"?: one of a robot's links by its name, as bench.describe in full lists them, "part": ${ROBOT_PARTS.map((part) => `"${part}"`).join(' | ')}, ${MATERIAL_FIELDS.map((field) => `"${field.name}"?`).join(', ')} }. A robot has "body" (its printed parts), "servos" and "plate" (what it is fixed by); a link has "body" and "servos"; a station camera has "body". The part's material is said by its fields, each by its name: ${fieldsWords()}. They are the names bench.describe in full gives a material's fields by, and a material it gives as a colour on its own is its "baseColor". A colour is ${COLOUR_WORDS}. ${THING_WORDS}`,
    what:
      'says what one part of a thing is made of, as the bench really is: an arm printed in orange, with black servos. A call names the one part it paints, the robot\'s or the camera\'s own or with "link" that link\'s, and says its material whole: a field it leaves out is as it would be without it (a link\'s part takes it from the robot\'s, the plate from the servos\', the rest from the theme), and a call that says no field takes the part back, a link\'s to the robot\'s and the robot\'s to the theme\'s. What is said of every other part stays. ' +
      `How the bench is drawn is the person's choice, and each style draws what it can: ${stylesWords()}. A camera is drawn flat and shows its colour only, which is also the dot before its name on its picture; bench.describe in full says what a thing is said to be made of that the style does not show`,
  },
  'bench.remove': {
    params: `{ "thing" }. ${THING_WORDS}`,
    what: 'takes back everything that was said of a thing: what it is called, what it is, where it is and what it is made of are the console\'s own reading again. The thing itself stays on the bench for as long as its station has it',
  },
  'bench.link': {
    params: '{ "from": the robot that leads, "to": the robot that follows }, each by its label on the screen or its key',
    what: 'says that one robot drives another, as a leader does the arm that follows it',
  },
  'bench.unlink': {
    params: '{ "from", "to" }, as bench.link takes them',
    what: 'takes back that one robot drives another',
  },
  'bench.reset': {
    params: 'nothing',
    what: 'takes back everything that was said of the site\'s bench: every robot, every camera and every link is the console\'s own reading again. Like any change, it is taken back with console.restore to the number before it',
  },
  'servos.list': {
    params: `{ "robot"?: one of the site's robots, by its label or its key, "joint"?: a joint of that robot, by its name or its number, "towardX"?, "towardY"?, "towardZ"?: a place in metres in the bench's frame, to say each robot's point against, ${DETAIL_WORDS} }; the site travels beside the call, and every site is listed where none is named`,
    what:
      'the servos of the site, or of every site where none is named; of one robot\'s bus, or of one joint\'s servo, where one is named. In "summary": a line a site (whether Motion is allowed, its station\'s connection, how old its readings are), a header a bus (the robot on it, the bus by its adapter serial, how many servos) and a line a joint: its name, where its servo is in ticks and in degrees by the description, whether it is free or holding (said once at the robot\'s header where every joint is the same), and which way more ticks move it on the bench in a few words ("more ticks tip the head back"; "more ticks turn it left", the way it faces, for a joint about the robot\'s up), more degrees going the same way except where it says "more ticks (fewer degrees)"; a joint of a robot the console has no description of by its number and its motor, in ticks. Then what is wrong with those servos: ' +
      `${WRONG_WORDS}. "problems" is only that. ` +
      '"full" is every register: every servo bus on the site, or on every site where none is named, by its adapter serial and port, with the label of the robot the bench has on it (`label`), and each motor\'s position, goal, calibrated range, torque, moving, status, current, voltage, its own voltage floor and temperature, the reading\'s age and any error, the robot and joint it drives where the bench knows it (`robot` its key, `joint` its number counted from 1 at the base), and whether a person has allowed agents to move this site\'s servos. Where the console has a description of the robot, a motor has its joint\'s name too (`name`), the angle its position is by the description (`byDescription.angleDeg`: the angle the joint is drawn at, the description\'s limits laid over the servo\'s calibrated range, and never a measurement; `bottomDeg` and `topDeg` the angles at either end of the servo\'s calibrated range; `byDescription.why` says why it has none, as before a console has drawn the robot) and which way a few more ticks move it on the bench (`turns`), in the robot\'s own directions (x its left, y its up, z the way it faces, as bench.place has them) for the pose it is drawn in now, so the words may change as it moves: a joint about the robot\'s up turns what it carries to the robot\'s left or right (counterclockwise or clockwise seen from above); any other tips the last link it carries, by name, the way that link\'s end goes ("tip the head back and a little up"), or, where that end is on the joint\'s axis, turns it about the axis with the side that faces up going one way; where that is not known, why (a robot the bench does not draw, a joint the description does not have). `words` has a line for each such joint, with the angles it goes between by the description. A robot is named in a call by its label or its key and a joint by its name or its number. `station` is the station\'s own connection (idle, connecting, connected, reconnecting, disconnected); `readings` says whether its latest frame is fresh enough to move from and how old it is, which is not the same thing. A motor whose torque is off has `goal: null` and `goalHeld: false`: the goal register is stale then, not a command of zero. A robot\'s point is the link its description names as the robot\'s own, with the axis of it that points: the Lamp\'s is its head, and its light shines along the head\'s -z, the way the shade opens. Of a robot whose description names its point, a read of the robot (not of one joint) says where the point is, in metres in the bench\'s frame and over its floor, and which way its axis points, in the bench\'s words and in degrees below level; with a place ("towardX", "towardY", "towardZ"), how far the place is and how many degrees the axis is off it. In full each such bus has the same as `point`: `link`, `axis`, `word`, `at`, `heightM`, `points` (the axis as a unit vector), `pointsSaid`, `belowLevelDeg`, and `toward` with `distanceM` and `offDeg`',
  },
  'servos.move': {
    params:
      '{ "robot": "Lamp", "joint": "shoulder", "byDeg": 5 } or { "bus": "5A00000001", "motor": 1, "to": 2047 }. The servo is named by "robot" and "joint", or by "bus" (the adapter serial, or the bus key or port, servos.list shows) and "motor" (the servo\'s id on it); not by both. ' +
      `${ROBOT_WORDS}. ` +
      'Where it goes is said once, as exactly one of "to" (an absolute position in the servo\'s ticks, 0..4095), "by" (a signed step in ticks), "toDeg" (an angle in degrees by the robot\'s description, inside the joint\'s range there) and "byDeg" (a signed step in degrees of the servo\'s own turn, positive toward the joint\'s upper limit by the description, which is fewer ticks where the description runs the joint against its servo; servos.list says which way more ticks move it on the bench); "speed" is 10..150 steps a second (80), "acceleration" 1..20 (6), "torque" 50..400 of the servo\'s 1000 (300)',
    what: 'moves one servo a little and slowly, inside its calibrated range: at most 64 ticks (about 5.6 degrees) a call. The measured pose is written first and checked for a jump; the move is watched for current, temperature, voltage, status and direction, and the shortfall a servo\'s control leaves is nudged out to within a tick, three nudges at most (a joint they bring no nearer than 4 ticks is taken as there). The voltage floor is the servo\'s own where it is higher, or 4.5 V on a 5 V (leader) bus and 11 V on a 12 V one; servos.list shows the floor it used. The motor is left holding at the pose it reached with torque on; call servos.release to let it go. A joint outside its range may only be walked toward the range. Refused where a person has not allowed motion for the site, where the range is not calibrated, where the servo reports a fault, or where its reading is older than 1.5 s. Degrees are made ticks first, and every bound here is of the ticks they came to: a step in degrees needs the console\'s description of the robot, for which way the joint goes; an angle needs the description\'s limits and the servo\'s calibrated range too, which the console has once it has drawn the robot, and is the angle the joint is drawn at, never a measurement. An angle outside the joint\'s range by the description is refused with the range, and a step under half a tick as a step of nothing. What a call names is found before anything else: a robot or a joint that is not there is refused with the ones there are, whether or not motion is allowed. The answer names the robot and the joint as a call takes them (`robot`, `joint`), and beside `from`, `to` and `settled` in ticks gives the step in the servo\'s own degrees (`stepDeg`) and the angles by the description (`byDescription`: `fromDeg`, `toDeg`, `settledDeg`, or `why` the joint has none)',
  },
  'servos.pose': {
    params:
      '{ "robot": "Lamp", "poses": [{ "shoulder": 2400, "elbow": 1900 }, { "shoulder": 2440, "wrist": 2010 }] } or { "bus": "5A00000001", "poses": [{ "1": 2400, "3": 1900 }, { "1": 2440, "2": 2010 }] }: the servos are one robot\'s, named by "robot" or by "bus" as for servos.move; "poses" is a list of 1..12 poses, each an absolute target in ticks for some of its joints, each by its name in the robot\'s description or by its motor\'s id on the bus (a key of digits is a motor\'s id), taken in order. Or "posesDeg" in its place, never both: the same list with each target an angle in degrees by the description, each joint by its name ({ "robot": "Lamp", "posesDeg": [{ "shoulder": 80, "elbow": -20 }] }); the angles are made ticks before the motion sees them, as servos.move\'s "toDeg" is, so every bound is of the ticks they came to, and an angle outside a joint\'s range by the description is refused with the range and the pose it is in. Or "stepsDeg" in its place: each joint by its name to a step in the servo\'s own degrees from where it stands as the call begins, not from the pose before, signed as servos.move\'s "byDeg" ({ "robot": "Lamp", "stepsDeg": [{ "shoulder": 3 }, { "shoulder": 5 }, { "shoulder": 0 }] } goes out and back); or "plan" in its place: a plan\'s number, as servos.plan gave it ({ "plan": 4 }; the plan names its robot), its chain moved in chains of at most 12 poses, at most 36; exactly one of the four is said. A motor a pose leaves out stays where the pose before sent it. "speed" is 10..150 steps a second (80) for the joint that goes furthest in the chain\'s longest step, "acceleration" 1..20 (6), "torque" 50..400 of the servo\'s 1000 (300)',
    what: 'moves several servos of one bus together through a short chain of poses, and leaves them holding where the last pose put them. No pose may ask a joint for more than 64 ticks (about 5.6 degrees) from where the pose before left it, or from where it is for the first, and every target must lie inside the joint\'s calibrated range with an 8-tick margin; the console spaces nothing itself, and a pose of "stepsDeg" too far from the one before is refused with the pose, the joint and its step in degrees. Every pose is given about the time the chain\'s longest step takes at the speed asked, so poses spaced closer go slower: spaced closer at a gesture\'s ends, they ease it in and out. In each pose the joint that goes furthest goes at the pose\'s speed and the others slower, so that they arrive together; a joint that goes on the same way is given its next mark as it nears this one, so the chain flows, and one that turns back is given it only at rest. Every joint is armed at its measured pose, checked for a jump, and watched all the way for current, temperature, voltage, status and direction, as servos.move watches one; whatever stops one joint stops them all where they are, holding. The last pose\'s shortfall is nudged out to within a tick, as servos.move\'s is. A chain takes a few seconds, and may take a minute or two: the console waits up to 150 s for its answer, where other calls have 15. Refused where a person has not allowed motion for the site, and for anything servos.move refuses for one of its joints; a joint outside its range must be walked in with servos.move first. The answer is a move\'s, in a few lines: how many poses and how long, that it holds with torque on, the peak current and the hottest servo; then each joint by its name, its angles by the description from and to, the ticks it settled at, what it was asked where it settled elsewhere, and where it was read on the way where that went past its two ends by more than 4 ticks (a joint that went out and came back says so; "stayed" is said only of one that did not). Beside the words, its poses in the shape a pose is said in, each joint by its name (a bare bus\'s motors by id) to its ticks: `from`, `asked`, `settled`, its angles `settledDeg`, and `wentFurther` ({ "<joint>": { "least", "most" } } for each joint read past its two ends); `peakCurrentMa` by joint, and `hottestC`. A servo\'s registers are servos.list\'s. Of a robot whose description names its point, the answer ends with the point\'s line, as servos.list gives it (`point`). ' +
      'A plan is moved from where the robot stood when it was made: once any joint has moved more than 3 ticks from it, it is refused, with the change that moved it, and nothing moves. Its answer says, as the station\'s frames read the point on the way (`way.readings` of them), how far it went off the plan\'s way at worst, going on past the way\'s end along it not counted (`way.offM`), and where it ended against the plan\'s end (`way.end`: `offM`, how far; `pastM`, past it along the way where positive and short of it where negative; `sideM`, to the side); and how many times it stood still between chains',
  },
  'servos.plan': {
    params:
      '{ "robot": "Lamp", "byX": 0.01, "byY": 0, "byZ": 0, "keepLook": true } or { "robot": "Lamp", "lookX": 0.4, "lookY": 0.3, "lookZ": -0.4 } or { "robot": "Lamp", "toDeg": { "shoulder": 85 } } or { "robot": "Lamp", "asAt": 0 }: one goal for a robot, said in plain numbers. ' +
      'Where its point goes: "x", "y", "z", a place in metres in the bench\'s frame, or a step from where it is, "byX", "byY", "byZ" (a step not said is 0). Where its axis points: "lookX", "lookY", "lookZ", a place it points at, or "keepLook": true, as it points now, all the way. The two together, or either alone. ' +
      'Or a pose: "toDeg", joints by name to angles in degrees by the description (those it leaves out stay), or "asAt", the pose the robot stood in after a change (the number its receipt gave; 0 for as the console first read it for an agent); with "straight": true the point goes back in a straight line, its axis as it pointed then. ' +
      '"fixed": joints by name that stay as they are. "straight": false lets the joints go straight to the pose at the end, the point\'s way between them bending; a place is reached in a straight line where it is not said',
    what:
      'works out how a robot would move to one goal, and moves nothing: a chain of poses, numbered as a plan, that servos.pose moves by its number ("plan"). ' +
      `${POINT_WORDS} ` +
      'The joints are worked out from where its servos read now, inside each joint\'s range by the description and its servo\'s calibrated range with the motion\'s 8-tick margin, moving as little as they can and keeping off their limits; a straight line is followed in steps of at most 5 mm, each pose found from the one before, so that the arm keeps its shape, and no joint goes more than 2 degrees between two poses; a pose, or an aim alone, goes with the joints straight, none more than 56 ticks between two poses. ' +
      'The plan is checked all the way along as the joints will move between its poses, not only at them. It is the description\'s arithmetic: real servos settle a few ticks from where they are sent, and the answer says how far that moves the point along the plan; what the robot did is read after, with servos.list. ' +
      'The answer: the plan\'s number; how many poses, and in how many chains of at most 12 servos.pose moves it (the robot stands still a moment between two; a plan of more than 36 poses is sent as "posesDeg" in parts); how near it comes, all the way: the point from its line, or from its place at the end, and the axis from where it is to point; where a line cannot be followed inside the limits, how far it can and which joint stops it; how far each joint goes in all, its first step from where it stands and its largest between two poses; the joints that come within 2 degrees of where they may go; and where the point and its axis end. ' +
      'Beside the words: `reached`, `wayOffM`, `endOffM`, `aimOffDeg`, `settleM`, `followedM`, `steps`, `nearLimit`, `fromTicks` (where each joint stood when it was made), `from` and `to` in degrees, `point` (where it ends, as servos.list says it), and the chain as `posesDeg` and as `posesTicks`. ' +
      'A plan is for the robot as it stands when it is made: once it has moved, servos.pose refuses it, and it is planned again. It is not a change: it has no receipt, and nothing on the screen changes. Refused, with why, for a robot the console has not drawn from a description, and a place or an aim for one whose description names no point',
  },
  'servos.release': {
    params: '{ "robot": "Lamp", "joint"?: "shoulder" } or { "bus": "5A00000001", "motor"?: 1 }, named as for servos.move; every servo of the robot, or on the bus, where no joint or motor is named',
    what: 'lets go of a servo: the measured pose is written as the goal, then torque is switched off; the joint may move under gravity after. A motor already free is left alone, since a goal write would arm it. Refused where a person has not allowed motion for the site. The answer names the robot and each joint, with where it was let go in ticks and in degrees by the description (`byDescription`: `fromDeg`, `afterDeg`)',
  },
  'lamps.list': {
    params: `{ "lamp"?: one of the site's Wi-Fi lamps, by its address, ${DETAIL_WORDS} }; the site travels beside the call, and every site is listed where none is named`,
    what:
      `the Wi-Fi lamps of the site, or of every site where none is named; with a lamp named, that lamp alone. ${LAMP_WORDS}. ` +
      'In "summary": a line a site (whether Motion is allowed, its station\'s connection, how old its readings are, how many lamps it has), and for each lamp its address and its light: its mode ("off", or the look it shows), its colour and its brightness of 255; or that its station cannot reach it, with what its light last read. Then the modes the lamp knows, which are what lamps.light takes as "mode"; and what is wrong with the lamps. ' +
      `${WRONG_WORDS}. "problems" is only that. ` +
      '"full" has beside the words each site with its lamps: `lamp` (the address), `queue` (where its station records it), `online`, and `light` with `ok`, `mode`, `color`, `brightness` and `modes`. A station reads its lamps every few seconds (15 where nothing else is configured), so a light changed at the lamp itself is told after the next reading. A lamp\'s numbers (its joints, temperatures, signal strength) are signals of its queue, read with signals.history',
  },
  'lamps.light': {
    params:
      '{ "lamp"?: "192.0.2.10", "mode"?: "off", "color"?: "#ffaa00", "brightness"?: 120 }: the lamp by its address, as lamps.list gives it, which may be left out where the site has one lamp; and what its light is to be, one of the three at least. ' +
      '"mode" is "off", or another of the lamp\'s modes, which turns it on ("solid" is a steady light in its colour; lamps.list gives them all); "color" is "#rrggbb"; "brightness" is 0..255. What is left out stays as the lamp has it: a lamp turned off keeps its colour and brightness for when it is lit again',
    what:
      `sets the light of a Wi-Fi lamp: turns it off or on, or gives it a look, a colour or a brightness. ${LAMP_WORDS}. ` +
      'It is a command to the lamp\'s station, made by a person\'s leave as a move is: refused where a person has not allowed motion for the site. It is made at once, and takes no "atMs". ' +
      'The console waits for what became of it, 8 s at most. The answer says what the light is now and what it was (`light`, `was`: `mode`, `color`, `brightness`) as the lamp itself answered the command, and anything the lamp took otherwise than asked. A light that changed has a receipt; one that was so already has none, and says so. ' +
      'Refused, with why, where the station cannot reach the lamp, the lamp has no such mode, the station rejected the command, the lamp did not take it, or the station recorded no answer to it in that time. Only the light is set: nothing here moves a lamp',
  },
  'cameras.list': {
    params: `{ "camera"?: one of the site's station cameras, by its label on the screen, its key ("camera:…") or its unique id, ${DETAIL_WORDS} }; the site travels beside the call, and every site is listed where none is named`,
    what:
      `the format each station camera captures with, and the formats it offers: the cameras of the site, or of every site where none is named, whose frames are video; with a camera named, that camera alone. ${CAPTURE_WORDS}. ` +
      'In "summary": a line a site (whether Motion is allowed, its station\'s connection, how old its readings are, how many cameras), and for each camera its name and unique id and what it does now: capturing (with the exact active format reported on `usbvideo/rx` and its frame size); starting; disabled; or not capturing. Then the newest answered format command for it in the station\'s present run, and the names of its formats, which are what cameras.format takes as "format"; and what is wrong with the cameras. ' +
      'A camera disabled with "none" is reported explicitly on `usbvideo/rx` with its offered formats, so it stays listed even if it was disabled before this console connected. Stations without a `usbvideo/rx` queue list their cameras for reading only (`settable: false`). ' +
      `${WRONG_WORDS}. "problems" is only that. ` +
      '"full" has beside the words each site with its cameras: `camera` (its name), `key`, `label`, `queue`, `uniqueId`, `product`, `settable` (whether the station has `usbvideo/rx` and this camera reports format control on it, covering both `usbvideo` and Raspberry Pi `ov5647` cameras), `recorded` (whether the station\'s latest frame has its video queue), `state` ("capturing", "starting", "stopped" or "unread"), `disabled`, `activeFormat`, `frame` (`width`, `height`), `lastCommand` (`mode`, `format`, `frameSkip`, `resizeTarget`, `outcome`, `error`), `formats` (each with `name`, `width`, `height`, `framesPerSecond`) and `formatsOfFrameSize`',
  },
  'cameras.format': {
    params:
      '{ "camera"?: "Camera 1", "format": "MJPG 1280x720 30 fps", "frameSkip"?: 0, "resizeTarget"?: 0 }: the camera by its label on the screen, its key or its unique id, as cameras.list gives them, which may be left out where the site has one camera; and what it is to capture with. ' +
      '"format" is one of the camera\'s formats by its name, as cameras.list gives them; or "automatic", which restores the station\'s configured format selection, resize target and frame skip; or "none", which stops its capture. ' +
      'For a manual format, optional "frameSkip" (frames skipped between kept frames, default 0) and "resizeTarget" (short-edge pixels, 0 disables resizing, default 0) override the station config on the fly',
    what:
      `sets the format a station camera captures with: one of the formats it offers, the station's own choice, or none. ${CAPTURE_WORDS}. ` +
      'It is a command to the camera\'s station, made by a person\'s leave as a move is: refused where a person has not allowed motion for the site. It is made at once, and takes no "atMs". ' +
      'A manual format ignores the station\'s configured resize target and frame skip unless "frameSkip" or "resizeTarget" is passed in the call (both default to 0: keep every frame, no resize); "automatic" restores the station\'s original config. ' +
      'A format change restarts only that camera for a moment without interrupting other cameras on the station. ' +
      '"none" disables the camera: the station stops its capture and publishes disabled state on `usbvideo/rx`. Undo it with "automatic" or one of its formats, naming the camera by its unique id or label. The station keeps format control in memory only, and captures every camera by its own choice after it restarts. ' +
      'The driver answers every command by `command_id` on `usbvideo/rx` (`ET_COMMAND_SUCCESS`, `ET_COMMAND_REJECTED`, or `ET_COMMAND_FAILED`). The console waits up to 12 s on `usbvideo/rx` without reading video frames and returns the station\'s answer (`capturing`, `format`, `asAsked`, `frame`, `waited`, and a receipt), or reports the station\'s rejection/failure reason. ' +
      'Refused, with nothing sent, where the station has no `usbvideo/rx` queue, the camera offers no such format, the camera is not one the station\'s usbvideo driver records, it is disconnected, or it is disabled already and "none" is asked',
  },
  'kinematics.models': {
    params: 'nothing; the site travels beside the call',
    what:
      'the models the site\'s station solves inverse kinematics for: each by its id, with its joints by name in the order of its description and the range of each (degrees for one that turns, metres for one that slides), the link that is its tip, the point of that link a place is for (`tipPoint`, with the station\'s words on what it is and how the link\'s axes lie, `comment`: a lamp\'s is the centre of its light), where the station\'s web interface serves its description (`webPath`), and whether the station has shapes to check it against itself and its table (`collisionChecked`). ' +
      'A model is a robot\'s description as the station holds it, not a robot of the bench: the one that is a robot there has its joints\' names. A station without the solver has none',
  },
  'kinematics.solve': {
    params:
      '{ "model": "elrobot-follower", "x": 0.05, "y": 0.2, "z": 0.1, "robot"?: "Arm" } or { "model", "x", "y", "z", "quaternion"?: [x, y, z, w], "fromDeg"?: { every joint by name: degrees }, "avoid"?: "none" | "self" | "self-and-table", "toolX"?, "toolY"?, "toolZ"? }. ' +
      '"x", "y", "z": where the model\'s point goes (kinematics.models says what it is), in metres in the frame of the model\'s base link as its description has it, which is the robot\'s own frame and not the bench\'s. "quaternion": how the tip link is turned there; left out, the place alone is solved for, which reaches more. ' +
      '"toolX", "toolY", "toolZ": a step from the model\'s point, in the tip link\'s frame, to a point that goes to the place in its stead, as the tips of a gripper\'s jaws. ' +
      'The pose it starts from, said once: "robot", one of the site\'s robots as it stands now, its joints taken by the model\'s names; or "fromDeg". "avoid": left out, everything the station has shapes for',
    what:
      'asks the site\'s station for the joints that put a model\'s tip at a place, and moves nothing. The station solves, with its own solver; the console only asks and says what it answered. ' +
      'It is a question, written to the station\'s command queue for its solver alone, so it does not stand behind Motion; it is not a change, and has no receipt. ' +
      'For a model the station has shapes for, it answers only joints at which the robot touches neither itself nor its table; with a pose to start from, the whole motion from that pose is checked too (`pathChecked`), as the one where all joints move in proportion, each the same part of its way at every moment. Without a pose only the joints at the end are checked, and not the way there. For a model without shapes no collision is checked, and a pose given is only where the search starts. ' +
      'The check knows the robot and its table, and nothing else on the bench: not what stands there, what is held, or a cable. ' +
      'The answer says its `status`: "converged", with the joints in the model\'s order (`joints`) and by name in degrees (`toDeg`, which servos.plan takes as a pose), how near the tip comes (`positionErrorM`, within 3 mm; `angleErrorRad`, within 2 degrees) and what was checked; "collision", with the two parts that would touch (`collision`) and how far along the motion (`collisionAt`, 0 to 1); or "no-convergence", which does not show the place is out of reach. ' +
      'Refused, with why, where the station has no solver or no such model, what is asked is malformed or outside a joint\'s range, the robot named has not the model\'s joints, the station rejected the command or had too many waiting, or it recorded no result in 10 s',
  },
  'kinematics.pose': {
    params:
      '{ "model": "elrobot-follower", "robot": "Arm" } or { "model", "atDeg": { every joint by name: degrees }, "toolX"?, "toolY"?, "toolZ"? }. ' +
      'The pose asked about, said once: "robot", one of the site\'s robots as it stands now, its joints taken by the model\'s names; or "atDeg", every joint of the model by its name to its angle in degrees (metres for one that slides). ' +
      '"toolX", "toolY", "toolZ": a step from the model\'s point, in the tip link\'s frame, to a point whose place is said in its stead, as the tips of a gripper\'s jaws',
    what:
      'asks the site\'s station where joints put a model\'s point and how they turn its tip link: kinematics.solve the other way, and it moves nothing. The station works its description forward; the console only asks and says what it answered. ' +
      'It is a question, written to the station\'s command queue for its solver alone, so it does not stand behind Motion; it is not a change, and has no receipt. ' +
      'The answer has `position` (`x`, `y`, `z`, metres) of the model\'s point (kinematics.models says what it is) and `quaternion` ([x, y, z, w], of unit length with w not negative) of its tip link, both in the frame of the model\'s base link as its description has it, which is the robot\'s own frame and not the bench\'s; and the joints it was asked at. A place it answers is one kinematics.solve takes. ' +
      'A joint may lie a little past its range (0.1 rad), as a servo reads there. Nothing is solved and no collision is checked: it says where the description puts the point, not that the robot may stand so. ' +
      'It is the measuring step of calibrating a space: with the tip set by hand on a known point of the bench, of a camera\'s view or of a fixture, "robot" answers where that point is in the robot\'s own frame; several such points, with where each is known to be, are what the robot\'s place in that space is worked out from. That working out is not done here, and no call does it. ' +
      'A place it answers is as true as the description and the servos\' calibration are: it is worked from the joints as read, not measured at the tip. ' +
      'Refused, with why, where the station has no solver or no such model, what is asked is malformed or further outside a joint\'s range, the robot named has not the model\'s joints or one of them is not read, the station rejected the command or had too many waiting, or it recorded no result in 10 s',
  },
  'dogzilla.list': {
    params: `{ "dogzilla"?: one of the site's DOGZILLAs, by its label on the screen ("DOGZILLA Lite") or its key ("dogzilla:…"), ${DETAIL_WORDS} }; the site travels beside the call, and every site is listed where none is named`,
    what:
      'the Yahboom DOGZILLA robots of the site, or of every site where none is named; with one named, that DOGZILLA alone. ' +
      'In "summary": a line a site (whether Motion is allowed, its station\'s connection, how old its readings are, how many DOGZILLAs it has), and for each DOGZILLA its label, key, model, port, serial, firmware, connected state, reading age, battery, roll/pitch/yaw, and its leg and arm servo angles (with a note where the model has no description and is not drawn); then what is wrong with them: ' +
      `${WRONG_WORDS}. "problems" is only that. ` +
      '"full" adds the list of built-in actions (`actions`), each joint\'s angle and raw position (`positions`, 0..255), gripper position, and any joint reading outside its description\'s limits. A DOGZILLA\'s servos are not ST3215 servos on a bus: servos.list and servos.move refuse it and point here',
  },
  'dogzilla.action': {
    params:
      '{ "dogzilla"?: label or key of one DOGZILLA (may be left out where the site has one), "action": name of a built-in action ("stand_up", "lie_down", "wave", "restore_default", …; an unknown name is refused with the full list) }',
    what:
      'asks a DOGZILLA to perform one of its built-in actions. It commands the station and stands behind Motion: refused unless a person has allowed motion for the site, made at once, and takes no "atMs". ' +
      'Refused where the robot is disconnected, readings are missing or stale, another action to the same DOGZILLA is running, or another DOGZILLA on the site shares the same serial (empty serial included), since the driver sends a command to every device with that serial. ' +
      'Confirmed by the driver\'s `COMMAND_SUCCESS` entry on `yahboom-dogzilla-lite/rx` within 8 s (or refused on `COMMAND_FAILED` with its error message; on timeout says whether the command reached the station\'s queue and whether the driver took it on `tx`), then followed on `yahboom-dogzilla-lite/inference` entries in order until any servo moves more than 1° and settles within 1° over 0.5 s of entries (reports moved nothing after 3 s, or still moving after 30 s). ' +
      'An action already taken runs to its end on the robot and cannot be cut short by turning Motion off or losing the station. Where another client has put the robot in cycle mode (`PERFORMANCE_CYCLE_ACTION`), an action repeats without end; this console can neither read nor set that mode. Recorded as an agent change; console.restore moves nothing',
  },
  'dogzilla.stop': {
    params: '{ "dogzilla"?: label or key of one DOGZILLA (may be left out where the site has one) }',
    what:
      'sends a neutral movement command (128, 128, 128) to stop a DOGZILLA that is walking. This console never starts a walk (it sends no non-neutral walking command). ' +
      'Stands behind Motion, is made at once, takes no "atMs", and is not blocked by an action still running on the same robot. Confirmed by the driver recording the command on `yahboom-dogzilla-lite/tx` with no `COMMAND_FAILED` on `rx` within 8 s: a stop cannot be confirmed by the driver except by the servos coming to rest, which is then followed on `yahboom-dogzilla-lite/inference` entries in order (at most 30 s). Recorded as an agent change; console.restore moves nothing',
  },
  'views.list': {
    params: 'nothing; the site travels beside the call, and every site is listed where none is named',
    what:
      'the named view cameras of each site and the bench views that look through them: each view\'s name, camera and rectangle, the frustums it is asked for (`frustums`) and what those come to as the site stands ' +
      '(`draws`: each view whose frustum it draws, with its camera and whether its eye is kept in frame, `eyeKept`, and each station camera by its label and key; `undrawn`: what it is asked for that draws nothing, each with why), ' +
      'and each camera\'s orbit (or the cinematic shot it came from). An option set is not a frustum drawn: `draws` is what the screen shows',
  },
  'views.camera': {
    params:
      '{ "camera"?: the camera, by its name; where none is named, the one the site\'s first bench view looks through ("main", unless that view was pointed at another), "orbit": an orbit } or { "camera"?, "shot": a shot } or { "camera"?, "through": a station camera on the bench, by its label or its key }; every view that uses the camera moves. ' +
      'An orbit is a preset by its name ("still", "overview", "close", "overhead") or as { "preset": "overview" }, or the orbit itself: { "points": [viewpoint, ...], "dwell"?: seconds it rests at each point, 0 for no rest, "travel"?: seconds from one point to the next, "loop"?: true | false, "repeat"?: "forever" | "once" }; with "dwell" and "travel" both 0 it holds its first point. ' +
      'A point is a named viewpoint ("front-right", "front", "front-left", "right", "overhead", "behind") or { "name"?, "azimuth": degrees, "elevation": degrees, "distance"?: multiple of the fit, "target"?: { "robot": its label or its key, "link"?: the name of one of its links, as bench.describe in full lists them } | { "at": { "x", "y", "z" } }, "lens"?: degrees }: a point looks at the middle of the bench, at a robot as a whole, at one of a robot\'s links (the origin of the link\'s own frame, where the link is as the camera comes to the point: a camera at rest is not turned after a link that moves), or at a place on the bench. ' +
      'A shot is its name ("arc") or { "shot": "arc", "subject"?: "bench" | a robot by its label or its key, "framing"?: "wide" | "medium" | "close", "arc"?: 10..360, "elevation"?: 0..89.5, "lens"?: 10..120, "dwell"?: seconds, "travel"?: seconds, "direction"?: "cw" | "ccw" }. library.list names the presets and the shots, and in full says the orbits',
    what: 'puts a named camera in the site, or changes its orbit or cinematic shot, or stands it at a station camera; a camera can be used by several views and switched between them. The camera glides to the first point of its orbit over "travel", and its first rest starts there. With "through" it stands at the station camera at once, looks the way it looks with its field of view (the view shows at least all of it), and goes where an arm carries it; the receipt says the field of view and what was assumed of it, as views.view does. An orbit or a shot said of it again takes it back to walking. A station camera the bench does not draw (placed nowhere, or hidden) is refused, with why. A shot is expanded into an orbit around the whole bench or one robot, fitted to what is actually on the bench. What is wrong with the orbit or shot is said in `problems`, and the part that could be read is kept: a target whose robot is not on the bench, or is hidden on it (the camera looks at the middle of the bench there), and a link the robot has not, with the links it has (the camera looks at the robot as a whole)',
  },
  'views.view': {
    params: `{ "view": "close", "camera"?: "main", "frustums"?: "all" | ["view", ...] | null }; "view" is the key of a bench component, or "default" for the unkeyed one; "frustums" is ${FRUSTUMS_ASKED}`,
    what:
      'points a view at another named camera, and chooses whose frustums it draws: the view\'s rectangle, aspect and framing stay its own, and a camera shared by two views moves both. ' +
      `${FRUSTUM_WORDS}. ` +
      'A station camera\'s frustum is drawn from where it is, in its own colour, with its field of view: nothing a station sends says a camera\'s own, so 60° across, assumed, and the shape of its frames (4:3 before it has shown one); the receipt says the angles, the shape, and that the angle was assumed. ' +
      'Refused, with why: a name that is nothing of the site, with what there is to name; a label two station cameras share, with their keys; and a station camera the bench does not draw (placed nowhere, or hidden). ' +
      'The receipt says what the view draws now, and so does the receipt of any other change that alters it: a view placed or taken away, a station camera put on the bench or hidden, and layout.options, layout.place and layout.set, which take "frustums" among a bench\'s options as a tree says them and refuse no name',
  },
  'views.remove': {
    params: '{ "camera": "close" }',
    what: 'takes a named camera out of the site, when no view uses it; the default "main" stays, and a view that uses another can be switched first',
  },
  'views.visibility': {
    params: '{ "view": "close", "samples"?: 16 }; "samples" is 1 to 64; a still orbit has one moment, so it is sampled once and the report says `samples: 1`',
    what: 'what a view has in frame over its camera\'s orbit: each robot\'s box, sampled across the orbit, with `seen` (samples in which it was at least partly in frame) and `visible` (that as a fraction, 0..1), and the mean, least and most fraction of objects in frame over the samples. It is a framing aid, not a pixel measure: an object counts as seen when its centre or a corner is in frame, and occlusion is not considered. A view whose camera stands at a station camera is sampled once, from that camera\'s lens as it is now, and `through` says which; where it is missing, the view walks its orbit (a camera stood at a station camera whose robot is not drawn yet walks it until the robot is). `frustums` says the same of the eye of each frustum the view draws, by the name of the view or the station camera it is of, where that eye is now: a frustum whose eye is out of frame shows as a tint over the floor at most. It is left out where the view draws none, and is no part of the fractions',
  },
} as const;

/**
 * The methods that command a station, each made by a person's leave (Motion,
 * allowed a site at a time): the ones that move servos, under the motion
 * guard, the one that sets a lamp's light, and the one that sets the format a
 * camera captures with. Each is made at once: it is never set for a later
 * moment.
 */
export const MOTION: readonly (keyof typeof METHODS)[] = ['servos.move', 'servos.pose', 'servos.release', 'lamps.light', 'cameras.format', 'dogzilla.action', 'dogzilla.stop'];

/**
 * The methods that change what the console shows, each answering a receipt:
 * the ones a call may say a moment for ("atMs", beside its parameters), to
 * have its change made then. Every method is one of these, a command to a
 * station (`MOTION`), or a read; a new method that changes the screen goes here, or it cannot be
 * asked for ahead of time.
 */
export const TIMED: readonly (keyof typeof METHODS)[] = [
  'console.restore',
  'component.define',
  'component.remove',
  'layout.set',
  'layout.place',
  'layout.move',
  'layout.swap',
  'layout.remove',
  'layout.resize',
  'layout.options',
  'layout.replace',
  'layout.reset',
  'sites.add',
  'sites.remove',
  'sites.seek',
  'sites.live',
  'signals.pin',
  'signals.unpin',
  'bench.place',
  'bench.set',
  'bench.paint',
  'bench.remove',
  'bench.link',
  'bench.unlink',
  'bench.reset',
  'views.camera',
  'views.view',
  'views.remove',
];

/** Whether a method commands a station, and so is made by a person's leave and at once. */
export const isMotion = (method: string): boolean => (MOTION as readonly string[]).includes(method);

/** Whether a call of a method may say when its change is to be made. */
export const isTimed = (method: string): boolean => (TIMED as readonly string[]).includes(method);

/**
 * The methods the console answered once and answers no more, each with what
 * took its place: one call was a list of operations as data, or a second way
 * to say what another method says. A call that names one is refused with
 * these words, so that whoever was written for it learns what to call.
 */
const GONE: Readonly<Record<string, string>> = {
  'layout.apply': 'the tree is changed a verb a call, with layout.place, layout.move, layout.swap, layout.remove, layout.resize, layout.options and layout.replace, and whole with layout.set',
  'bench.apply': 'a bench is changed a verb a call, with bench.place, bench.set, bench.paint, bench.remove, bench.link, bench.unlink and bench.reset',
  'bench.orbit': 'a camera is given its orbit with views.camera, which takes the camera of the site\'s first bench view where it names none',
};

/**
 * What a call is told that names a method the console answers no more, with
 * what to call in its place; null for any other name. `asTool` says it in an
 * MCP client's names, where a tool is a method with its dot as an underscore.
 */
export function goneSaid(method: string, asTool = false): string | null {
  const instead = Object.hasOwn(GONE, method) ? GONE[method] : undefined;
  if (instead === undefined) {
    return null;
  }
  const toolOf = (name: string): string => name.replace('.', '_');
  return asTool
    ? `there is no tool ${JSON.stringify(toolOf(method))} any more: ${instead.replace(/\b[a-z]+\.[a-z]+\b/g, toolOf)}`
    : `there is no method ${JSON.stringify(method)} any more: ${instead}`;
}

/**
 * What a verb adds to its refusal where a call wrote among its parameters
 * what travels beside them: the site it is for, or the moment its change is
 * to be made at. On /rpc both stand beside `params`, and are easily written
 * inside. Nothing where the fields refused are neither.
 */
export function besideSaid(fields: readonly string[]): string {
  const site = fields.includes('site');
  const moment = fields.includes('atMs');
  if (site && moment) {
    return ': the site and the moment a change is made at ("atMs") travel beside the parameters, not among them';
  }
  if (site) {
    return ': the site travels beside the parameters, not among them';
  }
  return moment ? ': the moment a change is made at ("atMs") travels beside the parameters, not among them' : '';
}

/** How long the console has to answer a call before the agent is told it did not. */
export const ANSWER_MS = 15_000;

/**
 * Calls that move servos are watched to their end, which may take longer than the console's answer: the motion
 * guard gives a joint up to 2 s to arm, 8 s to settle (every pose of a chain, and every nudge after it, its own
 * 8 s) and 1.5 s to hold. A chain of 12 poses may so take some 125 s at worst, though a few seconds is usual. An
 * agent told the console was late while the joints still moved would not know how the move ended, so the console
 * waits for these as long as the guard may take.
 */
const LONGER_ANSWER_MS: Partial<Record<keyof typeof METHODS, number>> = { 'servos.move': 30_000, 'servos.pose': 150_000, 'cameras.format': 25_000, 'dogzilla.action': 45_000, 'dogzilla.stop': 45_000 };

/**
 * How long `console.wait` waits where nothing is said, and the least and the most it may be asked to, in seconds.
 * The most is two minutes: at 30 s a beat held 40 s ahead, or a camera's 40 s walk, could not be waited for, and
 * one agent slept while another waited twice.
 */
export const WAIT_SECONDS = { default: 5, least: 0.1, most: 120 } as const;

/**
 * How much longer than the time a wait was asked to last the console has to answer it, in milliseconds: the time
 * to say how the wait ended. A wait that runs out answers in its own words, what is still on its way and until
 * when; told instead that the console was late, an agent learned nothing of the screen.
 */
export const WAIT_MARGIN_MS = 5_000;

/**
 * How long the console has to answer a call of this method. A wait's time follows the time it was asked to last
 * (`params.timeout`), never less than any other call's: a wait of 30 s once had the 15 s every call has, and one
 * that did not finish by then was answered by the link, as late, in place of its own answer.
 */
export function answerMsOf(method: string, params?: unknown): number {
  if (method === 'console.wait') {
    const asked = (params as { timeout?: unknown } | null | undefined)?.timeout;
    // A timeout the console refuses is refused at once; one it takes is at most the longest there is.
    const seconds = typeof asked === 'number' && Number.isFinite(asked) ? Math.min(Math.max(asked, 0), WAIT_SECONDS.most) : WAIT_SECONDS.default;
    return Math.max(ANSWER_MS, seconds * 1000 + WAIT_MARGIN_MS);
  }
  return (LONGER_ANSWER_MS as Record<string, number | undefined>)[method] ?? ANSWER_MS;
}

/**
 * What the main process asks the page before it takes a picture of one panel
 * (`screenshot` with a `panel`): which panel of the screen was named, and
 * where the screen has it; and, for a station camera's panel, the frame the
 * panel is showing. It is asked as `{ "panel", "scale"?, "format"? }`, the
 * site beside it; the scale and the format are the picture's, and are a
 * camera's frame's to take. It is no method of the link's and no tool: a
 * panel is named in the page's words (`src/console/panels.ts`), which the
 * main process has no reading of, and a camera's frames are the page's, so
 * it asks. It is carried only from the main process itself
 * (`electron/mcp.ts`); named on the link it is refused as any name that is
 * no method (`electron/agent.ts`).
 */
export const PANEL_ASK = 'screen.panel';

/** What the page answers `PANEL_ASK`: the panel that was named, as the screen has it. What names no panel, and a panel the screen shows nothing of, is refused in words. */
export interface PanelOnScreen {
  /** The site it is in, by its id. */
  site: string;
  /** What it is called: its kind, and its key where it has one, as a change's receipt names a panel. */
  panel: string;
  kind: string;
  key?: string;
  /** The title it shows on the screen, where it shows one. */
  title?: string;
  /** Where the screen has it, in the window's own pixels. */
  rect: { x: number; y: number; w: number; h: number };
  /** For a station camera's panel: the frame it is showing, which is the picture in place of the panel's rectangle. */
  frame?: PanelFrame;
}

/**
 * The frame a station camera's panel is showing, as the picture of that
 * panel: at the frame's own size, where the panel has it scaled into its
 * rectangle. A thermal camera's is as the panel draws it, in its palette.
 */
export interface PanelFrame {
  /** The image as base64, in the format asked for. */
  data: string;
  mimeType: string;
  /** The image's size in pixels: the frame's own times the scale asked for. */
  width: number;
  height: number;
  /** The frame's own size in pixels, as the camera recorded it. */
  frameWidth: number;
  frameHeight: number;
  /** What the camera records: light, or heat drawn in false colour. */
  stream: 'video' | 'thermal';
  /** The station's wall-clock time of the frame, in milliseconds; null where the stream gave none. */
  atMs: number | null;
  /** True for the frame recorded at the moment the site's timeline is paused on; false for the newest the camera's stream gave. */
  recorded: boolean;
  /** For a thermal camera's frame: what its picture measures, in degrees Celsius; null where the camera is not calibrated. */
  celsius?: Celsius | null;
}

/** What a thermal camera's picture measures, in degrees Celsius: its least, its most and its centre. */
export interface Celsius {
  least: number;
  most: number;
  centre: number | null;
}

/**
 * What a thermal camera's picture measures, in the words of a summary and of
 * a picture's caption: "16.8 to 58.9 °C, centre 19.5 °C"; and plainly no
 * temperatures where the camera is not calibrated, for its picture is then of
 * raw values.
 */
export const celsiusSaid = (celsius: Celsius | null): string =>
  celsius === null ? 'no temperatures: not calibrated' : `${celsius.least.toFixed(1)} to ${celsius.most.toFixed(1)} °C${celsius.centre === null ? '' : `, centre ${celsius.centre.toFixed(1)} °C`}`;
