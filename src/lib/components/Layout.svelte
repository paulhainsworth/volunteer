<script>
  import AnalyticsPreferences from './AnalyticsPreferences.svelte';
  import { auth } from '../stores/auth';
  import { supabase } from '../supabaseClient';
  import { siteEvent } from '../siteEvent';
  import { BERKELEY_OMNIUM_EVENT_ID } from '../events';
  import { clubAccess } from '../stores/clubAccess';
  import { theme } from '../stores/theme';
  import { location, push } from 'svelte-spa-router';
  import { onMount, tick } from 'svelte';

  const currentYear = new Date().getFullYear();

  // Event owners get a My Events link. Administrators reach every event from Events instead.
  // Leaders of another club's shifts or teams get a Leading link.
  let ownershipCheckedFor = null;
  // On a club's own site, wait for its event so the Leading check covers only that event.
  $: siteKey = $siteEvent.isOmnium ? 'omnium' : $siteEvent.id;
  $: checkOwnership($auth.user && !$auth.isAdmin && siteKey ? `${$auth.user.id}|${siteKey}` : null);

  async function checkOwnership(key) {
    if (key === ownershipCheckedFor) return;
    ownershipCheckedFor = key;
    const userId = key?.split('|')[0];
    clubAccess.set({ ownsEvents: false, leadsClubShifts: false });
    if (!userId) return;
    const leads = (table) => {
      let query = supabase.from(table).select('id').eq('leader_id', userId).neq('event_id', BERKELEY_OMNIUM_EVENT_ID);
      if (!$siteEvent.isOmnium) query = query.eq('event_id', $siteEvent.id);
      return query.limit(1);
    };
    const [owned, shifts, teams] = await Promise.all([
      supabase.from('event_owners').select('event_id').eq('profile_id', userId).limit(1),
      leads('volunteer_roles'),
      leads('volunteer_leader_domains'),
    ]);
    if (ownershipCheckedFor !== key) return;
    clubAccess.set({
      ownsEvents: (owned.data?.length ?? 0) > 0,
      leadsClubShifts: (shifts.data?.length ?? 0) + (teams.data?.length ?? 0) > 0,
    });
    await tick();
    fitNav();
  }

  // The kids page is Berkeley Omnium's; on an event's site /kids is just its shift list.
  $: isKidsLanding = $siteEvent.isOmnium && $location === '/kids';
  $: themeLabel = $theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';

  let showMobileMenu = false;
  let mobileMenuButton;
  let navContainer;
  let navMenu;
  let navTitle;
  /** Hide the title text (the logo stays) when the links leave no room for it on a wide screen. */
  let hideTitle = false;
  let titleWidth = 0;

  function fitNav() {
    if (!navContainer || !navMenu || !navTitle) return;
    if (!hideTitle) titleWidth = navTitle.scrollWidth;
    // In the phone layout the links sit in a dropdown, so the title always has room.
    if (getComputedStyle(navMenu).position === 'absolute') {
      hideTitle = false;
      return;
    }
    const style = getComputedStyle(navContainer);
    const content = navContainer.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const brandGap = 14; // gap between logo and title
    const rowGap = parseFloat(style.columnGap) || 16;
    const logo = navContainer.querySelector('.nav-logo')?.getBoundingClientRect().width || 105;
    hideTitle = logo + brandGap + titleWidth + rowGap + navMenu.scrollWidth > content;
  }

  onMount(() => {
    const observer = new ResizeObserver(() => fitNav());
    observer.observe(navContainer);
    fitNav();
    return () => observer.disconnect();
  });

  // Admins, leaders and volunteers see different links, so refit when the account changes.
  $: $auth.user, $auth.isAdmin, $auth.profile?.role, tick().then(fitNav);
  let signingOut = false;

  async function handleSignOut(event) {
    event?.preventDefault();
    if (signingOut) return;

    signingOut = true;
    try {
      await auth.signOut();
    } catch (error) {
      console.error('Sign out error:', error);
    } finally {
      showMobileMenu = false;
      signingOut = false;
      if (onAppShell()) push('/auth/login');
      else window.location.assign('/#/auth/login');
    }
  }

  function toggleMobileMenu() {
    showMobileMenu = !showMobileMenu;
  }

  function handleNavClick() {
    showMobileMenu = false;
  }

  // Kids and board are separate documents. A hash-only link would leave their title and canonical in place after the view changes.
  function onAppShell() {
    let path = window.location.pathname;
    if (path.endsWith('/index.html')) path = path.slice(0, -'/index.html'.length) || '/';
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    return path === '/' || path === '/contacts' || path === '';
  }

  function navHref(route) {
    return onAppShell() ? `#${route}` : `/#${route}`;
  }

  // The hash is the route. Following #main-content would leave the current page.
  function skipToContent(event) {
    event.preventDefault();
    document.getElementById('main-content')?.focus();
  }

  function handleMenuKeydown(event) {
    if (event.key !== 'Escape' || !showMobileMenu || !mobileMenuButton?.offsetWidth) return;

    event.preventDefault();
    showMobileMenu = false;
    mobileMenuButton.focus();
  }
</script>

<svelte:window on:keydown={handleMenuKeydown} on:hashchange={handleNavClick} />

<div class="app-layout" class:kids-landing={isKidsLanding}>
  <a class="skip-link" href="#main-content" on:click={skipToContent}>Skip to main content</a>
  {#if !isKidsLanding}
  <nav class="navbar" aria-label="Main">
    <div class="nav-container" bind:this={navContainer}>
      <a href={navHref('/')} class="nav-brand-link">
        {#if $siteEvent.isOmnium}
          <img src="/bbc-logo.png" alt="Berkeley Bicycle Club" class="nav-logo" width="105" height="31" />
          <span class="nav-title" class:visually-hidden={hideTitle} bind:this={navTitle}>Omnium Volunteer Hub</span>
        {:else}
          <span class="nav-title" bind:this={navTitle}>{$siteEvent.name ? `${$siteEvent.name} Volunteers` : 'Volunteers'}</span>
        {/if}
      </a>

      <div class="nav-right">
        <button
          type="button"
          class="mobile-menu-btn"
          bind:this={mobileMenuButton}
          on:click={toggleMobileMenu}
          aria-label="Toggle menu"
          aria-expanded={showMobileMenu}
          aria-controls="main-navigation"
        >
          <span></span>
          <span></span>
          <span></span>
        </button>
        <div id="main-navigation" class="nav-menu" class:active={showMobileMenu} bind:this={navMenu}>
        {#if $auth.user}
          {#if !$siteEvent.isOmnium}
            <a href={navHref('/')} class="nav-link" aria-current={$location === '/' ? 'page' : undefined} on:click={handleNavClick}>Shifts</a>
            <a href={navHref('/my-signups')} class="nav-link" aria-current={$location === '/my-signups' ? 'page' : undefined} on:click={handleNavClick}>My shifts</a>
            {#if $clubAccess.ownsEvents || $auth.isAdmin}
              <a href={navHref('/events')} class="nav-link" aria-current={$location === '/events' ? 'page' : undefined} on:click={handleNavClick}>My Events</a>
            {/if}
            {#if $clubAccess.leadsClubShifts}
              <a href={navHref('/leading')} class="nav-link" aria-current={$location === '/leading' ? 'page' : undefined} on:click={handleNavClick}>Leading</a>
            {/if}
          {:else if $auth.isAdmin}
            <a href={navHref('/admin')} class="nav-link" aria-current={$location === '/admin' ? 'page' : undefined} on:click={handleNavClick}>Dashboard</a>
            <a href={navHref('/admin/roles')} class="nav-link" aria-current={$location === '/admin/roles' ? 'page' : undefined} on:click={handleNavClick}>Roles</a>
            <a href={navHref('/leader')} class="nav-link" aria-current={$location === '/leader' ? 'page' : undefined} on:click={handleNavClick}>My Roles</a>
            <a href={navHref('/admin/domains')} class="nav-link" aria-current={$location === '/admin/domains' ? 'page' : undefined} on:click={handleNavClick}>Teams</a>
            <a href={navHref('/admin/volunteers')} class="nav-link" aria-current={$location === '/admin/volunteers' ? 'page' : undefined} on:click={handleNavClick}>Users</a>
            <a href={navHref('/admin/events')} class="nav-link" aria-current={$location === '/admin/events' ? 'page' : undefined} on:click={handleNavClick}>Events</a>
            <a href={navHref('/admin/communications')} class="nav-link" aria-current={$location === '/admin/communications' ? 'page' : undefined} on:click={handleNavClick}>Communications</a>
            <a href={navHref('/volunteer')} class="nav-link" aria-current={$location === '/volunteer' ? 'page' : undefined} on:click={handleNavClick}>Browse Roles</a>
          {:else if $auth.profile?.role === 'volunteer_leader'}
            {#if $clubAccess.ownsEvents}
              <a href={navHref('/events')} class="nav-link" aria-current={$location === '/events' ? 'page' : undefined} on:click={handleNavClick}>My Events</a>
            {/if}
            {#if $clubAccess.leadsClubShifts}
              <a href={navHref('/leading')} class="nav-link" aria-current={$location === '/leading' ? 'page' : undefined} on:click={handleNavClick}>Leading</a>
            {/if}
            <a href={navHref('/leader')} class="nav-link" aria-current={$location === '/leader' ? 'page' : undefined} on:click={handleNavClick}>My Roles</a>
            <a href={navHref('/volunteer')} class="nav-link" aria-current={$location === '/volunteer' ? 'page' : undefined} on:click={handleNavClick}>Browse Roles</a>
            <a href={navHref('/my-signups')} class="nav-link" aria-current={$location === '/my-signups' ? 'page' : undefined} on:click={handleNavClick}>My Signups</a>
          {:else}
            {#if $clubAccess.ownsEvents}
              <a href={navHref('/events')} class="nav-link" aria-current={$location === '/events' ? 'page' : undefined} on:click={handleNavClick}>My Events</a>
            {/if}
            {#if $clubAccess.leadsClubShifts}
              <a href={navHref('/leading')} class="nav-link" aria-current={$location === '/leading' ? 'page' : undefined} on:click={handleNavClick}>Leading</a>
            {/if}
            <a href={navHref('/volunteer')} class="nav-link" aria-current={$location === '/volunteer' ? 'page' : undefined} on:click={handleNavClick}>Browse Roles</a>
            <a href={navHref('/my-signups')} class="nav-link" aria-current={$location === '/my-signups' ? 'page' : undefined} on:click={handleNavClick}>My Signups</a>
          {/if}
          <!-- The administrator menu has no room for another link at 1141px; the footer has Help for everyone. -->
          {#if !($siteEvent.isOmnium && $auth.isAdmin)}
            <a href={navHref('/help')} class="nav-link" aria-current={$location === '/help' ? 'page' : undefined} on:click={handleNavClick}>Help</a>
          {/if}
          
          <button class="theme-toggle" on:click={() => theme.toggle()} aria-label={themeLabel} aria-pressed={$theme === 'dark'} title={themeLabel}>
            {#if $theme === 'light'}
              🌙
            {:else}
              ☀️
            {/if}
          </button>
          
          <div class="nav-user">
            <a href={navHref('/profile')} class="user-email" title="Edit Profile" on:click={handleNavClick}>
              {$auth.profile?.email}
            </a>
            <button type="button" class="btn-link" on:click={handleSignOut} disabled={signingOut}>
              {signingOut ? 'Signing out…' : 'Sign Out'}
            </button>
          </div>
        {:else}
          <a href={navHref('/auth/login')} class="nav-link" aria-current={$location === '/auth/login' ? 'page' : undefined} on:click={handleNavClick}>Sign In</a>
          
          <button class="theme-toggle" on:click={() => theme.toggle()} aria-label={themeLabel} aria-pressed={$theme === 'dark'} title={themeLabel}>
            {#if $theme === 'light'}
              🌙
            {:else}
              ☀️
            {/if}
          </button>
        {/if}
        </div>
      </div>
    </div>
  </nav>
  {/if}

  <main id="main-content" class="main-content" class:main-content--kids={isKidsLanding} tabindex="-1">
    <slot />
  </main>

  <footer class="footer" hidden={isKidsLanding}>
    {#if $siteEvent.isOmnium}
      <nav class="footer-links" aria-label="More from the club">
        <a href="/kids">Kids skills clinic and race</a>
        <a href="/board">Board of Directors</a>
        <a href="/for-clubs">For event organizers</a>
        {#if $auth.user}<a href={navHref('/help')}>Help</a>{/if}
        <a href="/privacy">Privacy</a>
      </nav>
      <p>&copy; {currentYear} Berkeley Bicycle Club. All rights reserved.</p>
    {:else}
      <nav class="footer-links" aria-label="About this site">
        {#if $auth.user}<a href={navHref('/help')}>Help</a>{/if}
        <a href="/privacy">Privacy</a>
      </nav>
      <p>{$siteEvent.name}</p>
    {/if}
    <AnalyticsPreferences />
  </footer>
</div>

<style>
  .app-layout {
    min-height: 100vh;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    position: relative;
  }

  .skip-link {
    position: absolute;
    left: 0.75rem;
    top: 0.75rem;
    z-index: 100;
    padding: 0.5rem 0.75rem;
    background: var(--primary-button-bg);
    color: #fff;
    border-radius: var(--radius-md);
    text-decoration: none;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    height: 1px;
    width: 1px;
    overflow: hidden;
    white-space: nowrap;
  }

  .skip-link:focus {
    clip: auto;
    clip-path: none;
    height: auto;
    width: auto;
    overflow: visible;
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .navbar {
    background: var(--bg-secondary);
    color: var(--text-primary);
    padding: 0.625rem 0;
    border-bottom: 1px solid var(--border-color);
  }

  .nav-container {
    /* Wider than page content so the admin links fit beside the logo and title. */
    max-width: 1440px;
    margin: 0 auto;
    padding: 0 1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    position: relative;
    gap: 1rem;
  }

  .nav-brand-link {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    min-width: 0;
    text-decoration: none;
    color: var(--text-primary);
  }

  .nav-logo {
    width: 105px;
    height: auto;
    flex-shrink: 0;
    display: block;
  }

  :global([data-theme='dark']) .nav-logo {
    filter: brightness(0) invert(1);
  }

  .nav-title {
    font-size: 1.125rem;
    font-weight: 650;
    line-height: 1.2;
    white-space: nowrap;
  }

  .nav-right {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  .mobile-menu-btn {
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    background: none;
    border: none;
    border-radius: 6px;
    cursor: pointer;
    width: 44px;
    height: 44px;
  }

  .mobile-menu-btn[aria-expanded="true"] {
    background: var(--bg-tertiary);
  }

  @media (hover: hover) and (pointer: fine) {
    .mobile-menu-btn:hover {
      background: var(--bg-tertiary);
    }
  }

  .nav-brand-link:focus-visible,
  .mobile-menu-btn:focus-visible,
  .nav-link:focus-visible,
  .nav-user a:focus-visible,
  .nav-user button:focus-visible,
  .theme-toggle:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .mobile-menu-btn span {
    width: 25px;
    height: 3px;
    background: var(--text-primary);
    border-radius: 3px;
  }

  .nav-menu {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .nav-link {
    color: var(--text-primary);
    text-decoration: none;
    padding: 0.625rem;
    border-radius: 6px;
    font-size: 0.9375rem;
    white-space: nowrap;
    transition: background 0.2s;
  }

  .nav-link[aria-current="page"] {
    background: var(--bg-tertiary);
  }

  @media (hover: hover) and (pointer: fine) {
    .nav-link:hover {
      background: var(--bg-tertiary);
    }
  }

  .nav-user {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    margin-left: 0.375rem;
    padding-left: 0.75rem;
    border-left: 1px solid var(--border-color);
  }

  .user-email {
    max-width: 10rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.9rem;
    opacity: 0.8;
    color: var(--text-primary);
    text-decoration: none;
    transition: opacity 0.2s;
  }

  @media (hover: hover) and (pointer: fine) {
    .user-email:hover {
      opacity: 1;
      text-decoration: underline;
    }
  }

  .btn-link {
    background: none;
    border: none;
    color: var(--text-primary);
    cursor: pointer;
    text-decoration: underline;
    white-space: nowrap;
    min-height: 44px;
    padding: 0 0.25rem;
    font-size: 0.9rem;
  }

  .btn-link[disabled] {
    opacity: 0.6;
    cursor: not-allowed;
    text-decoration: none;
  }

  .theme-toggle {
    background: var(--bg-tertiary);
    border: 1px solid var(--border-color);
    color: var(--text-primary);
    cursor: pointer;
    padding: 0.5rem 0.75rem;
    border-radius: 6px;
    font-size: 1.25rem;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, box-shadow 150ms ease, transform 160ms var(--ease-out);
    width: 44px;
    height: 44px;
  }

  @media (hover: hover) and (pointer: fine) {
    .theme-toggle:hover {
      background: var(--bg-primary);
      transform: scale(1.05);
    }
  }

  .theme-toggle:active {
    transform: scale(0.95);
  }

  .main-content {
    flex: 1 0 auto;
    padding: 2rem 1rem;
    max-width: 1200px;
    width: 100%;
    margin: 0 auto;
  }

  .main-content--kids {
    padding: 0;
    max-width: none;
  }

  .kids-landing {
    background: var(--bg-primary);
  }

  .footer-links {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0 1.5rem;
    margin-bottom: 0.25rem;
  }

  .footer-links a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--primary-color);
  }

  .footer {
    background: var(--bg-secondary);
    padding: 1.5rem;
    text-align: center;
    color: var(--text-secondary);
    font-size: 0.9rem;
    border-top: 1px solid var(--border-color);
  }

  @media (max-width: 1140px) {
    .nav-brand-link {
      flex-wrap: wrap;
    }

    .nav-title {
      overflow-wrap: anywhere;
      white-space: normal;
    }

    .mobile-menu-btn {
      display: flex;
    }

    .nav-menu {
      display: none;
      position: absolute;
      z-index: 10;
      top: calc(100% + 0.875rem);
      right: 1rem;
      width: min(23rem, calc(100% - 2rem));
      max-height: calc(100dvh - 5rem);
      overflow-y: auto;
      flex-direction: column;
      align-items: stretch;
      padding: 0.75rem;
      background: var(--bg-secondary);
      border: 1px solid var(--border-color);
      border-radius: 8px;
      box-shadow: var(--shadow-lg);
    }

    .nav-menu.active {
      display: flex;
    }

    .nav-link {
      padding: 0.75rem;
    }

    .theme-toggle {
      flex-shrink: 0;
    }

    .nav-user {
      justify-content: space-between;
      border-left: none;
      border-top: 1px solid var(--border-color);
      margin: 0.375rem 0 0;
      padding: 0.375rem 0.25rem 0;
    }

    .user-email {
      min-width: 0;
      max-width: none;
    }
  }

  @media (max-width: 400px) {
    .nav-brand-link {
      gap: 0.625rem;
    }

    .nav-logo {
      width: 84px;
    }

    .nav-title {
      font-size: 1rem;
    }
  }
</style>
