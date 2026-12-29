<script>
  import { supabase } from '../supabaseClient';
  import { getTodayDateInPacific } from '../utils/timeDisplay';

  const year = getTodayDateInPacific().slice(0, 4);
  let from = year + '-01-01';
  let until = year + '-12-31';
  let report;
  let busy = false;
  let failed = false;

  async function load() {
    busy = true;
    failed = false;
    report = null;
    try {
      const { data, error } = await supabase.rpc('volunteer_outcomes', { p_from: from, p_until: until });
      if (error || !data) throw new Error();
      report = data;
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<details>
  <summary>Volunteer and organizer outcomes</summary>
  <p>Compare the same race weeks across seasons. Choose up to 366 days, inclusive.</p>
  <form on:submit|preventDefault={load} on:input={() => report = null}>
    <label>From <input type="date" required disabled={busy} bind:value={from} /></label>
    <label>Through <input type="date" required min={from} disabled={busy} bind:value={until} /></label>
    <button disabled={busy}>{busy ? 'Loading…' : 'Show outcomes'}</button>
  </form>
  {#if failed}<p role="alert">Couldn’t load totals. Check your date range and try again.</p>{/if}
  {#if report}
    <div role="status">
      <h3>Omnium shifts in this period</h3>
      <p>{report.confirmed} of {report.spots} spots confirmed · {report.critical} of {report.required} critical spots unfilled.</p>
      <p>{report.cancelled} of {report.confirmed + report.cancelled} assignments currently cancelled.</p>
      <p>{report.returning} of {report.people} confirmed volunteers also held a confirmed shift before {from.slice(0,4)}{report.people ? ' (' + Math.round(100 * report.returning / report.people) + '%)' : ''}.</p>
      <h3>Other clubs</h3>
      <p>{report.inquiries} setup emails recorded as accepted by the provider during this period. {report.live} of {report.clubs} other events are published now.</p>
      <p>These counts exclude undated shifts and don’t link visitors to signups or inquiries to events.</p>
    </div>
  {/if}
</details>

<style>
  details { margin-top: 1rem; padding: 1rem; border: 1px solid var(--border-color); border-radius: .6rem; }
  summary { line-height: 1.5; font-weight: 600; cursor: pointer; }
  form { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; }
  label { display: grid; gap: .25rem; }
  input, button { font: inherit; min-height: 44px; }
</style>
