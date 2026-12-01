/**
 * The methods the console answers, and what each takes and does. Said
 * here, between the renderer and the main process, because both tell of
 * them: the renderer to an agent on the link (`agent.describe`), and the
 * main process, as MCP tools, to an MCP client.
 */
export const METHODS = {
  'agent.describe': {
    params: 'nothing',
    what: 'the methods there are, with what each takes and does. A site is a station with its own bench and recording; the site a call about one is for travels beside its parameters as "site" (an id from console.describe), and where none is named it is the first site\'s',
  },
  'console.describe': {
    params: 'nothing',
    what: 'the console: its sites (each a station with its own bench and recording, by its id and label: its endpoint, every queue it showed in its latest frame, its robots and where they stand, its cameras and what each records (light, placed as a `camera`; heat, placed as a `thermal`; or a stream no component shows, placed as nothing), whether each shows live frames or, while the timeline is paused, a recorded one, and what a thermal camera\'s picture measures: the least, the most, the centre and the average of it in degrees Celsius where the camera is calibrated, with the moment of its frame, its signals, and what is read off each servo bus: position, place, goal, speed, current, voltage, temperature, a motor at a time), the window, and the layout as it is',
  },
  'library.list': {
    params: 'nothing',
    what: 'the kinds of component that may be placed, with the queues each needs, the least room each takes and the options each takes (a thermal camera\'s palette, among others), and for a kind defined on the way what it is made of; the parts such a kind is made of; and the camera orbit: its named viewpoints, its fields and their defaults',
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
  'layout.get': { params: 'nothing', what: 'the tree of station as JSON, as a line drawing with the size each component was given, and whether a change can be taken back' },
  'layout.set': {
    params: 'a whole tree: { "row": [...] } or { "column": [...] } of components ({ "kind": "...", "key": "...", "site": "...", "options": { ... }, "weight": 2, "min": 200 }), with weight, min and gap on splits. A component\'s "site" is the id of the site it is in; left out, the first site\'s',
    what: 'shows that tree from now on, if every component in it can be placed',
  },
  'layout.apply': {
    params:
      'one edit, or { "edits": [edit, ...] }. An edit is { "op": "resize", "kind", "key"?, "site"?, "weight"?, "min"? } | { "op": "options", "kind", "key"?, "site"?, "options", "merge"? } | { "op": "replace", "kind", "key"?, "site"?, "with": component } | { "op": "remove", "kind", "key"?, "site"? } | { "op": "place", "component", "beside"?: component, "side": "left" | "right" | "above" | "below", "weight"? } | { "op": "move", "kind", "key"?, "site"?, "beside": component, "side", "weight"? } | { "op": "swap", "first": component, "second": component }. A component is { "kind": "...", "key": "...", "site": "..." } or its kind on its own; a site left out is the first site\'s',
    what: 'changes the tree by the edit or edits, in order, if what they make can be placed; without "beside", a component goes beside the whole screen',
  },
  'sites.seek': {
    params: '{ "atMs": a moment on the console\'s clock, in milliseconds since the epoch, "sites"?: [id, ...] }; every site where none is named',
    what: 'puts the cursor of each site at that moment, each by its own station\'s clock as the console has measured it, pausing what followed live; a moment outside a site\'s window moves the window to hold it. The same as a drag on the recordings band. Says each site\'s timeline after',
  },
  'sites.live': {
    params: '{ "sites"?: [id, ...] }; every site where none is named',
    what: 'has each site follow its station live again',
  },
  'layout.undo': { params: 'nothing', what: 'takes the last change to the tree back' },
  'layout.redo': { params: 'nothing', what: 'puts back the last change taken back' },
  'layout.reset': { params: 'nothing', what: 'leaves the tree to the one made from what is connected; it can be gone back to like any change' },
  'bench.describe': {
    params: 'nothing',
    what: 'the bench as the console sees it: every robot the station has with what it is taken to be, where it stands, where each fact came from (the station, the console\'s default, or what someone said), its motors; the cameras and what they are mounted on; and the bench in words',
  },
  'bench.apply': {
    params:
      'one operation, or { "operations": [operation, ...] }: { "op": "set", "key": "bus:…", "change": { "model"?: "so101" | "elrobot" | "lamp" | "unknown" | "none", "role"?: "leader" | "follower" | "standalone", "label"?, "place"?: { "x", "z", "yaw" }, "jointMotors"?: [motor per joint], "hidden"? } } | { "op": "setCamera", "key": "camera:…", "change": { "label"?, "mountedOn"?: "bus:…" | null, "mount"?: { "link"?: name, "at"?: { "x", "y", "z" }, "rpy"?: { "roll", "pitch", "yaw" } } | null, "place"?: { "x", "z", "yaw", "y"?, "pitch"? }, "hidden"? } } | { "op": "remove", "key": "bus:…" } | { "op": "removeCamera", "key": "camera:…" } | { "op": "link", "from": "bus:…", "to": "bus:…" } | { "op": "unlink", "from", "to" } | { "op": "reset" }. A place is in metres: x to the right, z towards the operator, yaw in radians; a camera\'s place may say "y", how high its lens is above the floor, and "pitch", how far it is tilted down. A mount is in the frame of a link of the robot\'s description (its links are in bench.describe): "at" in metres from the link\'s origin, "rpy" in radians from the link; a camera looks along the +z of its own frame',
    what: 'says what a thing on the bench is, or where it stands; where a camera is mounted, on a robot or on the bench; one operation at a time. What cannot be made is said in words and the rest stand. What the bench was is kept, per bench, and can be taken back. A camera on a robot is drawn at its link and moves with it; one on the bench stands at its place',
  },
  'bench.undo': { params: 'nothing', what: 'takes the last change to the bench back' },
  'bench.redo': { params: 'nothing', what: 'puts back the last change to the bench taken back' },
  'bench.orbit': {
    params:
      'the camera\'s orbit: { "points": [viewpoint, ...], "dwell"?: seconds, "travel"?: seconds, "loop"?: true | false, "repeat"?: "forever" | "once" }. A point is a named viewpoint ("front-right", "front", "front-left", "right", "overhead", "behind") or { "name"?, "azimuth": degrees, "elevation": degrees, "distance"?: multiple of the fit, "target"?: { "robot": key } | { "at": { "x", "y", "z" } }, "lens"?: degrees }',
    what: 'has the bench\'s camera walk that orbit from now, until another is given; a short way to say the same as an edit with "options" on the bench',
  },
} as const;
