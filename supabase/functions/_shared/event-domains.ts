// Rules for an event's own domain, shared by manage-event-domain and its tests.

/** Domains this app already runs on or depends on; an event can't take them. */
const RESERVED_SUFFIXES = ['berkeleyomnium.com', 'vercel.app', 'vercel.com', 'supabase.co', 'supabase.com', 'localhost']

const HOSTNAME = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/** A lowercase hostname from what an owner typed ("https://Club.org/" → "club.org"), or null. */
export function normalizeDomain(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let text = value.trim().toLowerCase()
  text = text.replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/\.$/, '')
  if (!text || text.length > 253 || !HOSTNAME.test(text)) return null
  return text
}

export function isReservedDomain(domain: string): boolean {
  return RESERVED_SUFFIXES.some((suffix) => domain === suffix || domain.endsWith(`.${suffix}`))
}

export type DnsRecord = { type: string; name: string; value: string }

type VercelConfig = {
  recommendedIPv4?: { rank: number; value: string[] | string }[]
  recommendedCNAME?: { rank: number; value: string }[]
}

type VercelVerification = { type: string; domain: string; value: string }

/** The records the owner sets at their DNS provider: the address record, then any TXT proof. */
export function dnsRecordsFor(domain: string, apexName: string, config: VercelConfig, verification: VercelVerification[] = []): DnsRecord[] {
  const preferred = <T extends { rank: number }>(list: T[] = []) => [...list].sort((a, b) => a.rank - b.rank)[0]
  const hostOf = (name: string) => (name === apexName ? '@' : name.slice(0, -(apexName.length + 1)))
  const records: DnsRecord[] = []
  if (domain === apexName) {
    const ip = preferred(config.recommendedIPv4)?.value
    records.push({ type: 'A', name: '@', value: (Array.isArray(ip) ? ip[0] : ip) || '76.76.21.21' })
  } else {
    const target = preferred(config.recommendedCNAME)?.value || 'cname.vercel-dns.com'
    records.push({ type: 'CNAME', name: hostOf(domain), value: target.replace(/\.$/, '') })
  }
  for (const challenge of verification) {
    if (challenge.type === 'TXT') records.push({ type: 'TXT', name: hostOf(challenge.domain), value: challenge.value })
  }
  return records
}

/** The Auth redirect entry that lets sign-in links return to the event's domain. */
export function redirectEntry(domain: string): string {
  return `https://${domain}/**`
}

/** Adds or removes one entry in Supabase Auth's comma-separated redirect list, keeping the rest. */
export function editAllowList(list: string | null | undefined, entry: string, include: boolean): string {
  const entries = (list ?? '').split(',').map((item) => item.trim()).filter(Boolean).filter((item) => item !== entry)
  if (include) entries.push(entry)
  return entries.join(',')
}
