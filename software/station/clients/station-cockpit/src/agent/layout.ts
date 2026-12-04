/**
 * The verbs that change the tree of station, as a call says them: place,
 * move, swap, remove, resize, options, replace. Each is one verb whose
 * arguments are names and numbers, and comes to one edit of the tree's own
 * engine (`layout/edits.ts`), which makes it. A panel on the screen is named
 * the one way a picture's is (`console/panels.ts`), in the site the call
 * names or the first; a second panel in the same call has its own site
 * beside it, which is the call's where it names none.
 *
 * Nothing here reads the console or changes it: a verb is read against the
 * panels and the sites its caller holds, and is refused in a sentence where
 * what it says is not something the engine could make.
 */
import { panelCalled, type Panel } from '../console/panels.ts';
import { SIDES } from '../layout/edits.ts';
import { componentsOf, readShare, type ComponentRef, type LayoutNode } from '../layout/tree.ts';
import { besideSaid } from '../../shared/agent-methods.ts';

/** The screen as a verb names panels on it: its panels, and the console's sites by id, the first of them first. */
export interface Sight {
  panels: readonly Panel[];
  sites: readonly string[];
}

/** The verbs of the tree, each with the fields it takes, in the order they are said. */
export const LAYOUT_VERBS: Readonly<Record<string, readonly string[]>> = {
  'layout.place': ['kind', 'key', 'options', 'beside', 'besideSite', 'side', 'weight'],
  'layout.move': ['panel', 'beside', 'besideSite', 'side', 'weight'],
  'layout.swap': ['panel', 'with', 'withSite'],
  'layout.remove': ['panel'],
  'layout.resize': ['panel', 'weight', 'min'],
  'layout.options': ['panel', 'options', 'merge'],
  'layout.replace': ['panel', 'withKind', 'withKey', 'withOptions', 'withSite'],
};

/** The one edit a verb comes to, as the engine reads it; or why the verb as said comes to none. */
export type EditRead = { edit: Record<string, unknown> } | { problem: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const quoted = (names: readonly string[]): string => names.map((name) => `"${name}"`).join(', ');
/** What was said, where anything was: a field left out and one said as null are both nothing said. */
const given = (value: unknown): boolean => value !== undefined && value !== null;
/** Text with something in it, trimmed; null for anything else. */
const textOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** A panel as the engine finds its component: by its kind, its key (null for the one that has none) and its site. */
const targetOf = (panel: Panel): { kind: string; key: string | null; site: string } => ({ kind: panel.kind, key: panel.key ?? null, site: panel.site });
const samePanel = (a: Panel, b: Panel): boolean => a.site === b.site && a.kind === b.kind && a.key === b.key;

/**
 * Reads one verb of the tree into the edit it comes to. `site` is the site
 * the call names beside its parameters, and none where it names none: a
 * panel is looked for there, or in the first site, and a component the verb
 * brings is written with it, as a tree writes the site of a component.
 * What the edit names by a label (a robot's, a station camera's) is found
 * by whoever knows the sites' stations, as a whole tree's is.
 */
export function editOf(method: string, params: unknown, site: string | undefined, sight: Sight): EditRead {
  const fields = LAYOUT_VERBS[method];
  if (!fields) {
    return { problem: `${JSON.stringify(method)} is no verb of the tree; they are ${Object.keys(LAYOUT_VERBS).join(', ')}` };
  }
  if (given(params) && !isRecord(params)) {
    return { problem: `${JSON.stringify(method)} takes its arguments by name: ${quoted(fields)}` };
  }
  const asked = isRecord(params) ? params : {};
  const unknown = Object.keys(asked).filter((field) => !fields.includes(field));
  if (unknown.length > 0) {
    // On /rpc the site and the moment are none of the parameters, and are easily written among them.
    const beside = besideSaid(unknown);
    return { problem: `${JSON.stringify(method)} takes ${quoted(fields)}; not ${quoted(unknown)}${beside}` };
  }

  /** The panel a field names, in a site; or why it names none. */
  const panelIn = (field: string, at: string | undefined): Panel | { problem: string } => {
    if (!given(asked[field])) {
      return { problem: `${JSON.stringify(method)} names a panel as "${field}": by its kind and key as layout.get draws it ("bench", "camera camera:top"), by the title it shows, or by its kind alone where its site has one of that kind` };
    }
    const found = panelCalled(asked[field], at, sight.panels, sight.sites);
    return 'problem' in found ? { problem: `"${field}": ${found.problem}` } : found.panel;
  };
  /** The site a second panel is in: the one said for it, or the call's. */
  const siteIn = (field: string, of: string): string | undefined | { problem: string } => {
    if (!given(asked[field])) {
      return site;
    }
    if (!given(asked[of])) {
      return { problem: `"${field}" is the site of the panel "${of}" names, and goes with it` };
    }
    const id = textOf(asked[field]);
    return id === null ? { problem: `"${field}" is the id of a site, as console.describe gives it` } : id;
  };
  /** A second panel, in its own site; null where the verb names none. */
  const second = (field: string, siteField: string): Panel | null | { problem: string } => {
    const at = siteIn(siteField, field);
    if (typeof at === 'object') {
      return at;
    }
    return given(asked[field]) ? panelIn(field, at) : null;
  };
  /** A share as a verb says it: a weight, a minimum, or both, each in its range. */
  const shareOf = (names: readonly ('weight' | 'min')[]): { weight?: number; min?: number } | { problem: string } => {
    const problems: string[] = [];
    const share = readShare(Object.fromEntries(names.map((name) => [name, asked[name]])), problems);
    return problems.length > 0 ? { problem: problems.join('; ') } : share;
  };
  const sideOf = (): string | { problem: string } =>
    typeof asked.side === 'string' && (SIDES as readonly string[]).includes(asked.side)
      ? asked.side
      : { problem: `"side" is ${SIDES.join(', ')}: the side the component goes on${given(asked.side) ? `; ${JSON.stringify(asked.side)} is not one` : ''}` };
  /** The component a verb brings, from the fields that say its kind, its key, its options and its site. */
  const broughtAs = (kindField: string, keyField: string, optionsField: string, at: string | undefined): { component: Record<string, unknown> } | { problem: string } => {
    const kind = textOf(asked[kindField]);
    if (kind === null) {
      return { problem: `"${kindField}" is a kind of component, as library.list names them` };
    }
    const key = given(asked[keyField]) ? textOf(asked[keyField]) : undefined;
    if (key === null) {
      return { problem: `"${keyField}" is text: which one of the kind, where the kind has several` };
    }
    if (given(asked[optionsField]) && !isRecord(asked[optionsField])) {
      return { problem: `"${optionsField}" is what the kind takes, by name: { name: value, ... }` };
    }
    return { component: { kind, ...(key === undefined ? {} : { key }), ...(at === undefined ? {} : { site: at }), ...(given(asked[optionsField]) ? { options: asked[optionsField] } : {}) } };
  };

  switch (method) {
    case 'layout.place': {
      const brought = broughtAs('kind', 'key', 'options', site);
      if ('problem' in brought) {
        return brought;
      }
      const beside = second('beside', 'besideSite');
      if (beside && 'problem' in beside) {
        return beside;
      }
      const side = sideOf();
      if (typeof side === 'object') {
        return side;
      }
      const share = shareOf(['weight']);
      if ('problem' in share) {
        return share;
      }
      return { edit: { op: 'place', component: brought.component, ...(beside ? { beside: targetOf(beside) } : {}), side, ...share } };
    }
    case 'layout.move': {
      const panel = panelIn('panel', site);
      if ('problem' in panel) {
        return panel;
      }
      const beside = second('beside', 'besideSite');
      if (beside && 'problem' in beside) {
        return beside;
      }
      if (beside && samePanel(panel, beside)) {
        return { problem: `${panel.name} cannot go beside itself: "beside" names another panel, or is left out for the whole screen` };
      }
      const side = sideOf();
      if (typeof side === 'object') {
        return side;
      }
      const share = shareOf(['weight']);
      if ('problem' in share) {
        return share;
      }
      return { edit: { op: 'move', ...targetOf(panel), ...(beside ? { beside: targetOf(beside) } : {}), side, ...share } };
    }
    case 'layout.swap': {
      const panel = panelIn('panel', site);
      if ('problem' in panel) {
        return panel;
      }
      const at = siteIn('withSite', 'with');
      if (typeof at === 'object') {
        return at;
      }
      const other = panelIn('with', at);
      if ('problem' in other) {
        return other;
      }
      if (samePanel(panel, other)) {
        return { problem: `a panel changes places with another: "panel" and "with" both name ${panel.name}` };
      }
      return { edit: { op: 'swap', first: targetOf(panel), second: targetOf(other) } };
    }
    case 'layout.remove': {
      const panel = panelIn('panel', site);
      return 'problem' in panel ? panel : { edit: { op: 'remove', ...targetOf(panel) } };
    }
    case 'layout.resize': {
      const panel = panelIn('panel', site);
      if ('problem' in panel) {
        return panel;
      }
      if (!given(asked.weight) && !given(asked.min)) {
        return { problem: '"layout.resize" changes the room a panel takes: name its "weight", its "min", or both' };
      }
      const share = shareOf(['weight', 'min']);
      return 'problem' in share ? share : { edit: { op: 'resize', ...targetOf(panel), ...share } };
    }
    case 'layout.options': {
      const panel = panelIn('panel', site);
      if ('problem' in panel) {
        return panel;
      }
      if (!isRecord(asked.options)) {
        return { problem: '"options" is what the panel\'s kind takes, by name: { name: value, ... }' };
      }
      if (given(asked.merge) && typeof asked.merge !== 'boolean') {
        return { problem: '"merge" is true or false: whether the options are added to those the panel has' };
      }
      return { edit: { op: 'options', ...targetOf(panel), options: asked.options, ...(asked.merge === true ? { merge: true } : {}) } };
    }
    default: {
      // `layout.replace`: the last of the verbs.
      const panel = panelIn('panel', site);
      if ('problem' in panel) {
        return panel;
      }
      const at = given(asked.withSite) ? textOf(asked.withSite) : site;
      if (at === null) {
        return { problem: '"withSite" is the id of a site, as console.describe gives it' };
      }
      const brought = broughtAs('withKind', 'withKey', 'withOptions', at);
      return 'problem' in brought ? brought : { edit: { op: 'replace', ...targetOf(panel), with: brought.component } };
    }
  }
}

/** The component an edit brings to the screen, where it brings one: what a place puts there, and what a replace puts in a panel's stead. */
export function broughtBy(edit: Record<string, unknown>): ComponentRef | null {
  const brought = edit.op === 'place' ? edit.component : edit.op === 'replace' ? edit.with : null;
  return isRecord(brought) && typeof brought.kind === 'string' ? (brought as unknown as ComponentRef) : null;
}

/**
 * The component of a tree that a verb would bring a second time: one of the
 * same kind, key and site, a site left out on either side being the first
 * (`first`). Null where the tree has none. It is asked once the component's
 * key is the one a tree keeps, and not a label.
 */
export function onScreen(tree: LayoutNode, brought: ComponentRef, first: string | undefined): ComponentRef | null {
  return componentsOf(tree).find((found) => found.kind === brought.kind && found.key === brought.key && (found.site ?? first) === (brought.site ?? first)) ?? null;
}
