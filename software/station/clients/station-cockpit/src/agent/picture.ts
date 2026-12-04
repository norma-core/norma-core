/**
 * The page's answer to the one thing the main process asks it before a
 * picture of one panel (`PANEL_ASK`): which panel of the screen a call
 * named, and where the screen has it. The main process takes the picture
 * (`electron/mcp.ts`, `screenshot` with a `panel`) and crops it to that
 * rectangle; what names no panel, and a panel the screen shows nothing of,
 * is refused here in words, so that no picture is a blank one.
 */
import type { PanelOnScreen } from '../../shared/agent-methods.ts';
import type { AgentAnswer } from '../../shared/bridge.ts';
import { panelCalled, panelSaid, type Panel } from '../console/panels.ts';

/** What a picture of one panel is answered from: the screen as the console last drew it. */
export interface Screen {
  /** The console's sites by id, in its order: the first is the site of a call that names none. */
  sites(): string[];
  /** The panels of the screen, as the scene last built showed them (`panelsOf`). */
  panels(): Panel[];
}

const refused = (message: string): AgentAnswer => ({ ok: false, error: { message } });

/**
 * The panel a picture is asked of: found by what the call said
 * (`panelCalled`), in the site it named or the first. Refused where what was
 * said names no panel, and where the panel is on the screen but there is
 * nothing of it to picture: no scene has given it a rectangle yet, its
 * rectangle has no room, or the scene draws nothing in it.
 */
export function panelAsked(params: unknown, screen: Screen, site?: string): AgentAnswer {
  const found = panelCalled((params as { panel?: unknown } | null)?.panel, site, screen.panels(), screen.sites());
  if ('problem' in found) {
    return refused(found.problem);
  }
  const panel = found.panel;
  const called = `the panel ${panelSaid(panel)} of ${panel.site}`;
  if (panel.rect === null) {
    return refused(`${called} has no rectangle on the screen yet: no scene has placed it; wait for the console to draw it`);
  }
  if (panel.empty !== null) {
    return refused(`${called} shows nothing: ${panel.empty}`);
  }
  if (panel.rect.w < 1 || panel.rect.h < 1) {
    return refused(`${called} has no room on the screen yet (${Math.round(panel.rect.w)} × ${Math.round(panel.rect.h)} pixels): it is on its way to its place; wait for the console to draw it`);
  }
  const { x, y, w, h } = panel.rect;
  const result: PanelOnScreen = {
    site: panel.site,
    panel: panel.name,
    kind: panel.kind,
    ...(panel.key === undefined ? {} : { key: panel.key }),
    ...(panel.title === undefined ? {} : { title: panel.title }),
    rect: { x, y, w, h },
  };
  return { ok: true, result };
}
