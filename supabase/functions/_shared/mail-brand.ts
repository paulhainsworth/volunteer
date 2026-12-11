// How volunteer mail names its event. Berkeley Omnium keeps its existing wording, sender name and
// links; another event's mail uses that event's name and, once connected, its own domain.
// Every message still comes from notifications@berkeleyomnium.com, the verified sending address.
import { BERKELEY_OMNIUM_EVENT_ID } from './events.ts'
import { readEventName } from './event-name.ts'

export const SENDER_ADDRESS = 'notifications@berkeleyomnium.com'
export const OMNIUM_SITE = 'https://volunteer.berkeleyomnium.com'

export type MailBrand = {
  isOmnium: boolean
  /** The event as mail headings name it, such as "2027 Berkeley Omnium" or "Club Crit 2027". */
  eventName: string
  /** The event as subject lines name it, such as "Berkeley Omnium". */
  subjectName: string
  /** The display name in the From header. */
  senderName: string
  /** The site links in the mail open, without a trailing slash. */
  siteOrigin: string
  /** The line at the foot of sign-in mail. */
  footer: string
  /** Where replies go: the address the event's owners chose, else its first owner. Berkeley Omnium has none. */
  replyTo: string | null
}

export function omniumBrand(eventName = 'Berkeley Omnium'): MailBrand {
  return {
    isOmnium: true,
    eventName,
    subjectName: 'Berkeley Omnium',
    senderName: 'Volunteer Manager',
    siteOrigin: OMNIUM_SITE,
    footer: `Sent by ${eventName} Volunteer Hub, Berkeley CA`,
    replyTo: null,
  }
}

/** Another event's brand. Links use its domain only once that domain is connected. */
export function eventBrand(name: string, connectedDomain: string | null, replyTo: string | null = null): MailBrand {
  const eventName = name.trim() || 'Volunteer Hub'
  return {
    isOmnium: false,
    eventName,
    subjectName: eventName,
    senderName: `${eventName} Volunteers`,
    siteOrigin: connectedDomain ? `https://${connectedDomain}` : OMNIUM_SITE,
    footer: `Sent by ${eventName} Volunteer Hub`,
    replyTo,
  }
}

/**
 * The From header. Berkeley Omnium keeps its exact existing header. For other events, characters
 * that could end the display name or start another header are removed.
 */
export function fromHeader(brand: MailBrand): string {
  if (brand.isOmnium) return `Volunteer Manager <${SENDER_ADDRESS}>`
  const display = brand.senderName.replace(/[\r\n"<>\\]/g, '').trim().slice(0, 78) || 'Volunteer Hub'
  return `"${display}" <${SENDER_ADDRESS}>`
}

/** The sender fields of a Resend message: From, and Reply-To when the event has one. */
export function senderFields(brand: MailBrand): { from: string; reply_to?: string } {
  const from = fromHeader(brand)
  return brand.replyTo ? { from, reply_to: brand.replyTo } : { from }
}

type Row = Record<string, unknown> | null
type Reader = {
  from(table: string): {
    select(columns: string): { eq(column: string, value: string): { maybeSingle(): PromiseLike<{ data: Row; error: unknown }> } }
  }
  rpc?(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>
}

/** The event's reply address, or null when it has none or it can't be read. */
async function readReplyTo(client: Reader, eventId: string): Promise<string | null> {
  try {
    const result = await client.rpc?.('event_reply_to', { p_event_id: eventId })
    return !result || result.error || typeof result.data !== 'string' || !result.data ? null : result.data
  } catch {
    return null
  }
}

/** A neutral brand for another event whose details can't be read, so it never says Berkeley Omnium. */
const unknownEventBrand = () => eventBrand('Volunteer Hub', null)

export async function brandForEvent(client: Reader, eventId: string | null | undefined): Promise<MailBrand> {
  if (!eventId || eventId === BERKELEY_OMNIUM_EVENT_ID) return omniumBrand(await readEventName(client as never))
  try {
    const { data, error } = await client.from('events').select('name, domain, domain_status').eq('id', eventId).maybeSingle()
    if (error || !data || typeof data.name !== 'string') return unknownEventBrand()
    const domain = data.domain_status === 'connected' && typeof data.domain === 'string' ? data.domain : null
    return eventBrand(data.name, domain, await readReplyTo(client, eventId))
  } catch {
    return unknownEventBrand()
  }
}

/** The brand of the event a row belongs to, read from `table.event_id`. Unreadable rows keep Berkeley Omnium's wording. */
async function brandForRow(client: Reader, table: 'volunteer_roles' | 'waivers', id: string | null | undefined): Promise<MailBrand> {
  if (!id) return brandForEvent(client, null)
  try {
    const { data, error } = await client.from(table).select('event_id').eq('id', id).maybeSingle()
    if (error || !data) return brandForEvent(client, null)
    return brandForEvent(client, typeof data.event_id === 'string' ? data.event_id : null)
  } catch {
    return brandForEvent(client, null)
  }
}

export const brandForRole = (client: Reader, roleId: string | null | undefined) => brandForRow(client, 'volunteer_roles', roleId)
export const brandForWaiver = (client: Reader, waiverId: string | null | undefined) => brandForRow(client, 'waivers', waiverId)

/** The brand of the site a sign-in link returns to: Berkeley Omnium's, or a connected event's. */
export async function brandForRedirect(client: Reader, redirect: string): Promise<MailBrand> {
  let host: string
  try {
    host = new URL(redirect).hostname
  } catch {
    return brandForEvent(client, null)
  }
  if (`https://${host}` === OMNIUM_SITE || !host.includes('.') || host.endsWith('.vercel.app')) return brandForEvent(client, null)
  try {
    const { data, error } = await client.from('events').select('id').eq('domain', host).maybeSingle()
    if (error || !data || typeof data.id !== 'string') return brandForEvent(client, null)
    return brandForEvent(client, data.id)
  } catch {
    return brandForEvent(client, null)
  }
}
