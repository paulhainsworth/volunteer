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
// Claim a few reminders at a time so a run that dies leaves the rest unclaimed, and
// stop well inside the Edge Function time limit; the next run picks up the remainder.
const CLAIM_BATCH_SIZE = 25
const RUN_BUDGET_MS = 90_000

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

// Returns the provider status, or 0 when the request itself failed.
async function deliverEmail(to: string, subject: string, html: string) {
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${RESEND_API_KEY}` },
    body: JSON.stringify({
      from: 'Volunteer Manager <notifications@berkeleyomnium.com>',
      to: [to], subject, html,
    }),
  })
  return result.status
}

// Network errors, rate limits, and provider outages are worth retrying; a rejected
// address is not, so its claim is kept to stop repeated sends.
function isRetryable(status: number) {
  return status === 0 || status === 429 || status >= 500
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
  if (settingsError) {
    console.error('send-shift-reminders: settings lookup failed', { code: settingsError.code })
    return json({ error: 'Could not read the reminder setting' }, 500)
  }
  if (settings?.shift_reminders_enabled === false) {
    return json({ skipped: true, reason: 'Shift reminders are turned off in Admin → Communications.' })
  }

  const now = pacificNow()
  if (!force && now.hour < SEND_HOUR_PACIFIC) {
    return json({ skipped: true, reason: `Reminders start at ${SEND_HOUR_PACIFIC}:00 Pacific.` })
  }

  const started = Date.now()
  let sent = 0
  let rejected = 0
  // Released only after the loop, so a later batch in this run cannot claim them again.
  const retryLater: Array<{ signupId: string; daysBefore: number; roleDate: string }> = []
  let claimError = false
  while (Date.now() - started < RUN_BUDGET_MS) {
    const { data: notices, error } = await supabase.rpc('claim_shift_reminders', {
      p_today: now.date, p_limit: CLAIM_BATCH_SIZE,
    })
    if (error) {
      console.error('send-shift-reminders: claim failed', { code: error.code })
      claimError = true
      break
    }
    for (const notice of notices ?? []) {
      let status = 0
      try {
        const { recipients, subject, html } = buildVolunteerMail('shift_reminder', notice)
        status = await deliverEmail(recipients[0], subject, html)
      } catch (_) {
        status = 0
      }
      if (status >= 200 && status < 300) sent += 1
      else if (isRetryable(status)) retryLater.push(notice)
      else {
        rejected += 1
        console.error('send-shift-reminders: provider rejected a reminder', { status })
      }
    }
    if (!notices || notices.length < CLAIM_BATCH_SIZE) break
  }

  for (const notice of retryLater) {
    const { error: releaseError } = await supabase.rpc('release_shift_reminder', {
      p_signup: notice.signupId, p_days_before: notice.daysBefore, p_event_date: notice.roleDate,
    })
    if (releaseError) console.error('send-shift-reminders: release failed', { code: releaseError.code })
  }
  const failed = retryLater.length + rejected
  // Counts only: recipient addresses stay out of logs.
  console.info('send-shift-reminders: run complete', { date: now.date, sent, retrying: retryLater.length, rejected })
  const ok = failed === 0 && !claimError
  return json({ success: ok, date: now.date, sent, retrying: retryLater.length, rejected }, ok ? 200 : 502)
})
