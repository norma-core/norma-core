/**
 * A kind of component defined on the way: a name, what it shows, and the
 * parts it is made of, read from JSON as an agent writes it. Once defined it
 * is in the library like any other kind (`kinds.ts`): a tree may place it,
 * the same edits change it, and what cannot be placed is said in words.
 *
 * Nothing here is code from an agent. A definition says which signals each
 * part shows and how they are laid out; how a part draws is the console's
 * (`hud/components.ts`), and the parts there are, are the parts here.
 */

import { addKind, isBuiltIn, type Kind } from './kinds.ts';
import { checkParts, parseParts, partsOf, selectorOf } from './parts.ts';
import { treeToJson } from './tree.ts';

/** The fields a definition has. */
const FIELDS = ['name', 'what', 'of', 'title', 'min', 'parts'] as const;

/** A kind's name: lower case, with hyphens and digits, from 2 to 40 characters. */
const NAME = /^[a-z][a-z0-9-]{1,39}$/;
const MOST_WORDS = 200;
const MOST_TITLE = 80;
/** The least and the most room a kind may ask for, in pixels. */
const LEAST = 60;
const MOST = 4000;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * Reads a definition. What is wrong is said and costs the definition: a kind
 * half made would be placed and draw half of itself.
 */
export function parseDefinition(value: unknown, problems: string[] = []): { kind: Kind | null; problems: string[] } {
  const given = record(value);
  if (!given) {
    problems.push('a component is defined by an object: { "name", "what", "of"?, "title"?, "min"?, "parts" }');
    return { kind: null, problems };
  }
  const unknown = Object.keys(given).filter((field) => !(FIELDS as readonly string[]).includes(field));
  if (unknown.length > 0) {
    problems.push(`a definition has ${FIELDS.join(', ')}; not ${unknown.map((field) => `"${field}"`).join(', ')}`);
  }
  if (typeof given.name !== 'string' || !NAME.test(given.name)) {
    problems.push('"name" is a word in lower case, of letters, digits and hyphens, from 2 to 40 characters');
  } else if (isBuiltIn(given.name)) {
    problems.push(`"${given.name}" is a kind the console was built with`);
  }
  if (typeof given.what !== 'string' || given.what.trim() === '' || given.what.length > MOST_WORDS) {
    problems.push(`"what" is a sentence of what the component shows, up to ${MOST_WORDS} characters`);
  }
  const of = given.of === undefined || given.of === null ? 'nothing' : given.of;
  if (of !== 'robot' && of !== 'nothing') {
    problems.push('"of" is "robot", for a kind placed once for each robot on the bench, or "nothing"');
  }
  if (given.title !== undefined && given.title !== null && (typeof given.title !== 'string' || given.title.length > MOST_TITLE)) {
    problems.push(`"title" is text up to ${MOST_TITLE} characters, with "$label" for the name of what its key names`);
  }
  const least = { w: 160, h: 120 };
  if (given.min !== undefined && given.min !== null) {
    const min = record(given.min);
    if (!min) {
      problems.push('"min" is { "w": pixels, "h": pixels }: the least room the component takes');
    } else {
      for (const side of ['w', 'h'] as const) {
        const size = min[side];
        if (typeof size !== 'number' || !Number.isFinite(size) || size < LEAST || size > MOST) {
          problems.push(`"min.${side}" is a number of pixels from ${LEAST} to ${MOST}`);
        } else {
          least[side] = Math.round(size);
        }
      }
    }
  }
  if (given.parts === undefined || given.parts === null) {
    problems.push('"parts" is what the component is made of: a part, or a row or a column of them');
    return { kind: null, problems };
  }
  const parts = parseParts(given.parts, problems);
  // What was read of the parts is checked too, so that everything wrong is said at once.
  if (parts) {
    checkParts(parts, problems);
  }
  if (!parts || problems.length > 0) {
    return { kind: null, problems };
  }
  const robot = of === 'robot';
  const kind: Kind = {
    name: given.name as string,
    what: (given.what as string).trim(),
    // A part that shows a bus's readings needs the queue the buses come on.
    queues: partsOf(parts).some((leaf) => selectorOf(leaf).bus !== undefined) ? ['ST3215_INFERENCE'] : [],
    several: robot,
    min: least,
    fixedShape: false,
    ...(robot ? { keyed: 'robot' as const } : {}),
    parts,
    title: typeof given.title === 'string' && given.title.trim() !== '' ? given.title.trim() : robot ? '$label' : (given.name as string),
  };
  return { kind, problems };
}

/** Defines a kind, or defines again one of that name; null where anything was wrong, which is said. */
export function defineKind(value: unknown, problems: string[] = []): Kind | null {
  const read = parseDefinition(value, problems);
  if (read.kind) {
    addKind(read.kind);
  }
  return read.kind;
}

/** A kind as the library tells of it: what it shows and needs, and for one defined on the way, what it is made of. */
export function kindSaid(kind: Kind): Record<string, unknown> {
  return {
    kind: kind.name,
    what: kind.what,
    queues: kind.queues,
    several: kind.several,
    keyed: kind.keyed ?? null,
    least: kind.min,
    fixedShape: kind.fixedShape,
    // One to a site, where it is: a tree may place one in each.
    ...(kind.perSite ? { perSite: true } : {}),
    // What a component of the kind takes by way of options, where the kind says.
    ...(kind.options ? { options: kind.options } : {}),
    ...(kind.parts ? { defined: true, title: kind.title, parts: treeToJson(kind.parts) } : { defined: false }),
  };
}

/** The title a placed component of the kind shows: `$label` is the name of the thing its key names. */
export function titleOf(kind: Kind, label: string | undefined): string {
  return (kind.title ?? kind.name).replace(/\$label/g, label ?? kind.name);
}
