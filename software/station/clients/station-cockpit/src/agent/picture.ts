/**
 * The page's answer to the one thing the main process asks it before a
 * picture of one panel (`PANEL_ASK`): which panel of the screen a call
 * named, and where the screen has it. The main process takes the picture
 * (`electron/mcp.ts`, `screenshot` with a `panel`) and crops it to that
 * rectangle; what names no panel, and a panel the screen shows nothing of,
 * is refused here in words, so that no picture is a blank one.
 *
 * A station camera's panel is answered with the frame it is showing as
 * well, and that is its picture: the frame at its own size, where the panel
 * has it scaled into a small rectangle. The frame is copied where it is
 * drawn, when asked (`hud/frame.ts`).
 */
import type { Celsius, PanelFrame, PanelOnScreen } from '../../shared/agent-methods.ts';
import type { AgentAnswer } from '../../shared/bridge.ts';
import { panelCalled, panelSaid, type Panel } from '../console/panels.ts';
import { base64Of, type FrameImage } from '../hud/frame.ts';
import { kindOf } from '../layout/kinds.ts';

/** What a picture of one panel is answered from: the screen as the console last drew it. */
export interface Screen {
  /** The console's sites by id, in its order: the first is the site of a call that names none. */
  sites(): string[];
  /** The panels of the screen, as the scene last built showed them (`panelsOf`). */
  panels(): Panel[];
  /**
   * The frame a site's camera is showing, by the camera's key, as an image at
   * the frame's own size times `scale`. Rejects, with why, where the camera
   * has no frame to hand back.
   */
  frame(site: string, key: string, scale: number, format: 'png' | 'jpeg'): Promise<FrameImage>;
  /** What a site's thermal camera's picture measures, by the camera's key: null where the camera is not calibrated, or has no picture. */
  celsius(site: string, key: string): Celsius | null;
}

const refused = (message: string): AgentAnswer => ({ ok: false, error: { message } });

/** The size and the format a picture was asked in, as the main process checked them: a frame's own size and a PNG where none is said. */
function pictureAsked(params: { scale?: unknown; format?: unknown } | null): { scale: number; format: 'png' | 'jpeg' } {
  const scale = typeof params?.scale === 'number' && Number.isFinite(params.scale) && params.scale > 0 ? params.scale : 1;
  return { scale, format: params?.format === 'jpeg' ? 'jpeg' : 'png' };
}

/**
 * The panel a picture is asked of: found by what the call said
 * (`panelCalled`), in the site it named or the first. Refused where what was
 * said names no panel, and where the panel is on the screen but there is
 * nothing of it to picture: no scene has given it a rectangle yet, its
 * rectangle has no room, the scene draws nothing in it, or it is a camera's
 * and the camera has shown no frame.
 */
export async function panelAsked(params: unknown, screen: Screen, site?: string): Promise<AgentAnswer> {
  const asked = params as { panel?: unknown; scale?: unknown; format?: unknown } | null;
  const found = panelCalled(asked?.panel, site, screen.panels(), screen.sites());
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
  // A kind that shows one station camera's stream is pictured as the frame it shows, not as its rectangle of the screen.
  const stream = kindOf(panel.kind)?.stream;
  if (stream !== undefined && panel.key !== undefined) {
    const { scale, format } = pictureAsked(asked);
    try {
      const image = await screen.frame(panel.site, panel.key, scale, format);
      const frame: PanelFrame = {
        data: base64Of(new Uint8Array(image.bytes)),
        mimeType: image.mimeType,
        width: image.width,
        height: image.height,
        frameWidth: image.frameWidth,
        frameHeight: image.frameHeight,
        stream,
        atMs: image.atMs,
        recorded: image.recorded,
        // A thermal frame says what it measures in its caption, as the console's summary says it.
        ...(stream === 'thermal' ? { celsius: screen.celsius(panel.site, panel.key) } : {}),
      };
      result.frame = frame;
    } catch (error) {
      return refused(`${called} has no frame to picture: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { ok: true, result };
}
