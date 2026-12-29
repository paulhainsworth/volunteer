<script>
  // Public pages for people who organize events. The copy lives in src/lib/content so the
  // same text is written into each page's own HTML file at build time (vite.config.js).
  import ClubSetup from '../lib/components/ClubSetup.svelte';
  import { location } from 'svelte-spa-router';
  import forClubs from '../lib/content/for-clubs.html?raw';
  import bikeRaceVolunteers from '../lib/content/bike-race-volunteers.html?raw';
  import volunteerTimeline from '../lib/content/bike-race-volunteer-timeline.html?raw';
  import shiftDescription from '../lib/content/volunteer-shift-description.html?raw';
  import reminderEmails from '../lib/content/volunteer-reminder-emails.html?raw';

  let setup;
  let sentRequest = false;
  const [clubIntro, clubGuide] = forClubs.split('<!-- organizer-preview -->');
  const pages = {
    '/for-clubs': forClubs,
    '/bike-race-volunteers': bikeRaceVolunteers,
    '/bike-race-volunteer-timeline': volunteerTimeline,
    '/volunteer-shift-description': shiftDescription,
    '/volunteer-reminder-emails': reminderEmails,
  };

  $: content = pages[$location] ?? '';
</script>

<article class="organizer-page">
  {#if $location === '/for-clubs'}
    {@html clubIntro}
    <ClubSetup bind:this={setup} bind:sentRequest />
    {@html clubGuide}
    {#if !sentRequest}<button class="btn btn-primary" on:click={() => setup.start()}>Start my free setup request</button>{/if}
  {:else}
    {@html content}
  {/if}
</article>

<style>
  .organizer-page {
    max-width: 720px;
    margin: 0 auto;
    padding: 2rem 1rem 3rem;
    color: var(--text-primary);
    line-height: 1.6;
  }

  .organizer-page :global(h1) {
    font-size: 2rem;
    line-height: 1.2;
    margin: 0 0 1rem;
    text-wrap: balance;
  }

  .organizer-page :global(h2) {
    font-size: 1.375rem;
    line-height: 1.2;
    margin: 2.25rem 0 0.75rem;
  }

  .organizer-page :global(p) {
    margin: 0 0 1rem;
  }

  .organizer-page :global(.lede) {
    font-size: 1.1rem;
  }

  .organizer-page :global(ul),
  .organizer-page :global(ol) {
    padding-left: 1.25rem;
    margin: 0 0 1rem;
  }

  .organizer-page :global(li) {
    margin-bottom: 0.5rem;
  }

  .organizer-page :global(a) {
    color: var(--primary-color);
    text-decoration: underline;
    text-underline-offset: 0.15em;
    overflow-wrap: anywhere;
  }

  .organizer-page button { border: 0; cursor: pointer; min-height: 46px; font: inherit; }
  .organizer-page button,
  .organizer-page :global(a.cta) {
    display: inline-block;
    padding: 0.75rem 1.5rem;
    border-radius: var(--radius-md);
    background: var(--primary-button-bg);
    color: #fff;
    font-weight: 600;
    text-decoration: none;
  }

  .organizer-page :global(a.cta:hover) {
    background: #0056b3;
  }

  .organizer-page :global(blockquote) {
    margin: 0 0 1rem;
    padding: 1rem 1.25rem;
    border-radius: var(--radius-md);
    background: var(--bg-secondary);
  }

  .organizer-page :global(blockquote p:last-child) {
    margin-bottom: 0;
  }

  .organizer-page :global(.table-scroll) {
    overflow-x: auto;
    margin: 0 0 1rem;
  }

  .organizer-page :global(table) {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }

  .organizer-page :global(caption) {
    padding-bottom: 0.5rem;
    color: var(--text-secondary);
    text-align: left;
  }

  .organizer-page :global(th),
  .organizer-page :global(td) {
    padding: 0.5rem 0.75rem 0.5rem 0;
    border-bottom: 1px solid var(--border-color);
    text-align: right;
  }

  .organizer-page :global(th:first-child) {
    text-align: left;
  }

  .organizer-page :global(tbody th) {
    font-weight: 400;
  }

  .organizer-page :global(tfoot th),
  .organizer-page :global(tfoot td) {
    font-weight: 600;
  }
</style>
