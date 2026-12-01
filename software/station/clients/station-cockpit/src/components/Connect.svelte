<script lang="ts">
  import AddressForm from './AddressForm.svelte';

  /**
   * The start screen: where the console is attached to its first station. The
   * form is the address form the bar uses for every station after it; what
   * becomes of the address is the console's.
   */
  let {
    initialAddress = '',
    onConnect,
  }: {
    /** An address to start with, from `?station=`; it is still the person's click that connects. */
    initialAddress?: string;
    /** Attaches the console to the address; returns what was wrong with it, or null once it is connecting. */
    onConnect: (address: string) => string | null;
  } = $props();
</script>

<main class="connect">
  <p class="brand">NormaCore Cockpit</p>
  <h1>Connect to a station</h1>
  <p class="lead">
    Any station on your network: a robot, a bench machine, a Raspberry Pi. The console is only a client, so nothing
    needs to be installed on the station. More stations can be added from the bar once the console is open: each is a
    site of its own, with its own bench and its own timeline.
  </p>

  <AddressForm {initialAddress} {onConnect} recents />
</main>

<style>
  .connect {
    box-sizing: border-box;
    height: 100%;
    padding: clamp(28px, 8vh, 96px) clamp(28px, 9vw, 140px);
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    max-width: 1500px;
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
