<script lang="ts">
  import { isMeshStationAddress, parseMeshStationAddress, parseStationAddress } from '@normacore/station-client';
  import { untrack } from 'svelte';
  import Console from './components/Console.svelte';
  import Connect from './components/Connect.svelte';
  import { agentScreen, agentWorld, attachAgentLink } from './agent/link.ts';
  import { ConsoleModel } from './console/model.svelte.ts';
  import { withdrawMotion } from './console/site.svelte.ts';
  import { runTray } from './tray/run.ts';
  import { themeFromParams } from './hud/themes.ts';
  import { parseTree } from './layout/tree.ts';
  import { loadSites, saveSites } from './lib/sites.ts';

  // `?theme=` picks a visual direction; `?station=` connects without a stop at the form, once for each site.
  const params = new URLSearchParams(location.search);
  const theme = themeFromParams(params);
  const model = new ConsoleModel();
  // The agent's layout calls see the canvas; until a console measures one, the window's own is the best there is.
  model.viewport.w = window.innerWidth;
  model.viewport.h = window.innerHeight;
  // Where the agent link is, as the page tells it: the first screen has it too, so an agent can attach the first station.
  let agentLink = $state<AgentLinkInfo | null>(window.cockpit?.onAgentLink ? { state: 'starting' } : null);

  $effect(() => {
    // Starting the model touches reactive state; tracked, it would restart on every change.
    untrack(() => model.start());
    return () => model.stop();
  });

  // The link is answered from the console whether a station is shown or the first screen is; a site added by an agent is added to this model.
  $effect(() => attachAgentLink(agentWorld(model), agentScreen(model)));

  $effect(() => {
    const subscribe = window.cockpit?.onAgentLink;
    if (!subscribe) {
      return;
    }
    return subscribe((info) => {
      agentLink = info;
    });
  });

  // `?layout=` opens with a tree of station, as an agent would set it: what is wrong with it is said here and the rest is kept.
  // The tree and the stations the console opens on are the console as found, which the log of changes counts from: none of it is a change.
  const layout = params.get('layout');
  if (layout !== null) {
    try {
      const read = parseTree(JSON.parse(layout));
      model.changes.asFound(() => model.setLayout(read.node));
      for (const problem of read.problems) {
        console.warn(`layout: ${problem}`);
      }
    } catch (error) {
      console.warn(`layout: not JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // The stations asked for; where there are none, the sites the console showed last, so that it opens on them again.
  const asked = params.getAll('station');
  for (const address of asked.length > 0 ? asked : loadSites()) {
    try {
      if (isMeshStationAddress(address)) {
        parseMeshStationAddress(address);
      } else {
        parseStationAddress(address);
      }
    } catch {
      // Not an address: the form is shown with the first of them filled in, and says what is wrong.
      continue;
    }
    model.changes.asFound(() => model.addSite(address));
  }

  // The console's sites are kept from one run to the next, in their order.
  $effect(() => {
    saveSites(model.sites.map((site) => site.address));
  });

  // The tray, where there is a link: what it shows is worked out here and painted here, and the main process shows it.
  $effect(() => {
    const bridge = window.cockpit;
    if (!bridge?.tray || !bridge.agent) {
      return;
    }
    const link = () => {
      const info = agentLink ?? { state: 'starting' as const };
      return info.start === undefined ? { state: info.state } : { state: info.state, start: info.start };
    };
    return untrack(() => runTray(model, link, { platform: bridge.platform, agent: bridge.agent!, tray: bridge.tray! }));
  });

  // What a person chooses in the tray that is the console's to do: Motion off, as the Motion panel turns it off, or a site shown.
  $effect(() =>
    window.cockpit?.tray?.onAction((action) => {
      if (action.do === 'motion-off') {
        withdrawMotion(model.sites, action.site);
      } else if (action.do === 'site' && model.site(action.site) !== undefined) {
        model.currentId = action.site;
      }
    }),
  );

  // The app launched again with a station names it as another site of this console, where its window is still open.
  $effect(() => window.cockpit?.openSites?.((addresses: string[]) => {
    for (const address of addresses) {
      model.addSite(address);
    }
  }));
</script>

{#if model.sites.length === 0}
  <Connect initialAddress={asked[0] ?? ''} onConnect={(address) => model.addSite(address)} {agentLink} />
{:else}
  <Console {model} {theme} {agentLink} />
{/if}
