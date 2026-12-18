<script>
  import { jobs } from '../jobGuides';

  export let params = {};
  $: name = jobs[params?.id];
</script>

<section class="job-error" aria-labelledby="job-error-title">
  <h1 id="job-error-title">{typeof name === 'string' ? `${name} is unavailable` : 'Volunteer job guide unavailable'}</h1>
  <p>Reload this page to try again, or go back to the shift list.</p>
  <div class="actions">
    <button type="button" on:click={() => window.location.reload()}>Reload page</button>
    <a href="#/volunteer">Browse open shifts</a>
  </div>
</section>

<style>
  .job-error {
    max-width: 64rem;
    margin: 0 auto;
    padding: 1.5rem 0 3rem;
  }

  .actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 1rem;
  }

  button {
    min-height: 44px;
    padding: 0.5rem 1rem;
    border: 0;
    border-radius: var(--radius-md);
    background: var(--primary-button-bg);
    color: #fff;
    font-weight: 600;
  }
</style>
