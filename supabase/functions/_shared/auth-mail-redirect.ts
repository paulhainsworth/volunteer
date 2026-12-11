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

/** `https://host` when that host is a live event with a connected domain. Lookup failures are not allowed. */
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
 * True only when Vercel still has this hostname verified and pointed at this project.
 * A stored connected flag is not enough: the owner can repoint DNS later.
 * Missing credentials or a failed check are not allowed.
 */
export async function eventDomainStillHosted(host: string): Promise<boolean> {
  const token = Deno.env.get('VERCEL_TOKEN')
  const project = Deno.env.get('VERCEL_PROJECT_ID')
  const team = Deno.env.get('VERCEL_TEAM_ID')
  if (!token || !project) return false
  try {
    const domainUrl = new URL(`https://api.vercel.com/v9/projects/${encodeURIComponent(project)}/domains/${encodeURIComponent(host)}`)
    const configUrl = new URL(`https://api.vercel.com/v6/domains/${encodeURIComponent(host)}/config`)
    configUrl.searchParams.set('projectIdOrName', project)
    if (team) {
      domainUrl.searchParams.set('teamId', team)
      configUrl.searchParams.set('teamId', team)
    }
    const headers = { Authorization: `Bearer ${token}` }
    const [domainRes, configRes] = await Promise.all([
      fetch(domainUrl, { headers }),
      fetch(configUrl, { headers }),
    ])
    if (!domainRes.ok || !configRes.ok) return false
    const domain = await domainRes.json()
    const config = await configRes.json()
    return domain?.verified === true && config?.misconfigured === false
  } catch {
    return false
  }
}

/**
 * Accepts a static origin without reading `events`. For an event hostname,
 * `beforeHostedCheck` runs first (sign-in and the mail rate limit) so a
 * rejected request cannot spend the Vercel quota. Then the live connected
 * row must still be verified and pointed at this project. The client is reused.
 */
export async function acceptMailRedirect<Admin extends EventsLookup>(
  value: unknown,
  allowWaiver: boolean,
  allowSignup: boolean,
  openAdmin: () => Admin,
  beforeHostedCheck?: (admin: Admin) => Promise<Response | null>,
): Promise<{ redirect: string; admin: Admin } | { stop: Response } | null> {
  const known = allowedMailRedirect(value, allowWaiver, allowSignup)
  if (known) {
    const admin = openAdmin()
    const stop = beforeHostedCheck ? await beforeHostedCheck(admin) : null
    return stop ? { stop } : { redirect: known, admin }
  }
  const host = eventRedirectHost(value, allowWaiver, allowSignup)
  if (!host) return null
  let admin: Admin
  try {
    admin = openAdmin()
  } catch {
    return null
  }
  const stop = beforeHostedCheck ? await beforeHostedCheck(admin) : null
  if (stop) return { stop }
  try {
    const origin = await connectedEventOrigin(admin, host)
    if (!origin || !await eventDomainStillHosted(host)) return null
    const redirect = allowedMailRedirect(value, allowWaiver, allowSignup, [origin])
    return redirect ? { redirect, admin } : null
  } catch {
    return null
  }
}
