import { contextBridge, ipcRenderer } from 'electron';
// Type only: a sandboxed preload cannot load other files, so nothing may be
// imported here at run time. Keep the shape in step with shared/bridge.ts.
import type { AgentAnswer, AgentCall, AgentLinkInfo, CockpitAgent, CockpitBridge } from '../shared/bridge';

/** The main process names the link in the renderer's arguments, where nothing else may tell the preload of it. */
const AGENT_FLAG = '--cockpit-agent';

const bridge: CockpitBridge = {
  version: 6,
  platform: process.platform,
  chrome: process.versions.chrome ?? '',
  electron: process.versions.electron ?? '',
};

// Stations the app is asked to open while it runs (launched again with `--station`): told to the page, which makes each a site.
let opening: ((addresses: string[]) => void) | null = null;
const unopened: string[][] = [];
ipcRenderer.on('cockpit:open-sites', (_event, addresses: string[]) => {
  if (opening) {
    opening(addresses);
  } else {
    unopened.push(addresses);
  }
});
bridge.openSites = (handler) => {
  opening = handler;
  for (const addresses of unopened.splice(0)) {
    handler(addresses);
  }
  return () => {
    opening = null;
  };
};

// Where the agent link is: the page shows its guide URL and MCP entry. The info is kept for a page that asks after it arrived.
let agentLinkHandler: ((info: AgentLinkInfo) => void) | null = null;
let agentLinkInfo: AgentLinkInfo | null = null;
ipcRenderer.on('cockpit:agent-link', (_event, info: AgentLinkInfo) => {
  agentLinkInfo = info;
  agentLinkHandler?.(info);
});
bridge.onAgentLink = (handler) => {
  agentLinkHandler = handler;
  if (agentLinkInfo) {
    handler(agentLinkInfo);
  }
  return () => {
    agentLinkHandler = null;
  };
};

// Whether the window is full screen, where macOS hides the window's buttons: the page takes back the room it left them.
let fullScreenHandler: ((full: boolean) => void) | null = null;
let fullScreen = false;
ipcRenderer.on('cockpit:full-screen', (_event, full: boolean) => {
  fullScreen = full;
  fullScreenHandler?.(full);
});
bridge.onFullScreen = (handler) => {
  fullScreenHandler = handler;
  handler(fullScreen);
  return () => {
    fullScreenHandler = null;
  };
};

if (process.argv.includes(AGENT_FLAG)) {
  // A call that comes before the console listens is kept for it, not dropped: the link may be asked
  // the moment it is up, and the console takes a moment to start.
  let listening: ((call: AgentCall) => void) | null = null;
  const early: AgentCall[] = [];
  const agent: CockpitAgent = {
    onCall: (handler) => {
      listening = handler;
      for (const call of early.splice(0)) {
        handler(call);
      }
      return () => {
        listening = null;
      };
    },
    reply: (id, answer: AgentAnswer) => {
      ipcRenderer.send('cockpit:agent-reply', { id, answer });
    },
    event: (name, detail) => {
      ipcRenderer.send('cockpit:agent-event', { name, detail });
    },
  };
  ipcRenderer.on('cockpit:agent-call', (_event: Electron.IpcRendererEvent, call: AgentCall) => {
    if (listening) {
      listening(call);
    } else {
      early.push(call);
    }
  });
  bridge.agent = agent;
}

contextBridge.exposeInMainWorld('cockpit', bridge);
