<script lang="ts">
  import type { StationSession } from '../session/station.svelte.ts';
  import type { SignalInfo } from '../session/catalogue.ts';
  import { inUnit, shortPath } from '../lib/format.ts';
  import { steady } from '../hud/steady.ts';

  let { session, laneColors }: { session: StationSession; laneColors: readonly number[] } = $props();

  const MAX_ROWS = 300;

  let query = $state('');
  // The catalogue changes with every frame; listing it a few times a second is plenty.
  let signals = $state<SignalInfo[]>([]);

  $effect(() => {
    const refresh = (): void => {
      signals = session.catalogue.list();
    };
    refresh();
    const timer = setInterval(refresh, 250);
    return () => clearInterval(timer);
  });

  const shown = $derived.by(() => {
    const needle = query.trim().toLowerCase();
    // A row is found by what it shows as well as by its queue and path: a servo's reading reads "Lamp shoulder", which neither of those says.
    const matched = needle === '' ? signals : signals.filter((signal) => `${signal.queueId}${signal.path} ${session.labelOf(signal)}`.toLowerCase().includes(needle));
    return matched.slice(0, MAX_ROWS);
  });

  /**
   * A signal's value now and the least and most seen, written alike, as its row has been over the last minute, and the
   * unit they are in, the number's prefix taken into it (`inUnit`): a clock read in kHz is 1.50 GHz, not 1.50M.
   */
  function written(signal: SignalInfo): { value: string; unit: string; min: string; max: string } {
    const [value, min, max] = steady.numbers(`panel.${signal.id}`, signal.last, signal.min, signal.max);
    const now = inUnit(value!, signal.unit);
    return { value: now.number, unit: now.unit, min: inUnit(min!, signal.unit).number, max: inUnit(max!, signal.unit).number };
  }

  function colorCss(id: string): string {
    return `#${session.colorOf(id, laneColors).toString(16).padStart(6, '0')}`;
  }
</script>

<section class="signals" aria-label="Signals">
  <header>
    <h2>Signals <span class="num count">{signals.length}</span></h2>
    <input bind:value={query} aria-label="Filter signals" placeholder="Filter" spellcheck="false" autocomplete="off" />
  </header>
  {#if shown.length === 0}
    <p class="empty">{signals.length === 0 ? 'Nothing reported yet.' : 'No signal matches.'}</p>
  {/if}
  <ul>
    {#each shown as signal (signal.id)}
      {@const pinned = session.pinned.includes(signal.id)}
      {@const said = written(signal)}
      <li>
        <button
          class="signal"
          class:pinned
          data-signal-id={signal.id}
          data-pinned={pinned ? 'true' : 'false'}
          onclick={() => session.togglePin(signal.id)}
          title="{signal.queueId}#{signal.path}"
        >
          <span class="dot" style:background={pinned ? colorCss(signal.id) : 'transparent'}></span>
          <span class="path">{signal.label === undefined ? shortPath(signal.path, 30) : session.labelOf(signal)}</span>
          <span class="num value">{said.value}</span>
          <span class="num unit">{said.unit}</span>
          <span class="num range" title="{said.min} to {said.max} {said.unit}">
            <span class="min">{said.min}</span><span class="between">…</span><span class="max">{said.max}</span>
          </span>
        </button>
      </li>
    {/each}
  </ul>
</section>

<style>
  .signals {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1;
  }

  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 0 var(--space-2) var(--space-3);
  }

  h2 {
    font-size: var(--text);
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--ink-muted);
  }

  .count {
    color: var(--ink);
    margin-left: 4px;
  }

  input {
    background: var(--control-bg);
    border: 1px solid var(--panel-edge);
    border-radius: var(--radius-small);
    color: var(--ink);
    padding: 6px 10px;
    font: 500 15px / 1.2 var(--font);
    width: 140px;
    outline: none;
  }

  input:focus {
    border-color: var(--pulse);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0 var(--space-2) 0 0;
    overflow-y: auto;
    flex: 1;
    min-height: 0;
    scrollbar-width: thin;
    scrollbar-color: var(--ink-faint) transparent;
  }

  /* Fixed columns, the same in every row, so that the list reads as a table: nothing shifts with what a cell holds. */
  .signal {
    width: 100%;
    display: grid;
    /* A value is at most six characters (`-1.23m`), in the mono font this row is set in, which is what `ch` measures here; its unit at most five (`ticks`), set smaller. */
    grid-template-columns: 14px minmax(0, 1fr) 6ch calc(5ch * 0.86) calc(6ch * 0.86) 1ch calc(6ch * 0.86);
    align-items: center;
    column-gap: 6px;
    padding: 9px 10px;
    font: 500 14px / 1.25 var(--mono);
    border: 0;
    border-radius: var(--radius-small);
    background: transparent;
    color: var(--ink);
    text-align: left;
    cursor: pointer;
    transition: background 100ms ease;
  }

  .signal:hover {
    background: var(--wash);
  }

  .signal.pinned {
    background: var(--wash-strong);
  }

  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 1px solid var(--panel-edge);
  }

  .path {
    font: 500 15px / 1.25 var(--mono);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink);
  }

  .value {
    font-size: 14px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    text-align: right;
    white-space: nowrap;
  }

  .unit {
    font-size: 12px;
    color: var(--ink-muted);
    white-space: nowrap;
    overflow: hidden;
  }

  .range {
    display: contents;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .min,
  .max {
    color: var(--ink-faint);
    text-align: right;
  }

  .between {
    color: var(--ink-faint);
    text-align: center;
    opacity: 0.7;
  }

  .empty {
    color: var(--ink-faint);
    padding: 0 var(--space-2);
  }
</style>
