import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

import { buildVolunteerMail } from '../send-email/volunteer-templates.ts'

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const PACIFIC_TZ = 'America/Los_Angeles'
// Reminders start at this Pacific hour. Later runs the same day retry failed sends;
// the claim ledger keeps each reminder to one delivery.
const SEND_HOUR_PACIFIC = 9

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function decodeJwtPayload(token: string) {
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')))
  } catch (_) {
    return null
  }
}

function isAuthorizedServiceRoleToken(token: string) {
  if (!token) return false
  if (token === SUPABASE_SERVICE_ROLE_KEY) return true
  const payload = decodeJwtPayload(token)
  if (!payload) return false
  const expectedRef = new URL(SUPABASE_URL).hostname.split('.')[0]
  return payload.role === 'service_role' && payload.ref === expectedRef
}

function pacificNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: PACIFIC_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
  }).formatToParts(date)
  const get = (type: string) => parts.find((part) => part.type === type)?.value || ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24 }
}

async function deliverEmail(to: string, subject: string, html: string) {
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${RESEND_API_KEY}` },
    body: JSON.stringify({
      from: 'Volunteer Manager <notifications@berkeleyomnium.com>',
      to: [to], subject, html,
    }),
  })
  return result.ok
}

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  if (!isAuthorizedServiceRoleToken(token)) return json({ error: 'Unauthorized' }, 401)
  if (!RESEND_API_KEY) return json({ error: 'Missing RESEND_API_KEY secret' }, 500)

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  const body = await req.json().catch(() => ({}))
  const force = body?.force === true

  const { data: settings, error: settingsError } = await supabase
    .from('email_digest_settings')
    .select('shift_reminders_enabled')
    .eq('id', 1)
    .maybeSingle()
  if (settingsError) console.error('send-shift-reminders: settings lookup failed', { code: settingsError.code })
  if (settings?.shift_reminders_enabled === false) {
    return json({ skipped: true, reason: 'Shift reminders are turned off in Admin → Communications.' })
  }

  const now = pacificNow()
  if (!force && now.hour < SEND_HOUR_PACIFIC) {
    return json({ skipped: true, reason: `Reminders start at ${SEND_HOUR_PACIFIC}:00 Pacific.` })
  }

  const { data: notices, error } = await supabase.rpc('claim_shift_reminders', { p_today: now.date })
  if (error) {
    console.error('send-shift-reminders: claim failed', { code: error.code })
    return json({ error: 'Failed to claim reminders' }, 500)
  }

  let sent = 0
  let failed = 0
  for (const notice of notices ?? []) {
    const { recipients, subject, html } = buildVolunteerMail('shift_reminder', notice)
    const delivered = await deliverEmail(recipients[0], subject, html).catch(() => false)
    if (delivered) {
      sent += 1
      continue
    }
    failed += 1
    // Release the claim so the next scheduled run retries this reminder.
    const { error: releaseError } = await supabase.rpc('release_shift_reminder', {
      p_signup: notice.signupId, p_days_before: notice.daysBefore, p_event_date: notice.roleDate,
    })
    if (releaseError) console.error('send-shift-reminders: release failed', { code: releaseError.code })
  }
  // Counts only: recipient addresses stay out of logs.
  console.info('send-shift-reminders: run complete', { date: now.date, sent, failed })
  return json({ success: failed === 0, date: now.date, sent, failed }, failed ? 502 : 200)
})
