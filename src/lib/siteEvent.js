import { get, writable } from 'svelte/store';
import { supabase } from './supabaseClient';
import { BERKELEY_OMNIUM_EVENT_ID } from './events';

// Which event this copy of the site is for, decided by the address it was opened at.
// Berkeley Omnium's own addresses are known without a lookup, so its site never waits or
// makes an extra request; any other address is an event's own domain (step 5).

const OMNIUM_HOSTS = new Set(['volunteer.berkeleyomnium.com', 'localhost', '127.0.0.1', '[::1]']);

/** Berkeley Omnium's production address, local development and Vercel previews. */
export function isOmniumHost(host) {
  return OMNIUM_HOSTS.has(host) || host.endsWith('.vercel.app');
}

// Tests and local development can pretend to be an event's domain. Production builds drop this.
const HOST_OVERRIDE_KEY = 'volunteer:site-host';

function siteHost() {
  if (import.meta.env.DEV) {
    try {
      const override = localStorage.getItem(HOST_OVERRIDE_KEY);
      if (override) return override.toLowerCase();
    } catch {
      // Storage can be blocked; use the real address.
    }
  }
  return typeof window === 'undefined' ? 'localhost' : window.location.hostname.toLowerCase();
}

const OMNIUM_SITE = { status: 'ready', id: BERKELEY_OMNIUM_EVENT_ID, name: 'Berkeley Omnium', isOmnium: true, eventStatus: 'live' };
const host = siteHost();

/** { status: 'loading' | 'ready' | 'missing' | 'error', id, name, isOmnium, eventStatus: 'live' | 'draft' | null } */
export const siteEvent = writable(isOmniumHost(host) ? OMNIUM_SITE : { status: 'loading', id: null, name: '', isOmnium: false, eventStatus: null });

/** Looks up the event for an event domain. Visitors only see live events.
 * A ready result stays for the session so the shell does not return to Loading.
 * The shift list calls refreshSiteEventStatus when it loads. */
export async function resolveSiteEvent() {
  const current = get(siteEvent);
  if (current.isOmnium || current.status === 'ready') return current;
  siteEvent.set({ ...current, status: 'loading' });
  const { data, error } = await supabase.from('events').select('id, name, status').eq('domain', host).maybeSingle();
  const next = error
    ? { ...current, status: 'error', eventStatus: null }
    : data
      ? { status: 'ready', id: data.id, name: data.name, isOmnium: false, eventStatus: data.status }
      : { ...current, status: 'missing', eventStatus: null };
  siteEvent.set(next);
  return next;
}

let statusRead = 0;

/** Re-reads whether this event is live. An owner can change that while the page is open.
 * A failed read hides signup until a later read shows the event is live.
 * A slow read does not replace a newer one. */
export async function refreshSiteEventStatus() {
  const current = get(siteEvent);
  if (current.isOmnium || current.status !== 'ready' || !current.id) return current;
  const read = ++statusRead;
  const { data, error } = await supabase.from('events').select('status').eq('id', current.id).maybeSingle();
  if (read !== statusRead) return get(siteEvent);
  const latest = get(siteEvent);
  if (latest.isOmnium || latest.status !== 'ready' || latest.id !== current.id) return latest;
  const eventStatus = error ? null : (data?.status ?? null);
  if (eventStatus === latest.eventStatus) return latest;
  const next = { ...latest, eventStatus };
  siteEvent.set(next);
  return next;
}
