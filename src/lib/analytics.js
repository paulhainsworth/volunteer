const measurementId = 'G-ZYDWGPB1SB';
const origin = 'https://volunteer.berkeleyomnium.com';
const disableKey = `ga-disable-${measurementId}`;
export const preferenceKey = 'volunteer-analytics';

export function analyticsEnabled() {
  return import.meta.env.VITE_VOLUNTEER_ANALYTICS === 'true'
    && window.location.origin === origin
    && ['/', '/for-clubs', '/for-clubs/'].includes(window.location.pathname);
}

export function publicAnalyticsPage() {
  const { search, hash } = window.location;
  if (search) return null;
  if (window.location.pathname !== '/') {
    return !hash || hash === '#/for-clubs' || hash === '#/for-clubs?setup=1'
      ? { page_location: origin + '/for-clubs', page_title: 'For organizers', page_referrer: '' }
      : null;
  }
  if (!hash || hash === '#/') {
    return { page_location: `${origin}/`, page_title: 'Volunteer Hub', page_referrer: '' };
  }
  if (hash === '#/volunteer') {
    return { page_location: `${origin}/#/volunteer`, page_title: 'Volunteer Shifts', page_referrer: '' };
  }
  return null;
}

export function readAnalyticsPreference() {
  try {
    return localStorage.getItem(preferenceKey);
  } catch {
    return null;
  }
}

export function saveAnalyticsPreference(value) {
  try {
    localStorage.setItem(preferenceKey, value);
    return value;
  } catch {
    // Without a saved choice, leave measurement disabled.
    return 'denied';
  }
}

// The Google tag can write its cookies on a parent domain, so expire them on
// this host and on every parent domain up to the registrable one.
function cookieDomains() {
  const parts = window.location.hostname.split('.');
  const domains = [];
  for (let i = 0; i < parts.length - 1; i += 1) domains.push(parts.slice(i).join('.'));
  return domains;
}

export function clearAnalyticsCookies() {
  for (const name of ['_ga', `_ga_${measurementId.slice(2)}`]) {
    document.cookie = `${name}=; Max-Age=0; Path=/`;
    for (const domain of cookieDomains()) document.cookie = `${name}=; Max-Age=0; Path=/; Domain=${domain}`;
  }
}

export function createAnalytics() {
  let tagStarted = false;
  let lastPage = null;

  function tag() {
    window.dataLayer.push(arguments);
  }

  return function update(page) {
    window[disableKey] = !page;
    if (page?.page_location === lastPage) return;
    lastPage = page?.page_location;
    if (!page) return;

    if (!tagStarted) {
      window.dataLayer ??= [];
      tag('consent', 'default', {
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      });
      tag('consent', 'update', { analytics_storage: 'granted' });
      tag('js', new Date());
      tag('config', measurementId, {
        ...page,
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        ignore_referrer: true,
        cookie_domain: 'none',
      });

      const script = document.createElement('script');
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
      document.head.append(script);
      tagStarted = true;
    }

    tag('event', 'page_view', { ...page, send_to: measurementId });
  };
}

// Only fixed action names on the same consented guest pages as page views.
const actions = new Set(['find_shifts', 'signup_started', 'signup_link_requested',
  'preview_opened', 'inquiry_started', 'inquiry_sent']);

export function trackPublicAction(action) {
  if (!actions.has(action) || !analyticsEnabled() || window[disableKey] !== false
    || navigator.globalPrivacyControl || readAnalyticsPreference() !== 'granted') return;
  const page = publicAnalyticsPage();
  if (!page) return;
  function tag() { window.dataLayer.push(arguments); }
  tag('event', action, { ...page, send_to: measurementId });
}
