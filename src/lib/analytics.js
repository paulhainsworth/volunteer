const measurementId = 'G-ZYDWGPB1SB';
const origin = 'https://volunteer.berkeleyomnium.com';
const disableKey = `ga-disable-${measurementId}`;
export const preferenceKey = 'volunteer-analytics';

export function analyticsEnabled() {
  return import.meta.env.VITE_VOLUNTEER_ANALYTICS === 'true'
    && window.location.origin === origin
    && window.location.pathname === '/';
}

export function publicAnalyticsPage() {
  const { search, hash } = window.location;
  if (search) return null;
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

export function clearAnalyticsCookies() {
  for (const name of ['_ga', `_ga_${measurementId.slice(2)}`]) {
    const expired = `${name}=; Max-Age=0; Path=/; Secure; SameSite=Lax`;
    document.cookie = expired;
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
