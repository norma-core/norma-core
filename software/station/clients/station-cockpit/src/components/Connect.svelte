<script lang="ts">
  import AgentLinkCard from './AgentLinkCard.svelte';
  import AddressForm from './AddressForm.svelte';

  /**
   * The start screen: where the console is attached to its first station. The
   * form is the address form the bar uses for every station after it; what
   * becomes of the address is the console's. The agent card is here too, so
   * that a person can hand the console to a coding agent before any station
   * is attached; an agent can attach the first one.
   */
  let {
    initialAddress = '',
    onConnect,
    agentLink = null,
  }: {
    /** An address to start with, from `?station=`; it is still the person's click that connects. */
    initialAddress?: string;
    /** Attaches the console to the address; returns what was wrong with it, or null once it is connecting. */
    onConnect: (address: string) => string | null;
    /** Where the agent link is, as the page tells it; null where nothing told it. */
    agentLink?: AgentLinkInfo | null;
  } = $props();
</script>

<main class="connect">
  <div class="intro">
    <p class="brand">NormaCore Cockpit</p>
    <h1>Connect to a station</h1>
    <p class="lead">
      Any station on your network: a robot, a bench machine, a Raspberry Pi. The console is only a client, so nothing
      needs to be installed on the station. More stations can be added from the bar once the console is open: each is a
      site of its own, with its own bench and its own timeline. A coding agent can attach one from the card on this
      screen.
    </p>

    <AddressForm {initialAddress} {onConnect} recents />
  </div>

  {#if agentLink}
    <AgentLinkCard info={agentLink} />
  {/if}
</main>

<style>
  .connect {
    box-sizing: border-box;
    height: 100%;
    padding: clamp(28px, 8vh, 96px) clamp(28px, 9vw, 140px);
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(360px, 520px);
    align-items: start;
    gap: var(--space-7);
    max-width: 1600px;
    overflow-y: auto;
  }

  /* The agent card stands beside the form where there is room, and under it where there is not. */
  .intro {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    min-width: 0;
  }

  @media (max-width: 1280px) {
    .connect {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .brand {
    color: var(--pulse);
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    font-size: var(--text);
  }

  h1 {
    font-size: clamp(38px, 5vw, 84px);
    line-height: 1.02;
    letter-spacing: -0.02em;
    font-weight: 800;
    max-width: 14ch;
  }

  .lead {
    color: var(--ink-muted);
    font-size: var(--text-l);
    max-width: 46ch;
  }
</style>
