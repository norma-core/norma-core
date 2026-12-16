<script lang="ts">
  /**
   * Where the console tells a person how to hand it to a coding agent: the
   * guide URL to give the agent, which holds no key and tells it where the key
   * is kept; then, asked for, the MCP endpoint, a ready client entry, and the
   * guide URL that carries the token, for an agent on another computer. That
   * one is a key, and the card says so plainly.
   *
   * It says what the link is doing too: starting, on, off because the app was
   * started with COCKPIT_AGENT=0, or failed with what stopped it.
   */
  let {
    info,
    compact = false,
  }: {
    info: AgentLinkInfo;
    /** Set smaller, inside the console's drawer rather than on a page of its own. */
    compact?: boolean;
  } = $props();

  let copied = $state<string | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let mcpOpen = $state(false);

  const endpoint = $derived(info.mcp?.url ?? '');
  const config = $derived(info.mcp === undefined ? '' : JSON.stringify({ mcpServers: { 'station-cockpit': info.mcp } }, null, 2));
  const remote = $derived(info.mcp === undefined ? '' : `npx -y mcp-remote ${info.mcp.url} --header "Authorization: ${info.mcp.headers.Authorization}"`);

  /** Puts text on the clipboard; the older way is kept for a window where the newer one is not offered. */
  async function put(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        return document.execCommand('copy');
      } finally {
        area.remove();
      }
    }
  }

  async function copy(text: string | undefined, what: string): Promise<void> {
    if (text === undefined || text === '') {
      return;
    }
    copied = (await put(text)) ? what : 'failed';
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copied = null;
    }, 2000);
  }

  function select(event: FocusEvent): void {
    (event.currentTarget as HTMLInputElement | HTMLTextAreaElement).select();
  }
</script>

<section class="agent-card" class:compact aria-labelledby="agent-card-title">
  <p class="eyebrow">Coding agent</p>
  <h2 id="agent-card-title">{info.state === 'on' && info.start ? 'Give this URL to your agent' : 'Agent link'}</h2>

  {#if info.state === 'on'}
    {#if info.start}
      <p class="lead">Give it to a coding agent on this computer. The page it returns describes this console's API, how to connect over MCP, and what to read first.</p>
      <div class="field">
        <textarea readonly rows="1" value={info.start} aria-label="Agent URL" spellcheck="false" onfocus={select}></textarea>
        <button class="copy" onclick={() => copy(info.start, 'url')}>{copied === 'url' ? 'Copied' : 'Copy URL'}</button>
      </div>
      <p class="note">The URL holds no key: the page tells the agent where the key is kept, in a file only you can read on this computer.</p>

      <button class="show-mcp" aria-expanded={mcpOpen} onclick={() => (mcpOpen = !mcpOpen)}>
        {mcpOpen ? 'Hide MCP info' : 'Show MCP info'}
      </button>

      {#if mcpOpen}
        <div class="mcp-info">
          {#if info.guide}
            <p class="label">For an agent on another computer</p>
            <div class="field">
              <textarea readonly rows="2" value={info.guide} aria-label="Agent link URL with the key" spellcheck="false" onfocus={select}></textarea>
              <button class="copy" onclick={() => copy(info.guide, 'keyed')}>{copied === 'keyed' ? 'Copied' : 'Copy URL'}</button>
            </div>
            <p class="secret">This URL is the key to this console. Anyone who holds it and reaches this machine's link can arrange the screen and, on sites where Motion is allowed, move servos, set the light of a Wi-Fi lamp and set or stop a camera's capture.</p>
          {/if}
          <p class="label">Endpoint</p>
          <div class="field">
            <input readonly value={endpoint} aria-label="MCP endpoint" spellcheck="false" onfocus={select} />
            <button class="copy" onclick={() => copy(endpoint, 'endpoint')}>{copied === 'endpoint' ? 'Copied' : 'Copy'}</button>
          </div>
          <p class="label">Client configuration</p>
          <pre>{config}</pre>
          <button class="copy" onclick={() => copy(config, 'config')}>{copied === 'config' ? 'Copied' : 'Copy configuration'}</button>
          <p class="label">A client that only speaks over its input and output</p>
          <pre>{remote}</pre>
          <button class="copy" onclick={() => copy(remote, 'remote')}>{copied === 'remote' ? 'Copied' : 'Copy command'}</button>
        </div>
      {/if}

      {#if copied === 'failed'}
        <p class="failed" role="status">The text could not be copied; select it and copy it by hand.</p>
      {/if}
    {:else}
      <p class="lead">The link is on, but the console did not say its guide URL.</p>
    {/if}
  {:else if info.state === 'starting'}
    <p class="lead" role="status">Starting the agent link…</p>
  {:else if info.state === 'failed'}
    <p class="lead" role="alert">The agent link could not start: {info.problem ?? 'the console did not say why'}.</p>
    <p class="note">The console itself still works. Start it again to try the link once more.</p>
  {:else}
    <p class="lead">The agent link is off.</p>
    <p class="note">{info.problem ?? 'Start the console without COCKPIT_AGENT=0 to connect a coding agent.'}</p>
  {/if}
</section>

<style>
  .agent-card {
    box-sizing: border-box;
    max-width: 900px;
    padding: 20px;
    display: grid;
    gap: 10px;
    background: var(--panel);
    border: 1px solid var(--panel-edge);
    border-radius: var(--radius-panel);
  }

  .agent-card.compact {
    max-width: none;
    padding: 0;
    background: transparent;
    border: 0;
  }

  .eyebrow {
    color: var(--pulse);
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  h2 {
    font-size: 24px;
    line-height: 1.15;
    letter-spacing: -0.01em;
  }

  .compact h2 {
    font-size: 20px;
  }

  .lead {
    color: var(--ink-muted);
    max-width: 72ch;
    line-height: 1.4;
  }

  .field {
    display: flex;
    gap: 8px;
    align-items: stretch;
    flex-wrap: wrap;
  }

  .field input,
  .field textarea {
    flex: 1 1 320px;
    min-width: 0;
    padding: 10px 12px;
    color: var(--ink);
    background: var(--control-bg);
    border: 1px solid var(--panel-edge);
    border-radius: var(--radius-small);
    font: 500 13px / 1.3 var(--mono);
    user-select: text;
  }

  .field textarea {
    resize: none;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .field input:focus,
  .field textarea:focus {
    outline: 2px solid var(--pulse);
    outline-offset: 1px;
  }

  .copy {
    cursor: pointer;
    padding: 8px 12px;
    color: var(--pulse);
    background: var(--control-bg);
    border: 1px solid var(--pulse);
    border-radius: var(--radius-small);
    font: 600 14px / 1.2 var(--font);
  }

  .copy:hover {
    background: var(--wash);
  }

  .secret {
    color: var(--warn);
    font-size: 14px;
    line-height: 1.4;
  }

  pre {
    font-family: var(--mono);
    user-select: text;
  }

  .show-mcp {
    justify-self: start;
    cursor: pointer;
    padding: 8px 12px;
    color: var(--ink-muted);
    background: transparent;
    border: 1px solid var(--panel-edge);
    border-radius: var(--radius-small);
    font: 600 14px / 1.2 var(--font);
  }

  .show-mcp:hover {
    color: var(--ink);
    border-color: var(--pulse);
  }

  .mcp-info {
    display: grid;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--panel-edge);
    border-radius: var(--radius-small);
    background: rgb(0 0 0 / 0.12);
  }

  .label {
    color: var(--ink-faint);
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    margin-top: 4px;
  }

  pre {
    margin: 0;
    padding: 10px;
    max-height: 240px;
    overflow: auto;
    color: var(--ink);
    background: rgb(0 0 0 / 0.2);
    border-radius: var(--radius-small);
    font-size: 12px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-all;
  }

  .note,
  .failed {
    color: var(--ink-faint);
    font-size: 14px;
    line-height: 1.4;
  }

  .failed {
    color: var(--danger);
  }
</style>
