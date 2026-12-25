<script>
  /** A button that opens a short list of actions. Choosing one, clicking elsewhere or Esc closes it. */
  import Icon from './Icon.svelte';

  /** Accessible name. Needed when the button shows only the three-dot icon. */
  export let label = undefined;
  /** Visible button text. Without it the button is the three-dot icon. */
  export let text = '';
  /** @type {{ label: string, onSelect?: () => void, href?: string, danger?: boolean }[]} */
  export let items = [];

  let open = false;
  let wrapper;
  let toggle;

  function closeFromOutside(event) {
    if (open && !wrapper.contains(event.target)) open = false;
  }

  function handleKeydown(event) {
    if (event.key !== 'Escape' || !open) return;
    open = false;
    toggle.focus();
  }

  function choose(item) {
    // The item is about to disappear, so a dialog it opens needs the button to return focus to.
    toggle.focus();
    open = false;
    item.onSelect?.();
  }
</script>

<svelte:window on:click={closeFromOutside} />

<!-- svelte-ignore a11y-no-static-element-interactions -->
<div class="menu" bind:this={wrapper} on:keydown={handleKeydown}>
  <button
    type="button"
    class={text ? 'text-toggle' : 'icon-toggle'}
    bind:this={toggle}
    aria-label={label}
    aria-expanded={open}
    on:click={() => (open = !open)}
  >{#if text}{text}{:else}<Icon name="more" />{/if}</button>
  {#if open}
    <div class="items">
      {#each items as item (item.label)}
        {#if item.href}
          <a href={item.href} on:click={() => choose(item)}>{item.label}</a>
        {:else}
          <button type="button" class:danger={item.danger} on:click={() => choose(item)}>{item.label}</button>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .menu { position: relative; }
  .icon-toggle {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--text-secondary);
    font-size: 1.125rem;
  }
  .icon-toggle :global(.icon) { stroke-width: 3; }
  .text-toggle {
    min-height: 44px;
    padding: 0 var(--spacing-md);
    border: 1px solid var(--input-border);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 0.9375rem;
    font-weight: 600;
  }
  .items {
    position: absolute;
    top: 100%;
    right: 0;
    z-index: 10;
    width: 13.5rem;
    padding: var(--spacing-xs);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    box-shadow: var(--shadow-lg);
  }
  .items :is(a, button) {
    display: flex;
    align-items: center;
    width: 100%;
    min-height: 44px;
    padding: 0.25rem 0.75rem;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-primary);
    font-size: 0.9375rem;
    line-height: 1.3;
    text-align: left;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .items button.danger { color: var(--danger-text); }
  .menu :is(a, button):focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }

  @media (hover: hover) and (pointer: fine) {
    .menu :is(a, button):hover { background: var(--bg-tertiary); }
  }
</style>
