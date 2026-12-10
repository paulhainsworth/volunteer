// Connects, checks and disconnects an event's own domain for an administrator or the event's
// owner. Connecting adds the domain to the Vercel project; once its DNS points at Vercel and
// Vercel has verified it, the domain is added to Supabase Auth's redirect list so sign-in links
// can return to it. Only this function writes the events.domain* columns.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { dnsRecordsFor, editAllowList, isReservedDomain, normalizeDomain, redirectEntry } from '../_shared/event-domains.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

type EventRow = { id: string; domain: string | null; domain_status: string }

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) return reply(401, { error: 'Missing or invalid Authorization header' })

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const vercelToken = Deno.env.get('VERCEL_TOKEN')
    const vercelProject = Deno.env.get('VERCEL_PROJECT_ID')
    const vercelTeam = Deno.env.get('VERCEL_TEAM_ID')
    // Supabase reserves the SUPABASE_ prefix for its own secrets, so the account token has another name.
    const managementToken = Deno.env.get('AUTH_MANAGEMENT_TOKEN')
    const projectRef = new URL(supabaseUrl).hostname.split('.')[0]
    const admin = createClient(supabaseUrl, serviceKey)

    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { Authorization: authHeader, apikey: serviceKey } })
    const caller = userRes.ok ? await userRes.json() : null
    if (!caller?.id) return reply(401, { error: 'Invalid or expired token' })

    const body = await req.json().catch(() => ({}))
    const eventId = String(body.eventId ?? '')
    const action = String(body.action ?? '')
    if (!uuidPattern.test(eventId) || !['connect', 'check', 'disconnect'].includes(action)) {
      return reply(400, { error: 'Choose an event and connect, check or disconnect.' })
    }

    // Administrators manage every event; owners manage their own (the same rule as can_manage_event).
    const { data: profile } = await admin.from('profiles').select('role').eq('id', caller.id).maybeSingle()
    if (profile?.role !== 'admin') {
      const { data: ownership } = await admin
        .from('event_owners').select('event_id').eq('event_id', eventId).eq('profile_id', caller.id).maybeSingle()
      if (!ownership) return reply(403, { error: 'Only administrators and this event’s owners can change its domain.' })
    }

    const { data: event, error: eventError } = await admin
      .from('events').select('id, domain, domain_status').eq('id', eventId).maybeSingle()
    if (eventError) throw new Error('Failed to look up the event')
    if (!event) return reply(404, { error: 'Event not found' })

    if (!vercelToken || !vercelProject || !managementToken) {
      return reply(503, { error: 'Domain connection isn’t set up yet. Ask a Berkeley Omnium administrator.' })
    }

    const vercel = (path: string, init: RequestInit = {}) => {
      const url = new URL(`https://api.vercel.com${path}`)
      if (vercelTeam) url.searchParams.set('teamId', vercelTeam)
      return fetch(url, { ...init, headers: { Authorization: `Bearer ${vercelToken}`, 'Content-Type': 'application/json' } })
    }
    const projectDomain = (domain: string) => `/v9/projects/${encodeURIComponent(vercelProject)}/domains/${encodeURIComponent(domain)}`

    // Adds or removes the domain's entry in Supabase Auth's redirect list, leaving other entries alone.
    async function setRedirectAllowed(domain: string, include: boolean): Promise<boolean> {
      const configUrl = `https://api.supabase.com/v1/projects/${projectRef}/config/auth`
      const headers = { Authorization: `Bearer ${managementToken}`, 'Content-Type': 'application/json' }
      const current = await fetch(configUrl, { headers })
      if (!current.ok) return false
      const { uri_allow_list } = await current.json()
      const next = editAllowList(uri_allow_list, redirectEntry(domain), include)
      if (next === (uri_allow_list ?? '')) return true
      const saved = await fetch(configUrl, { method: 'PATCH', headers, body: JSON.stringify({ uri_allow_list: next }) })
      return saved.ok
    }

    async function save(values: Record<string, unknown>) {
      const { error } = await admin.from('events').update(values).eq('id', eventId)
      if (error) throw new Error('Failed to save the event domain')
    }

    async function check(current: Pick<EventRow, 'domain'>) {
      const domain = current.domain!
      const found = await vercel(projectDomain(domain))
      if (!found.ok) {
        await save({ domain_status: 'pending', domain_dns: [], domain_checked_at: new Date().toISOString() })
        return reply(502, { error: 'Vercel no longer has this domain. Disconnect it and connect it again.' })
      }
      let project = await found.json()
      if (!project.verified) {
        const verify = await vercel(`${projectDomain(domain)}/verify`, { method: 'POST' })
        if (verify.ok) project = await verify.json()
      }
      const configRes = await vercel(`/v6/domains/${encodeURIComponent(domain)}/config?projectIdOrName=${encodeURIComponent(vercelProject)}`)
      const config = configRes.ok ? await configRes.json() : { misconfigured: true }
      const records = dnsRecordsFor(domain, project.apexName || domain, config, project.verified ? [] : project.verification ?? [])
      let status = project.verified && config.misconfigured === false ? 'connected' : 'pending'
      let error: string | undefined
      // Confirmed on every check, so an entry lost in a half-finished disconnect comes back.
      if (status === 'connected' && !(await setRedirectAllowed(domain, true))) {
        status = 'pending'
        error = 'The domain points at the site, but sign-in links could not be enabled for it yet. Check again shortly.'
      }
      await save({ domain_status: status, domain_dns: records, domain_checked_at: new Date().toISOString() })
      return reply(200, { domain, status, records, ...(error ? { error } : {}) })
    }

    if (action === 'check') {
      if (!event.domain) return reply(400, { error: 'This event has no domain yet.' })
      return await check(event)
    }

    if (action === 'disconnect') {
      if (!event.domain) return reply(200, { domain: null, status: 'none', records: [] })
      if (!(await setRedirectAllowed(event.domain, false))) {
        return reply(502, { error: 'Could not remove the domain from sign-in links. Try again.' })
      }
      const removed = await vercel(projectDomain(event.domain), { method: 'DELETE' })
      if (!removed.ok && removed.status !== 404) {
        return reply(502, { error: 'Could not remove the domain from Vercel. Try again.' })
      }
      await save({ domain: null, domain_status: 'none', domain_dns: [], domain_checked_at: null })
      return reply(200, { domain: null, status: 'none', records: [] })
    }

    const domain = normalizeDomain(body.domain)
    if (!domain) return reply(400, { error: 'Enter a domain such as volunteer.yourclub.org.' })
    if (isReservedDomain(domain)) return reply(400, { error: 'That domain belongs to Berkeley Omnium or our hosting. Use your club’s own domain.' })
    if (event.domain && event.domain !== domain) {
      return reply(409, { error: `Disconnect ${event.domain} before connecting another domain.` })
    }
    if (!event.domain) {
      const { data: taken } = await admin.from('events').select('id').eq('domain', domain).maybeSingle()
      if (taken) return reply(409, { error: 'Another event already uses that domain.' })
      const added = await vercel(`/v10/projects/${encodeURIComponent(vercelProject)}/domains`, {
        method: 'POST',
        body: JSON.stringify({ name: domain }),
      })
      if (!added.ok) {
        const detail = await added.json().catch(() => ({}))
        console.error('manage-event-domain: Vercel refused the domain', { status: added.status, code: detail?.error?.code })
        const message = added.status === 409
          ? 'That domain is already used by another Vercel project. Remove it there first.'
          : 'Vercel could not add that domain. Check the spelling and try again.'
        return reply(added.status === 409 ? 409 : 502, { error: message })
      }
      await save({ domain, domain_status: 'pending', domain_dns: [], domain_checked_at: null })
    }
    return await check({ domain })
  } catch (error) {
    console.error('manage-event-domain failed', error instanceof Error ? error.message : error)
    return reply(500, { error: 'Something went wrong. Try again.' })
  }
})
