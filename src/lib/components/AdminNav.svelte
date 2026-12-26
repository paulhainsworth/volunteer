<script>
  import { tick } from 'svelte';
  import { location } from 'svelte-spa-router';
  import { auth } from '../stores/auth';
  import { theme } from '../stores/theme';
  import Icon from './Icon.svelte';

  /** Turns an app route into a link that also works from the separate kids and board documents. */
  export let navHref;
  export let onSignOut;
  export let signingOut = false;
  /** True while the narrow-screen panel covers the page. Layout makes the page behind it inert. */
  export let open = false;

  // `inside` lists the pages reached from a link, so the link stays highlighted on them.
  const groups = [
    {
      links: [
        { route: '/admin', label: 'Dashboard', icon: 'home' },
        { route: '/admin/roles', label: 'Shifts', icon: 'list', inside: ['/admin/roles/'] },
        { route: '/admin/volunteers', label: 'Users', icon: 'people', inside: ['/admin/volunteers/'] },
        { route: '/admin/communications', label: 'Communications', icon: 'mail', inside: ['/admin/communications/'] },
        { route: '/admin/events', label: 'Events', icon: 'calendar', inside: ['/events'] },
      ],
    },
    {
      heading: 'Your volunteering',
      links: [
        { route: '/leader', label: 'Shifts I lead', icon: 'leader' },
        { route: '/volunteer', label: 'Find a shift', icon: 'search', inside: ['/volunteer/friends', '/signup/'] },
        { route: '/my-signups', label: 'My shifts', icon: 'check' },
      ],
    },
  ];

  let openButton;
  let closeButton;

  $: themeLabel = $theme === 'dark' ? 'Light mode' : 'Dark mode';

  /** "page" for the link's own page and "true" for a page inside it. */
  function currentState(path, { route, inside = [] }) {
    if (path === route) return 'page';
    return inside.some((prefix) => path.startsWith(prefix)) ? 'true' : undefined;
  }

  async function openMenu() {
    open = true;
    await tick();
    closeButton?.focus();
  }

  async function closeMenu() {
    if (!open) return;
    open = false;
    await tick();
    openButton?.focus();
  }

  function handleKeydown(event) {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    closeMenu();
  }

  /** The panel becomes the sidebar on a wide window, where nothing may stay inert behind it. */
  function closeWhenWide(node) {
    const narrow = window.matchMedia('(max-width: 1140px)');
    const close = () => { if (!narrow.matches) open = false; };
    narrow.addEventListener('change', close);
    return { destroy: () => narrow.removeEventListener('change', close) };
  }
</script>

<svelte:window on:keydown={handleKeydown} on:hashchange={() => (open = false)} />

<div class="admin-bar" inert={open}>
  <a href={navHref('/')} class="brand">
    <img src="/bbc-logo.png" alt="Berkeley Bicycle Club" width="105" height="31" />
    <span>Omnium Volunteer Hub</span>
  </a>
  <button type="button" class="icon-button" bind:this={openButton} on:click={openMenu}
    aria-label="Open menu" aria-expanded={open} aria-controls="main-navigation">
    <Icon name="menu" />
  </button>
</div>

{#if open}<div class="scrim" role="presentation" on:click={closeMenu}></div>{/if}

<nav id="main-navigation" class="sidebar" class:open aria-label="Main" use:closeWhenWide>
  <div class="sidebar-top">
    <a href={navHref('/')} class="brand" on:click={closeMenu}>
      <img src="/bbc-logo.png" alt="Berkeley Bicycle Club" width="105" height="31" />
      <span>Omnium Volunteer Hub</span>
    </a>
    <button type="button" class="icon-button close" bind:this={closeButton} on:click={closeMenu} aria-label="Close menu">
      <Icon name="close" />
    </button>
  </div>

  {#each groups as { heading, links }}
    {#if heading}<h2 id="admin-nav-group">{heading}</h2>{/if}
    <ul aria-labelledby={heading ? 'admin-nav-group' : undefined}>
      {#each links as link (link.route)}
        <li>
          <a href={navHref(link.route)} class="item" aria-current={currentState($location, link)} on:click={closeMenu}>
            <Icon name={link.icon} />{link.label}
          </a>
        </li>
      {/each}
    </ul>
  {/each}

  <div class="sidebar-end">
    <a href={navHref('/help')} class="item" aria-current={currentState($location, { route: '/help' })} on:click={closeMenu}>
      <Icon name="help" />Help
    </a>
    <button type="button" class="item" on:click={() => theme.toggle()} aria-label={`Switch to ${themeLabel.toLowerCase()}`}>
      <Icon name={$theme === 'dark' ? 'sun' : 'moon'} />{themeLabel}
    </button>
    <div class="account">
      <a href={navHref('/profile')} class="item email" title="Edit Profile"
        aria-current={currentState($location, { route: '/profile' })} on:click={closeMenu}>
        <span>{$auth.profile?.email}</span>
      </a>
      <button type="button" class="item sign-out" on:click={onSignOut} disabled={signingOut}>
        {signingOut ? 'Signing out…' : 'Sign Out'}
      </button>
    </div>
  </div>
</nav>

<style>
  .sidebar {
    position: sticky;
    top: 0;
    flex: none;
    display: flex;
    flex-direction: column;
    width: 14.5rem;
    height: 100vh;
    height: 100dvh;
    padding: 1.25rem 0.75rem 0.75rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--bg-secondary);
    border-right: 1px solid var(--border-color);
  }

  .admin-bar,
  .icon-button.close,
  .scrim {
    display: none;
  }

  .brand {
    display: block;
    border-radius: var(--radius-md);
    color: var(--text-primary);
    font-size: 1rem;
    font-weight: 650;
    line-height: 1.3;
    text-decoration: none;
  }

  .brand img {
    display: block;
    width: 105px;
    height: auto;
  }

  :global([data-theme='dark']) .brand img {
    filter: brightness(0) invert(1);
  }

  .sidebar-top {
    padding: 0 0.75rem 1rem;
  }

  .sidebar-top .brand img {
    margin-bottom: 0.5rem;
  }

  h2 {
    margin: 1.125rem 0 0.25rem;
    padding: 0 0.75rem;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    font-weight: 600;
    line-height: 1.4;
  }

  ul,
  .sidebar-end {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .sidebar-end {
    margin-top: auto;
    padding-top: 1.5rem;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-height: 44px;
    padding: 0 0.75rem;
    border: none;
    border-radius: var(--radius-md);
    background: none;
    color: var(--text-primary);
    font: inherit;
    font-size: 0.9375rem;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }

  .item :global(.icon) {
    width: 18px;
    height: 18px;
    color: var(--text-secondary);
  }

  .item[aria-current] {
    background: var(--bg-tertiary);
    font-weight: 600;
  }

  .item[aria-current] :global(.icon) {
    color: var(--text-primary);
  }

  .item[disabled] {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .account {
    display: flex;
    gap: 0.25rem;
    margin-top: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--border-color);
  }

  .account .item {
    font-size: 0.875rem;
  }

  .email {
    flex: 1;
    min-width: 0;
  }

  .email span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .account .sign-out {
    flex: none;
    width: auto;
    padding: 0 0.625rem;
    white-space: nowrap;
  }

  .icon-button {
    display: grid;
    flex: none;
    place-items: center;
    width: 44px;
    height: 44px;
    border: none;
    border-radius: var(--radius-md);
    background: none;
    color: var(--text-primary);
    font-size: 1.375rem;
    cursor: pointer;
  }

  .brand:focus-visible,
  .item:focus-visible,
  .icon-button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  @media (hover: hover) and (pointer: fine) {
    .icon-button:hover {
      background: var(--bg-tertiary);
    }

    /* Half the current page's step, so only one link looks selected. */
    .item:not([aria-current]):hover {
      background: color-mix(in srgb, var(--bg-tertiary) 50%, transparent);
    }
  }

  @media (max-width: 1140px) {
    :global(html:has(.sidebar.open)) {
      overflow: hidden;
    }

    .admin-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.625rem 1rem;
      background: var(--bg-secondary);
      border-bottom: 1px solid var(--border-color);
    }

    .admin-bar .brand {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem 0.875rem;
      min-width: 0;
      font-size: 1.125rem;
    }

    .scrim {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 30;
      background: rgba(0, 0, 0, 0.5);
    }

    .sidebar {
      display: none;
      position: fixed;
      inset: 0 0 0 auto;
      z-index: 31;
      width: min(20rem, calc(100% - 3rem));
      border-right: none;
      border-left: 1px solid var(--border-color);
      box-shadow: var(--shadow-lg);
    }

    .sidebar.open {
      display: flex;
      animation: slide-in 200ms var(--ease-out);
    }

    .sidebar-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      padding-right: 0;
    }

    .icon-button.close {
      display: grid;
      margin-top: -0.5rem;
    }
  }

  @media (max-width: 400px) {
    .admin-bar .brand {
      gap: 0.25rem 0.625rem;
      font-size: 1rem;
    }

    .admin-bar .brand img {
      width: 84px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .sidebar.open {
      animation: none;
    }
  }

  @keyframes slide-in {
    from { transform: translateX(100%); }
  }
</style>
