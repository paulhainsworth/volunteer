import { jobs } from './jobGuides';

const SITE = 'Berkeley Omnium Volunteer Hub';

// Browser tab and bookmark titles for the hash routes, which all share one HTML page.
const titles = {
  '/volunteer': 'Volunteer shifts',
  '/volunteer/friends': 'Find a friend’s shift',
  '/roles': 'Volunteer jobs',
  '/signup/:id': 'Sign up for a shift',
  '/signup/:id/*': 'Sign up for a shift',
  '/my-signups': 'My shifts',
  '/auth/login': 'Sign in',
  '/profile': 'Profile',
  '/volunteer/waiver': 'Volunteer waiver',
  '/onboarding': 'Emergency contact',
  '/handoff/:id': 'Shift hand-off',
  '/invite/:domainId': 'Join a volunteer team',
  '/leader': 'My roles',
  '/admin': 'Dashboard',
  '/events': 'My events',
  '/events/:id': 'Manage event',
  '/contacts': 'Event directory',
  '/privacy': 'Privacy notice',
};

// The kids and board pages keep the titles their own HTML files use.
const standalone = {
  '/kids': 'Free Kids Skills Clinic and Race',
  '/board': 'Board of Directors',
};

/** The document title for a matched route pattern and its params. */
export function pageTitle(route, params = {}) {
  if (standalone[route]) return standalone[route];
  if (route === '/roles/:id' && jobs[params?.id]) return `${jobs[params.id]} · Volunteer jobs · ${SITE}`;
  const page = titles[route] || (String(route).startsWith('/admin') ? 'Admin' : null);
  return page ? `${page} · ${SITE}` : SITE;
}
