<script lang="ts">
  /**
   * The person's side of agent motion: a switch for each site, off until they
   * say so. Allowing motion moves nothing by itself; it lets an agent move
   * servos through the console's guarded tools: one at a time, or several of
   * one bus together through a short chain of small poses. Turning it off refuses
   * new moves and stops one running; it does not release torque, because a
   * joint let go under gravity can fall.
   *
   * The same switch lets an agent set the light of a Wi-Fi lamp the site's
   * station reaches, and the format a USB camera of the station captures
   * with, or stop its capture: those too are commands to the station, and
   * move nothing.
   *
   * Asking is two steps, so a stray click cannot allow motion: the first says
   * what would be allowed, the second confirms it.
   */
  import { onDestroy } from 'svelte';
  import { withdrawMotion, type SiteModel } from '../console/site.svelte.ts';

  let { sites }: { sites: SiteModel[] } = $props();

  /** The site whose allowance is waiting for its second click. */
  let arming = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function ask(site: SiteModel): void {
    arming = site.id;
    clearTimeout(timer);
    timer = setTimeout(() => {
      arming = null;
    }, 8000);
  }

  function approve(site: SiteModel): void {
    site.allowMotion(true);
    arming = null;
    clearTimeout(timer);
  }

  function refuse(site: SiteModel): void {
    site.allowMotion(false);
    arming = null;
    clearTimeout(timer);
  }

  function refuseAll(): void {
    withdrawMotion(sites);
    arming = null;
    clearTimeout(timer);
  }

  onDestroy(() => clearTimeout(timer));
</script>

<section class="motion-panel" aria-labelledby="motion-title">
  <p class="eyebrow">Agent motion</p>
  <h2 id="motion-title">Allow agents to move servos</h2>
  <p class="lead">
    Motion is off until you allow it for a site. An agent can then move one servo at a time, or several of one bus together
    through a chain of up to 12 poses, at most 64 ticks from one to the next, slowly, inside their calibrated ranges. Allowing it
    moves nothing by itself. Turning it off refuses new moves and stops one running; it does not
    release torque.
  </p>
  <p class="lead">
    Where the site's station has a DOGZILLA, allowing motion also lets an agent run its built-in actions and send a
    neutral stop command. Once a DOGZILLA takes an action, it runs to its end on the robot and cannot be cut short by
    turning motion off or losing the station.
  </p>
  <p class="lead">
    Where the site's station reaches a Wi-Fi lamp, allowing motion also lets an agent set that lamp's light: its mode, colour
    and brightness. It moves nothing of the lamp.
  </p>
  <p class="lead">
    It also lets an agent set the format a USB camera of the station captures with, or stop its capture until it is set
    again. A format change restarts the camera for a moment, and on an older station every camera of that station.
  </p>

  <ul class="sites">
    {#each sites as site (site.id)}
      <li data-site={site.id}>
        <div class="who">
          <strong>{site.label}</strong>
          <span class="address">{site.address}</span>
        </div>
        {#if site.motionAllowed}
          <button class="on" onclick={() => refuse(site)}>Motion allowed, turn off</button>
        {:else if arming === site.id}
          <span class="confirm">
            <button class="danger" onclick={() => approve(site)}>Confirm allow motion</button>
            <button class="quiet" onclick={() => (arming = null)}>Cancel</button>
          </span>
        {:else}
          <button class="ask" onclick={() => ask(site)}>Allow motion</button>
        {/if}
        {#if site.motionNote}
          <p class="note" role="status">{site.motionNote}</p>
        {/if}
      </li>
    {/each}
  </ul>

  {#if sites.some((site) => site.motionAllowed)}
    <button class="all-off" onclick={refuseAll}>Turn off motion on every site</button>
  {/if}
  <p class="safety">A person must watch anything that moves.</p>
</section>

<style>
  .motion-panel {
    display: grid;
    gap: 10px;
  }

  .eyebrow {
    color: var(--pulse);
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  h2 {
    font-size: 20px;
    line-height: 1.15;
    letter-spacing: -0.01em;
  }

  .lead {
    color: var(--ink-muted);
    max-width: 72ch;
    line-height: 1.4;
  }

  .sites {
    display: grid;
    gap: 8px;
  }

  li {
    display: grid;
    gap: 8px;
    padding: 10px 12px;
    background: var(--control-bg);
    border: 1px solid var(--panel-edge);
    border-radius: var(--radius-small);
  }

  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
  }

  .who strong {
    font-size: 15px;
  }

  .address {
    color: var(--ink-faint);
    font: 500 12px / 1.3 var(--mono);
    overflow-wrap: anywhere;
  }

  .confirm {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  button {
    justify-self: start;
    cursor: pointer;
    padding: 7px 11px;
    border-radius: var(--radius-small);
    font: 600 14px / 1.2 var(--font);
  }

  .ask {
    color: var(--ink-muted);
    background: transparent;
    border: 1px solid var(--panel-edge);
  }

  .ask:hover {
    color: var(--ink);
    border-color: var(--pulse);
  }

  .danger {
    color: var(--warn);
    background: transparent;
    border: 1px solid var(--warn);
  }

  .danger:hover {
    background: var(--wash);
  }

  .quiet {
    color: var(--ink-muted);
    background: transparent;
    border: 1px solid var(--panel-edge);
  }

  .on {
    color: var(--ink);
    background: transparent;
    border: 1px solid var(--warn);
  }

  .on:hover {
    background: var(--wash);
  }

  .all-off {
    color: var(--warn);
    background: transparent;
    border: 1px solid var(--warn);
  }

  .note {
    color: var(--ink-faint);
    font-size: 13px;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .safety {
    color: var(--warn);
    font-size: 13px;
    line-height: 1.4;
  }
</style>
