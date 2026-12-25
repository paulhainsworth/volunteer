<script>
  import Icon from '../../lib/components/Icon.svelte';

  /** One line of the event page's setup list. Its content stays loaded while closed, so drafts are kept. */
  export let id;
  export let title;
  export let summary = '';
  export let open = false;
  /** Position in the checklist, or null for a setting that isn't a step. */
  export let number = null;
  export let done = false;
  /** The step to do next. */
  export let current = false;
</script>

<section class="step" class:done class:current aria-labelledby="step-{id}">
  <h3>
    <button type="button" id="step-button-{id}" aria-expanded={open} aria-controls="step-panel-{id}" on:click>
      {#if number}<span class="marker" aria-hidden="true">{done ? '✓' : number}</span>{/if}
      <span class="text">
        <span class="title" id="step-{id}">{title}</span>
        <span class="summary">{#if number && done}<span class="visually-hidden">Done. </span>{/if}{summary}</span>
      </span>
      <span class="chevron" class:open><Icon name="chevron" /></span>
    </button>
  </h3>
  <div class="panel" class:numbered={number} id="step-panel-{id}" hidden={!open}><slot /></div>
</section>

<style>
  .step {
    border-bottom: 1px solid var(--border-color);
  }

  .step:last-child {
    border-bottom: 0;
  }

  h3 {
    margin: 0;
    font-size: 1rem;
  }

  button {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    width: 100%;
    min-height: 68px;
    padding: 0.75rem 1.25rem;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text-primary);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }

  .text {
    flex: 1;
    display: grid;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .title {
    font-size: 1.0625rem;
    font-weight: 600;
    line-height: 1.35;
  }

  .summary {
    color: var(--text-secondary);
    font-size: 0.9375rem;
    font-weight: 400;
    line-height: 1.5;
  }

  .marker {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    border: 1px solid var(--text-secondary);
    border-radius: 50%;
    color: var(--text-secondary);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .current .marker {
    border-color: #0056b3;
    background: #0056b3;
    color: #fff;
  }

  .done .marker {
    border-color: var(--success-text);
    background: none;
    color: var(--success-text);
  }

  .chevron {
    display: flex;
    flex-shrink: 0;
    color: var(--text-secondary);
  }

  .chevron.open {
    transform: rotate(180deg);
  }

  .panel {
    padding: 0 1.25rem 1.25rem;
  }

  .panel.numbered {
    padding-left: 3.875rem;
  }

  @media (hover: hover) and (pointer: fine) {
    button:hover .title {
      color: var(--primary-color);
    }
  }

  @media (max-width: 640px) {
    button {
      padding: 0.75rem 1rem;
    }

    .panel,
    .panel.numbered {
      padding: 0 1rem 1rem;
    }
  }
</style>
