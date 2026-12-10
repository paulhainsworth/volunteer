// Administrators make someone the owner of an event. Finds the account by email or creates
// one (the person signs in later with a sign-in link), then records the ownership. The
// person's site role is not changed: ownership lives in event_owners.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) return reply(401, { error: 'Missing or invalid Authorization header' })

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { Authorization: authHeader, apikey: serviceKey },
    })
    const caller = userRes.ok ? await userRes.json() : null
    if (!caller?.id) return reply(401, { error: 'Invalid or expired token' })

    const { data: callerProfile } = await admin.from('profiles').select('role').eq('id', caller.id).single()
    if (callerProfile?.role !== 'admin') return reply(403, { error: 'Admin role required' })

    const body = await req.json().catch(() => ({}))
    const eventId = String(body.eventId ?? '')
    const firstName = String(body.first_name ?? '').trim()
    const lastName = String(body.last_name ?? '').trim()
    const email = String(body.email ?? '').trim().toLowerCase()
    if (!uuidPattern.test(eventId) || !firstName || !lastName || !emailPattern.test(email)) {
      return reply(400, { error: 'Enter the event, a first and last name, and a valid email address.' })
    }

    const { data: event, error: eventError } = await admin.from('events').select('id').eq('id', eventId).maybeSingle()
    if (eventError) throw new Error('Failed to look up the event')
    if (!event) return reply(404, { error: 'Event not found' })

    const { data: existing, error: lookupError } = await admin
      .from('profiles').select('id').eq('email', email).maybeSingle()
    if (lookupError) throw new Error('Failed to look up the account')

    let ownerId = existing?.id as string | undefined
    if (!ownerId) {
      const createRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
        body: JSON.stringify({
          email,
          password: crypto.randomUUID() + crypto.randomUUID().replace(/-/g, ''),
          email_confirm: true,
          user_metadata: { first_name: firstName, last_name: lastName },
        }),
      })
      if (!createRes.ok) {
        console.error('add-event-owner: account creation failed', { status: createRes.status })
        return reply(502, { error: 'Could not create an account for that email address.' })
      }
      ownerId = (await createRes.json()).id
      // The profile row is created by a trigger on the new auth user.
      for (let attempt = 0; attempt < 15; attempt += 1) {
        const { data: profile } = await admin.from('profiles').select('id').eq('id', ownerId).maybeSingle()
        if (profile) break
        await new Promise((resolve) => setTimeout(resolve, 300))
      }
    }

    const { data: added, error: ownerError } = await admin
      .from('event_owners')
      .upsert({ event_id: eventId, profile_id: ownerId }, { onConflict: 'event_id,profile_id', ignoreDuplicates: true })
      .select('profile_id')
    if (ownerError) {
      console.error('add-event-owner: ownership insert failed', { code: ownerError.code })
      return reply(500, { error: 'Could not add the owner. Try again.' })
    }

    return reply(200, { success: true, userId: ownerId, created: !existing, alreadyOwner: (added ?? []).length === 0 })
  } catch (err) {
    console.error('add-event-owner error:', err)
    return reply(500, { error: 'Internal server error' })
  }
})
