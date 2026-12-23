<script lang="ts">
  import { onDestroy } from 'svelte';
  import { InvalidStationAddress, isMeshInvite, parseStationAddress } from '@normacore/station-client';
  import { forgetStation, loadRecents, rememberStation, type RecentStation } from '../lib/recents.ts';

  /**
   * Where a station's address is typed to attach the console to it: the
   * first station, from the start screen, or another one, from the bar. What
   * becomes of the address is the console's (`onConnect`); the form says what
   * was wrong with it.
   */
  let {
    initialAddress = '',
    onConnect,
    attached = [],
    onDisconnect,
    recents = false,
    compact = false,
    label = 'Station address',
  }: {
    /** An address to start with, from `?station=`; it is still the person's click that connects. */
    initialAddress?: string;
    /** Attaches the console to the address; returns what was wrong with it, or null once it is connecting. */
    onConnect: (address: string) => string | null;
    attached?: string[];
    onDisconnect?: (address: string) => void;
    /** Whether to offer the stations connected to before, under the form. */
    recents?: boolean;
    /** Set smaller, for a place that is not a page of its own. */
    compact?: boolean;
    /** What the address field is called for assistive technology. */
    label?: string;
  } = $props();

  // The form starts with the address and is the person's from then on: the initial value is all that is wanted.
  // svelte-ignore state_referenced_locally
  let address = $state(initialAddress);
  let error = $state<string | null>(null);
  // The recents are listed where the form asks for them at its start; the prop is not read again after.
  // svelte-ignore state_referenced_locally
  let shown = $state<RecentStation[]>(recents ? loadRecents() : []);

  let meshId = $state('');
  async function showMeshId(): Promise<void> {
    try {
      meshId = (await window.cockpit?.mesh?.nodeId()) ?? '';
    } catch {
      error = 'Could not open the local Mesh identity.';
    }
  }

  let pairing = $state(false);
  let disposed = false;
  onDestroy(() => { disposed = true; });

  async function connect(value: string): Promise<void> {
    if (pairing) return;
    value = value.trim();
    if (isMeshInvite(value)) {
      address = '';
      if (!window.cockpit?.mesh) {
        error = 'Pairing requires a Mesh-enabled Cockpit build.';
        return;
      }
      pairing = true;
      error = null;
      try {
        value = await window.cockpit.mesh.pair(value);
        if (disposed) return;
        address = value;
      } catch {
        error = 'Could not pair. Check that Station is online with Mesh enabled, then paste the invite again.';
        return;
      } finally {
        pairing = false;
      }
    }
    let said: string;
    try {
      said = parseStationAddress(value).label;
    } catch (cause) {
      error = cause instanceof InvalidStationAddress ? cause.message : String(cause);
      return;
    }
    error = onConnect(value);
    if (error === null) {
      shown = rememberStation(value, said);
    }
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (address.trim() !== '') {
      void connect(address);
    }
  }

  function forget(event: MouseEvent, recent: RecentStation): void {
    event.stopPropagation();
    shown = forgetStation(recent.address);
    onDisconnect?.(recent.address);
  }
</script>

<form class:compact onsubmit={submit}>
  <input
    bind:value={address}
    disabled={pairing}
    aria-label={label}
    placeholder={window.cockpit?.mesh ? (compact ? 'Host or Mesh invite' : 'Station address, Mesh invite or ID') : 'robot.local, 10.0.0.5, or the web interface address'}
    spellcheck="false"
    autocomplete="off"
  />
  <button type="submit" disabled={pairing || address.trim() === ''}>{pairing ? 'Pairing…' : 'Connect'}</button>
</form>
{#if window.cockpit?.mesh && !compact}
  <div class="mesh-id">
    {#if meshId}
      <span>Cockpit Mesh ID</span>
      <code>{meshId}</code>
    {:else}
      <button type="button" onclick={showMeshId}>Show my Mesh ID</button>
    {/if}
  </div>
{/if}
{#if error}
  <p class="error" role="alert">{error}</p>
{/if}

{#if recents && shown.length > 0}
  <section class="recents">
    {#if !compact}
      <h2>Recent</h2>
    {/if}
    <ul>
      {#each shown as recent (recent.address)}
        {@const action = attached.includes(recent.address) ? 'Disconnect and forget' : 'Forget'}
        <li>
          <button class="recent" onclick={() => connect(recent.address)}>{recent.label}</button>
          <button class="forget" onclick={(event) => forget(event, recent)} title="{action} {recent.label}" aria-label="{action} {recent.label}">✕</button>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  form {
    display: flex;
    gap: var(--space-3);
    margin-top: var(--space-4);
    flex-wrap: wrap;
  }

  input {
    flex: 1 1 420px;
    min-width: 0;
    background: var(--panel);
    border: 1px solid var(--panel-edge);
    border-radius: var(--radius);
    padding: 18px 22px;
    font: 500 var(--text-xl) / 1.2 var(--mono);
    color: var(--ink);
    outline: none;
    transition: border-color 120ms ease, box-shadow 120ms ease;
  }

  input::placeholder {
    color: var(--ink-faint);
    font-family: var(--font);
    font-size: var(--text);
  }

  input:focus {
    border-color: var(--pulse);
    box-shadow: 0 0 0 4px rgb(56 214 255 / 0.16);
  }

  button {
    cursor: pointer;
    border: 0;
    border-radius: var(--radius);
    transition: transform 100ms ease, background 120ms ease, opacity 120ms ease;
  }

  button:disabled {
    cursor: default;
    opacity: 0.55;
  }

  button[type='submit'] {
    background: var(--live);
    color: #04140c;
    font-weight: 800;
    font-size: var(--text-l);
    padding: 18px 44px;
  }

  button[type='submit']:not(:disabled):hover {
    transform: translateY(-1px);
  }

  .mesh-id {
    color: var(--ink-faint);
    font-size: var(--text);
    overflow-wrap: anywhere;
  }

  .mesh-id button {
    background: transparent;
    color: var(--pulse);
    padding: 6px 0;
  }

  .mesh-id code {
    display: block;
    user-select: all;
  }

  .error {
    color: var(--danger);
    font-size: var(--text-l);
    font-weight: 600;
  }

  .recents {
    margin-top: var(--space-6);
  }

  h2 {
    color: var(--ink-muted);
    font-size: var(--text);
    text-transform: uppercase;
    letter-spacing: 0.12em;
    margin-bottom: var(--space-3);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  li {
    display: flex;
    align-items: stretch;
    gap: var(--space-2);
  }

  .recent {
    background: var(--panel);
    border: 1px solid var(--panel-edge);
    color: var(--ink);
    font: 500 var(--text) / 1.2 var(--mono);
    padding: 14px 20px;
    min-width: 320px;
    text-align: left;
  }

  .recent:hover {
    background: rgb(56 214 255 / 0.12);
    border-color: var(--pulse);
  }

  .forget {
    background: transparent;
    color: var(--ink-faint);
    padding: 0 14px;
  }

  .forget:hover {
    color: var(--danger);
  }

  .forget,
  .recent {
    user-select: none;
  }

  /* Smaller, for the bar's popover: the same form with less of a page about it. */
  .compact {
    margin-top: 0;
    flex-wrap: nowrap;
  }

  .compact input {
    flex: 1 1 260px;
    padding: 10px 14px;
    font-size: var(--text);
  }

  .compact ~ .recents {
    margin-top: var(--space-4);
  }

  .compact ~ .recents .recent {
    min-width: 0;
    padding: 8px 14px;
  }
</style>
