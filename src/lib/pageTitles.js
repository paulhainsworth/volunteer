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
  '/leader': 'Shifts I lead',
  '/leading': 'Shifts I lead',
  '/race-day': 'Race day',
  '/admin': 'Dashboard',
  '/events': 'My events',
  '/events/:id': 'Manage event',
  '/contacts': 'Event directory',
  '/help': 'Help',
  '/privacy': 'Privacy notice',
};

// The kids, board and organizer pages keep the titles their own HTML files use.
const standalone = {
  '/kids': 'Free Kids Skills Clinic and Race',
  '/board': 'Board of Directors',
  '/for-clubs': 'Volunteer Sign-Up for Cycling Club Events | Berkeley Omnium',
  '/bike-race-volunteers': 'How Many Volunteers Does a Bike Race Need? Our 2027 Plan',
  '/bike-race-volunteer-timeline': 'Bike Race Volunteer Timeline: What to Staff and When',
  '/volunteer-shift-description': 'How to Write a Volunteer Shift Description, With Examples',
  '/volunteer-reminder-emails': 'Volunteer Reminder Emails: What to Send and When',
};

/** The document title for a matched route pattern and its params, on this site or an event's own site. */
export function pageTitle(route, params = {}, site = SITE) {
  if (standalone[route]) return standalone[route];
  if (route === '/roles/:id' && jobs[params?.id]) return `${jobs[params.id]} · Volunteer jobs · ${site}`;
  const page = titles[route] || (String(route).startsWith('/admin') ? 'Admin' : null);
  return page ? `${page} · ${site}` : site;
}
