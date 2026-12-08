export function allowedMailRedirect(value: unknown, allowWaiver: boolean, allowSignup = false): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const allowed = (Deno.env.get('AUTH_MAIL_ALLOWED_ORIGINS') || 'https://volunteer.berkeleyomnium.com')
      .split(',')
      .map((origin) => origin.trim())
    if (!allowed.includes(url.origin) || !['http:', 'https:'].includes(url.protocol)) return null
    if (url.username || url.password || url.hash || url.pathname !== '/') return null
    const isWaiver = allowWaiver && url.search === '?post_login=waiver'
    const isSignup = allowSignup && /^\?signup_role=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(url.search)
    if (url.search && !isWaiver && !isSignup) return null
    return url.href
  } catch {
    return null
  }
}
