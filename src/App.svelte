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
  import { pageTitle } from './lib/pageTitles';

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

  const routes = {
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
    '/admin/domains': load(() => import('./routes/admin/Domains.svelte')),
    '/admin/events': load(() => import('./routes/admin/Events.svelte')),
    '/events': load(() => import('./routes/events/MyEvents.svelte')),
    '/events/:id': load(() => import('./routes/events/ManageEvent.svelte')),
    '/admin/communications': load(() => import('./routes/admin/Communications.svelte')),
    '/admin/communications/website-messages': load(() => import('./routes/admin/WebsiteMessages.svelte')),
    '/board': load(() => import('./routes/Board.svelte')),
    '/privacy': load(() => import('./routes/Privacy.svelte')),
    '/kids': load(() => import('./routes/KidsClinic.svelte')),
    '/contacts': load(() => import('./routes/Contacts.svelte'))
  };

  onMount(() => {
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
            const staffHome = { admin: '/admin', volunteer_leader: '/leader' }[profile?.role] ?? null;
            const fromMagicLink = hash.includes('type=magiclink') || hadPkceCode;
            const postLogin =
              typeof window !== 'undefined'
                ? new URLSearchParams(window.location.search).get('post_login')
                : null;
            // A hand-off link opened before sign-in takes priority over the default landing page.
            const pendingHandoff = takePendingHandoff();
            const handoffRoute = pendingHandoff ? `/handoff/${pendingHandoff}` : null;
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
  <Router {routes} on:routeLoaded={(event) => (document.title = pageTitle(event.detail.route, event.detail.params))} />
</Layout>

<AppDialogs />
