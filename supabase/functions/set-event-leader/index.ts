// An event's owners (and administrators) choose who leads one of a club event's shifts or
// teams. Finds the account by email or creates one (the person signs in later with a sign-in
// link), then sets leader_id with the service role; the guard_club_event_leader trigger lets
// only server code and administrators do that. The person's site role is never changed:
// leading a club shift or team is the permission (20261227100000_club_event_leaders.sql).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

import { BERKELEY_OMNIUM_EVENT_ID } from '../_shared/events.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const emailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/
const tables = { shift: 'volunteer_roles', team: 'volunteer_leader_domains' } as const

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) return reply(401, { error: 'Sign in again to choose a leader.' })

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { Authorization: authHeader, apikey: serviceKey } })
    const caller = userRes.ok ? await userRes.json() : null
    if (!caller?.id) return reply(401, { error: 'Sign in again to choose a leader.' })

    const body = await req.json().catch(() => ({}))
    const eventId = String(body.eventId ?? '')
    const kind = body.kind === 'shift' || body.kind === 'team' ? body.kind as keyof typeof tables : null
    const rowId = String(body.id ?? '')
    const email = String(body.email ?? '').trim().toLowerCase()
    if (!uuidPattern.test(eventId) || !kind || !uuidPattern.test(rowId) || (email && !emailPattern.test(email))) {
      return reply(400, { error: 'Choose a shift or team and enter one email address.' })
    }
    if (eventId === BERKELEY_OMNIUM_EVENT_ID) {
      return reply(400, { error: 'Choose Berkeley Omnium’s leaders under Roles and Domains.' })
    }

    const { data: profile } = await admin.from('profiles').select('role').eq('id', caller.id).maybeSingle()
    if (profile?.role !== 'admin') {
      const { data: owner } = await admin
        .from('event_owners').select('event_id').eq('event_id', eventId).eq('profile_id', caller.id).maybeSingle()
      if (!owner) return reply(403, { error: 'Only this event’s owners can choose its leaders.' })
    }

    const { data: row, error: rowError } = await admin.from(tables[kind]).select('id, event_id').eq('id', rowId).maybeSingle()
    if (rowError) throw new Error('Failed to look up the shift or team')
    if (!row || row.event_id !== eventId) return reply(404, { error: 'That shift or team isn’t part of this event.' })

    let leaderId: string | null = null
    if (email) {
      const { data: existing, error: lookupError } = await admin.from('profiles').select('id').eq('email', email).maybeSingle()
      if (lookupError) throw new Error('Failed to look up the account')
      leaderId = existing?.id ?? null
      if (!leaderId) {
        const createRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
          body: JSON.stringify({ email, password: crypto.randomUUID() + crypto.randomUUID().replace(/-/g, ''), email_confirm: true }),
        })
        if (!createRes.ok) {
          console.error('set-event-leader: account creation failed', { status: createRes.status })
          return reply(502, { error: 'Could not set up an account for that email address. Try again.' })
        }
        leaderId = (await createRes.json()).id
        // The profile row is created by a trigger on the new auth user.
        for (let attempt = 0; attempt < 15; attempt += 1) {
          const { data: created } = await admin.from('profiles').select('id').eq('id', leaderId).maybeSingle()
          if (created) break
          await new Promise((resolve) => setTimeout(resolve, 300))
        }
      }
    }

    const { error: updateError } = await admin.from(tables[kind]).update({ leader_id: leaderId }).eq('id', rowId).eq('event_id', eventId)
    if (updateError) {
      console.error('set-event-leader: leader update failed', { code: updateError.code })
      return reply(500, { error: 'Could not save the leader. Try again.' })
    }
    if (!leaderId) return reply(200, { success: true, leader: null })

    // The owner sees the leader's details, as they would on the event page (decided 2026-12-25).
    // The response is the same whether or not the account already existed.
    const { data: leader } = await admin.from('profiles').select('id, first_name, last_name, email').eq('id', leaderId).maybeSingle()
    return reply(200, { success: true, leader: leader ?? { id: leaderId, first_name: null, last_name: null, email } })
  } catch (err) {
    console.error('set-event-leader error:', err instanceof Error ? err.message : 'unknown')
    return reply(500, { error: 'Could not save the leader. Try again.' })
  }
})
