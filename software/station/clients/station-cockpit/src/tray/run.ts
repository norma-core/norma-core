/**
 * Keeps the tray up to date: looks at the console twice a second, and at once
 * when an agent calls or a move begins or ends, and publishes a new picture
 * to the main process only when what the tray says has changed.
 */
import type { AgentCaller } from '../../shared/callers.ts';
import { dogzillaRunning, onDogzillaRunning } from '../agent/dogzilla.ts';
import { movesRunning, onMovesRunning } from '../agent/servos.ts';
import type { ConsoleModel } from '../console/model.svelte.ts';
import { siteFacts } from './facts.ts';
import { loadMarks, TrayPainter } from './paint.ts';
import { trayView, type ViewInput } from './view.ts';

/** How often the tray looks at the console where nothing tells it of a change: a station's connection, Motion, a bus read. */
const LOOK_MS = 500;

export interface TrayBridge {
  platform: string;
  agent: Pick<CockpitAgent, 'onCallers'>;
  tray: CockpitTray;
}

/** Starts keeping the tray; returns what stops it. `link` says where the agent link is now. */
export function runTray(model: ConsoleModel, link: () => ViewInput['link'], bridge: TrayBridge): () => void {
  let stopped = false;
  let callers: AgentCaller[] = [];
  let painter: TrayPainter | null = null;
  let published = '';
  /** Pictures are painted one at a time, the latest view last: a slow paint is not overtaken by an older one. */
  let painting: Promise<void> = Promise.resolve();
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  const shape = bridge.platform === 'darwin' ? 'bar' : 'square';

  const look = (): void => {
    if (stopped || painter === null) {
      return;
    }
    const running = new Set([...movesRunning(), ...dogzillaRunning()]);
    const view = trayView({ sites: model.sites.map((site) => siteFacts(site, running)), callers, link: link(), nowMs: Date.now() });
    const key = `${dark.matches}:${JSON.stringify(view)}`;
    if (key === published) {
      return;
    }
    published = key;
    const at = painter;
    painting = painting
      .then(async () => {
        const picture = await at.paint(view, shape, dark.matches);
        if (!stopped && published === key) {
          bridge.tray.publish(picture);
        }
      })
      .catch((error: unknown) => {
        // The tray keeps its last picture; the next change tries again.
        published = '';
        console.warn('[tray] could not paint:', error);
      });
  };

  const stopCallers = bridge.agent.onCallers((now) => {
    callers = now;
    look();
  });
  const stopMoves = onMovesRunning(look);
  const stopDogzilla = onDogzillaRunning(look);
  dark.addEventListener('change', look);
  const timer = setInterval(look, LOOK_MS);
  void loadMarks()
    .then((marks) => {
      painter = new TrayPainter(marks);
      look();
    })
    .catch((error: unknown) => console.warn('[tray] its pictures did not load:', error));

  return () => {
    stopped = true;
    clearInterval(timer);
    dark.removeEventListener('change', look);
    stopDogzilla();
    stopMoves();
    stopCallers();
  };
}
