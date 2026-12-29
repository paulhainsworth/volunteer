<script>
  import { onMount, tick } from 'svelte';
  import { auth } from '../stores/auth';
  import {
    analyticsEnabled, clearAnalyticsCookies, createAnalytics, preferenceKey,
    publicAnalyticsPage, readAnalyticsPreference, saveAnalyticsPreference,
  } from '../analytics';

  let enabled = false;
  let eligible = false;
  let browserOptOut = false;
  let preference = null;
  let settingsOpen = false;
  let settingsButton;
  let rejectButton;
  const updateAnalytics = createAnalytics();

  onMount(() => {
    enabled = analyticsEnabled();
    if (!enabled) return;

    browserOptOut = navigator.globalPrivacyControl === true;
    preference = readAnalyticsPreference();
    if (browserOptOut || preference !== 'granted') clearAnalyticsCookies();

    let authState;
    function update() {
      const page = publicAnalyticsPage();
      eligible = Boolean(page && !authState.loading && !authState.user);
      updateAnalytics(eligible && !browserOptOut && preference === 'granted' ? page : null);
    }

    function syncPreference(event) {
      if (event.key !== preferenceKey && event.key !== null) return;
      const wasGranted = preference === 'granted';
      preference = readAnalyticsPreference();
      if (preference !== 'granted') clearAnalyticsCookies();
      // Withdrawn in another tab: reload so this tab's Google tag stops too.
      if (wasGranted && preference !== 'granted') {
        window.location.reload();
        return;
      }
      update();
    }

    const unsubscribe = auth.subscribe((state) => {
      authState = state;
      update();
    });
    window.addEventListener('hashchange', update);
    window.addEventListener('popstate', update);
    window.addEventListener('storage', syncPreference);

    return () => {
      updateAnalytics(null);
      unsubscribe();
      window.removeEventListener('hashchange', update);
      window.removeEventListener('popstate', update);
      window.removeEventListener('storage', syncPreference);
    };
  });

  async function toggleSettings() {
    settingsOpen = !settingsOpen;
    if (settingsOpen && !browserOptOut) {
      await tick();
      rejectButton?.focus();
    }
  }

  async function choose(value) {
    const withdrawing = preference === 'granted' && value !== 'granted';
    preference = saveAnalyticsPreference(value);
    updateAnalytics(eligible && !browserOptOut && preference === 'granted' ? publicAnalyticsPage() : null);
    if (preference !== 'granted') clearAnalyticsCookies();
    // A loaded Google tag can keep sending its own events, so reload to unload it.
    if (withdrawing) {
      window.location.reload();
      return;
    }
    const returnFocus = settingsOpen ? settingsButton : document.getElementById('main-content');
    settingsOpen = false;
    await tick();
    returnFocus?.focus({ preventScroll: true });
  }

  $: showPanel = settingsOpen || (eligible && !browserOptOut && preference === null);
</script>

{#if enabled}
  <button type="button" class="settings" bind:this={settingsButton} on:click={toggleSettings}
    aria-expanded={showPanel} aria-controls={showPanel ? 'analytics-settings' : undefined}>
    Analytics settings
  </button>
  {#if showPanel}
    <section id="analytics-settings" aria-label="Analytics preferences">
      {#if browserOptOut}
        <p>Your browser’s Global Privacy Control keeps analytics off.</p>
      {:else}
        <p>Analytics is optional. We use Google Analytics cookies to count visits, shift selections, signup link requests and organizer inquiries on public pages. You can change your choice any time in Analytics settings.</p>
        <p><a href="/privacy">Privacy notice</a> · <a href="https://policies.google.com/technologies/partner-sites" rel="noreferrer">How Google uses this data</a></p>
        {#if preference !== null}
          <p>Analytics is {preference === 'granted' ? 'allowed' : 'off'} in this browser.</p>
        {/if}
        <div class="choices">
          <button type="button" bind:this={rejectButton} on:click={() => choose('denied')}>Keep analytics off</button>
          <button type="button" on:click={() => choose('granted')}>Allow analytics</button>
        </div>
      {/if}
    </section>
  {/if}
{/if}

<style>
  .settings {
    border: 0;
    background: transparent;
    color: var(--text-primary);
    min-height: 44px;
    padding: 0.5rem;
    text-decoration: underline;
  }

  section {
    position: fixed;
    z-index: 20;
    inset-inline: 0.75rem;
    bottom: 0.75rem;
    margin-inline: auto;
    max-width: 34rem;
    padding: 1rem;
    border: 1px solid var(--input-border);
    border-radius: 0.5rem;
    background: var(--bg-primary);
    color: var(--text-primary);
    box-shadow: var(--shadow-lg);
    text-align: start;
  }

  p {
    margin: 0 0 0.5rem;
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .choices button {
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 0.375rem;
    background: var(--bg-tertiary);
    color: var(--text-primary);
  }

  button {
    font: inherit;
    cursor: pointer;
  }
</style>
