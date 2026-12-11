const STATIC_DEFAULT = 'https://volunteer.berkeleyomnium.com'

function staticOrigins(): string[] {
  return (Deno.env.get('AUTH_MAIL_ALLOWED_ORIGINS') || STATIC_DEFAULT)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
}

function parsedMailRedirect(
  value: unknown,
  allowWaiver: boolean,
  allowSignup: boolean,
  origins: readonly string[],
): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (!origins.includes(url.origin) || !['http:', 'https:'].includes(url.protocol)) return null
    if (url.username || url.password || url.hash || url.pathname !== '/') return null
    const isWaiver = allowWaiver && url.search === '?post_login=waiver'
    const isSignup = allowSignup && /^\?signup_role=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(url.search)
    if (url.search && !isWaiver && !isSignup) return null
    return url.href
  } catch {
    return null
  }
}

/** A redirect the static allow list already accepts, or null. */
export function allowedMailRedirect(
  value: unknown,
  allowWaiver: boolean,
  allowSignup = false,
  extraOrigins: readonly string[] = [],
): string | null {
  return parsedMailRedirect(value, allowWaiver, allowSignup, [...staticOrigins(), ...extraOrigins])
}

/**
 * Hostname of an https redirect that is otherwise a valid mail return address
 * but is not on the static allow list. Event domains use the default port only.
 */
export function eventRedirectHost(value: unknown, allowWaiver: boolean, allowSignup = false): string | null {
  if (allowedMailRedirect(value, allowWaiver, allowSignup)) return null
  if (typeof value !== 'string') return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.host !== url.hostname) return null
  const host = url.hostname
  if (!host || !allowedMailRedirect(value, allowWaiver, allowSignup, [`https://${host}`])) return null
  return host
}

type EventsLookup = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): EventsEq
    }
  }
}

type EventsEq = {
  eq(column: string, value: string): EventsEq
  maybeSingle(): PromiseLike<{ data: { domain?: unknown } | null; error: unknown }>
}

/**
 * `https://host` when that host is a live event with a connected domain.
 * This is the same trust as the Auth redirect entry saved when the domain was
 * marked connected: sign-in links may return there until the domain is disconnected.
 * Lookup failures are not allowed.
 */
export async function connectedEventOrigin(admin: EventsLookup, host: string): Promise<string | null> {
  try {
    const { data, error } = await admin.from('events')
      .select('domain')
      .eq('domain', host)
      .eq('status', 'live')
      .eq('domain_status', 'connected')
      .maybeSingle()
    if (error || data?.domain !== host) return null
    return `https://${host}`
  } catch {
    return null
  }
}

/**
 * Accepts a static origin without reading `events`. Looks up a live connected
 * domain only for an otherwise valid https origin, and reuses that client.
 */
export async function acceptMailRedirect<Admin extends EventsLookup>(
  value: unknown,
  allowWaiver: boolean,
  allowSignup: boolean,
  openAdmin: () => Admin,
): Promise<{ redirect: string; admin: Admin } | null> {
  const known = allowedMailRedirect(value, allowWaiver, allowSignup)
  if (known) return { redirect: known, admin: openAdmin() }
  const host = eventRedirectHost(value, allowWaiver, allowSignup)
  if (!host) return null
  try {
    const admin = openAdmin()
    const origin = await connectedEventOrigin(admin, host)
    if (!origin) return null
    const redirect = allowedMailRedirect(value, allowWaiver, allowSignup, [origin])
    return redirect ? { redirect, admin } : null
  } catch {
    return null
  }
}
