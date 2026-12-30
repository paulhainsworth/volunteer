<script>
  import { onMount } from 'svelte';
  import Router from 'svelte-spa-router';
  import { auth } from './lib/stores/auth';
  
  // Layout
  import Layout from './lib/components/Layout.svelte';
  import AppDialogs from './lib/components/AppDialogs.svelte';
  import JobGuideUnavailable from './lib/components/JobGuideUnavailable.svelte';
  
  // Routes
  import Home from './routes/Home.svelte';
  import Login from './routes/auth/Login.svelte';
  import { wrap } from 'svelte-spa-router/wrap';
  import { takePendingHandoff } from './lib/handoffs';
  import { takeSignInIntentRoute } from './lib/signInIntent';
  import { pageTitle } from './lib/pageTitles';
  import { get } from 'svelte/store';
  import { resolveSiteEvent, siteEvent } from './lib/siteEvent';

  const load = (loader) => wrap({ asyncComponent: loader });

  const jobGuideReloadKey = 'job-guide-reload';

  const jobGuideRoute = load(async () => {
    const requestedUrl = window.location.href;
    let guide;
    try {
      guide = await import('./routes/volunteer/RoleGuide.svelte');
    } catch (error) {
      console.error('Could not load the volunteer job guide:', error);
      if (window.location.href === requestedUrl) {
        // Reload the current document once so an older tab can pick up new assets.
        try {
          if (sessionStorage.getItem(jobGuideReloadKey) !== requestedUrl) {
            sessionStorage.setItem(jobGuideReloadKey, requestedUrl);
            window.location.reload();
            // Stay on the loading state until the reload replaces this page, so the
            // unavailable message doesn't flash first.
            return new Promise(() => {});
          }
        } catch {
          // The manual retry is still available when session storage is blocked.
        }
      }
      return JobGuideUnavailable;
    }

    try {
      if (sessionStorage.getItem(jobGuideReloadKey) === requestedUrl) {
        sessionStorage.removeItem(jobGuideReloadKey);
      }
    } catch {
      // Storage access is optional.
    }
    return guide;
  });

  const organizerPage = load(() => import('./routes/OrganizerPage.svelte'));

  const omniumRoutes = {
    '/': Home,
    '/auth/login': Login,
    '/volunteer': load(() => import('./routes/volunteer/BrowseRoles.svelte')),
    '/volunteer/friends': load(() => import('./routes/volunteer/FriendShifts.svelte')),
    '/roles': jobGuideRoute,
    '/roles/:id': jobGuideRoute,
    '/volunteer/waiver': load(() => import('./routes/volunteer/SignWaiver.svelte')),
    '/signup/:id': load(() => import('./routes/volunteer/Signup.svelte')),
    '/signup/:id/*': load(() => import('./routes/volunteer/Signup.svelte')),
    '/my-signups': load(() => import('./routes/volunteer/MySignups.svelte')),
    '/handoff/:id': load(() => import('./routes/volunteer/Handoff.svelte')),
    '/profile': load(() => import('./routes/Profile.svelte')),
    '/onboarding': load(() => import('./routes/Onboarding.svelte')),
    '/leader': load(() => import('./routes/leader/Dashboard.svelte')),
    '/invite/:domainId': load(() => import('./routes/invite/Domain.svelte')),
    '/admin': load(() => import('./routes/admin/Dashboard.svelte')),
    '/admin/roles': load(() => import('./routes/admin/RolesList.svelte')),
    '/admin/roles/:id': load(() => import('./routes/admin/RolesList.svelte')),
    '/admin/volunteers': load(() => import('./routes/admin/VolunteersList.svelte')),
    '/admin/volunteers/season': load(() => import('./routes/admin/SeasonRollover.svelte')),
    '/admin/domains': load(() => import('./routes/admin/TeamsRedirect.svelte')),
    '/admin/events': load(() => import('./routes/admin/Events.svelte')),
    '/events': load(() => import('./routes/events/MyEvents.svelte')),
    '/events/:id': load(() => import('./routes/events/ManageEvent.svelte')),
    '/leading': load(() => import('./routes/events/Leading.svelte')),
    '/race-day': load(() => import('./routes/RaceDay.svelte')),
    '/admin/communications': load(() => import('./routes/admin/Communications.svelte')),
    '/admin/communications/website-messages': load(() => import('./routes/admin/WebsiteMessages.svelte')),
    '/board': load(() => import('./routes/Board.svelte')),
    '/for-clubs': organizerPage,
    '/bike-race-volunteers': organizerPage,
    '/bike-race-volunteer-timeline': organizerPage,
    '/volunteer-shift-description': organizerPage,
    '/volunteer-reminder-emails': organizerPage,
    '/help': load(() => import('./routes/Help.svelte')),
    '/privacy': load(() => import('./routes/Privacy.svelte')),
    '/kids': load(() => import('./routes/KidsClinic.svelte')),
    '/contacts': load(() => import('./routes/Contacts.svelte'))
  };

  // An event's own domain gets its shift list and the volunteer pages, without Berkeley Omnium's
  // home page, job guides, club pages or admin screens.
  const eventShiftList = load(() => import('./routes/events/EventShiftList.svelte'));
  const eventRoutes = {
    '/': eventShiftList,
    '/volunteer': eventShiftList,
    '/auth/login': Login,
    '/volunteer/waiver': omniumRoutes['/volunteer/waiver'],
    '/signup/:id': omniumRoutes['/signup/:id'],
    '/signup/:id/*': omniumRoutes['/signup/:id/*'],
    '/my-signups': omniumRoutes['/my-signups'],
    '/handoff/:id': omniumRoutes['/handoff/:id'],
    '/help': omniumRoutes['/help'],
    '/privacy': omniumRoutes['/privacy'],
    '/profile': omniumRoutes['/profile'],
    '/onboarding': omniumRoutes['/onboarding'],
    '/leader': omniumRoutes['/leader'],
    '/events': omniumRoutes['/events'],
    '/events/:id': omniumRoutes['/events/:id'],
    '/leading': omniumRoutes['/leading'],
    '/race-day': omniumRoutes['/race-day'],
    '*': eventShiftList,
  };
  // Whether this is Berkeley Omnium's site is fixed by the address, so the route table never changes.
  const isOmniumSite = get(siteEvent).isOmnium;
  const routes = isOmniumSite ? omniumRoutes : eventRoutes;
  const siteTitle = () => (isOmniumSite ? undefined : `${get(siteEvent).name} Volunteers`);

  onMount(() => {
    if (!isOmniumSite) void resolveSiteEvent();
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const search = typeof window !== 'undefined' ? window.location.search : '';
    const signupRole = new URLSearchParams(search).get('signup_role');
    const signupRoute = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(signupRole ?? '')
      ? `/signup/${signupRole}`
      : null;
    /** Capture before auth.initialize() — PKCE code may be stripped from the URL after exchange. */
    const hadPkceCode = /[?&]code=/.test(search);
    const hasAuthParams =
      (hash && (hash.includes('access_token=') || hash.includes('type=magiclink'))) ||
      hadPkceCode;
    // Run auth init without blocking mount so the login form can submit while bootstrap runs;
    // a timed-out getSession race previously left Supabase hung and froze magic-link sends.
    void (async () => {
      await auth.initialize();
      if (hasAuthParams) {
        // Supabase parses auth tokens from the URL asynchronously. Wait for session
        // to be recovered before we clear the hash, or the tokens are lost.
        const { supabase } = await import('./lib/supabaseClient');
        for (let i = 0; i < 40; i++) {
          const { data: { session } } = await supabase.auth.getSession();
          if (session) {
            const { replace } = await import('svelte-spa-router');
            // Do not call refreshSession() here — it runs loadCurrentSession() stall recovery and can
            // clear localStorage right after magic-link tokens were written, leaving a ghost "signed in" UI.
            const { profile } = await auth.hydrateFromSession(session);
            const needsOnboarding = !profile?.emergency_contact_name;
            // Admin screens are on Berkeley Omnium's site only.
            const staffHome = (isOmniumSite ? { admin: '/admin', volunteer_leader: '/leader' } : { volunteer_leader: '/leader' })[profile?.role] ?? null;
            const fromMagicLink = hash.includes('type=magiclink') || hadPkceCode;
            const postLogin =
              typeof window !== 'undefined'
                ? new URLSearchParams(window.location.search).get('post_login')
                : null;
            // A hand-off link opened before sign-in takes priority over the default landing page.
            const pendingHandoff = takePendingHandoff();
            const handoffRoute = pendingHandoff ? `/handoff/${pendingHandoff}` : null;
            const intentRoute = takeSignInIntentRoute();
            if (signupRoute) {
              // The signup form asks for an emergency contact when the profile has none.
              await replace(signupRoute);
            } else if (needsOnboarding && (handoffRoute || postLogin === 'waiver')) {
              sessionStorage.setItem('postOnboardingRoute', handoffRoute ?? '/volunteer/waiver');
              await replace('/onboarding');
            } else if (handoffRoute) {
              await replace(handoffRoute);
            } else if (postLogin === 'waiver') {
              await replace('/volunteer/waiver');
            } else if (intentRoute && needsOnboarding) {
              // My shifts needs an emergency contact first, so come back to it afterwards.
              sessionStorage.setItem('postOnboardingRoute', intentRoute);
              await replace('/onboarding');
            } else if (intentRoute) {
              await replace(intentRoute);
            } else if (staffHome) {
              // Staff sign in to work; they add an emergency contact if they take a shift themselves.
              await replace(staffHome);
            } else if (needsOnboarding) {
              // Browse first; the emergency contact is asked for when taking a shift.
              await replace('/volunteer');
            } else if (fromMagicLink) {
              await replace('/my-signups');
            } else {
              await replace('/');
            }
            break;
          }
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    })();
  });
</script>

<Layout>
  {#if $siteEvent.status === 'ready'}
    <Router {routes} on:routeLoaded={(event) => (document.title = pageTitle(event.detail.route, event.detail.params, siteTitle()))} />
  {:else if $siteEvent.status === 'loading'}
    <p role="status">Loading…</p>
  {:else if $siteEvent.status === 'missing'}
    <h1>This event isn’t open yet</h1>
    <p>There’s no live volunteer sign-up at this address. Check the link you were given, or try again later.</p>
  {:else}
    <p role="alert">Could not load this event. Check your connection and try again.</p>
    <button type="button" on:click={resolveSiteEvent}>Retry</button>
  {/if}
</Layout>

<AppDialogs />
