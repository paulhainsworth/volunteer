// Why someone was sent to sign in, from ?intent= on the login page. Only the names listed here do
// anything. Each has a fixed route, so an address can never choose where sign-in leads.
const INTENTS = {
  'share-shift-name': {
    purpose: 'Sign in to manage your shifts and choose whether to show your name.',
    route: '/my-signups',
  },
};

const PENDING_KEY = 'pendingSignInIntent';
// An abandoned sign-in should not redirect a later, unrelated one.
const PENDING_TTL_MS = 60 * 60 * 1000;

/** The intent's name when it is on the list, otherwise null. */
export function knownIntent(name) {
  return Object.hasOwn(INTENTS, name ?? '') ? name : null;
}

export function intentPurpose(name) {
  return knownIntent(name) ? INTENTS[name].purpose : '';
}

/** Keep the intent until the emailed link opens, which may be in another tab. Null clears an earlier one. */
export function rememberSignInIntent(name) {
  try {
    if (knownIntent(name)) localStorage.setItem(PENDING_KEY, JSON.stringify({ name, savedAt: Date.now() }));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Without storage, sign-in opens the person's usual page.
  }
}

/** The route for a recent intent, used once, or null. */
export function takeSignInIntentRoute() {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    localStorage.removeItem(PENDING_KEY);
    const saved = JSON.parse(raw ?? 'null');
    const fresh = Date.now() - Number(saved?.savedAt) < PENDING_TTL_MS;
    return fresh && knownIntent(saved?.name) ? INTENTS[saved.name].route : null;
  } catch {
    return null;
  }
}
