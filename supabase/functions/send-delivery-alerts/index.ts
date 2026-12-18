import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

import { hasSchedulerCredential } from '../_shared/scheduled-mail-auth.ts'

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
// Comma-separated operator addresses. Kept in a Supabase secret, never in the repository.
const ALERT_EMAIL = Deno.env.get('ALERT_EMAIL') ?? ''

type Problem = { alert_key: string; summary: string }

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

export function buildAlertEmail(problems: Problem[], test = false) {
  const subject = test
    ? 'Volunteer hub alert test'
    : `Volunteer hub alert: ${problems.length} delivery ${problems.length === 1 ? 'problem' : 'problems'}`
  const intro = test
    ? `<p>This is a test of the volunteer hub delivery alerts. ${problems.length ? 'These problems are open right now:' : 'No delivery problems are open right now.'}</p>`
    : '<p>The hourly delivery check found:</p>'
  const items = problems.map((p) => `<li>${escapeHtml(p.summary)}</li>`).join('')
  const html = `${intro}${items ? `<ul>${items}</ul>` : ''}<p>Each problem is reported once a day while it lasts. The operations guide lists what to check for each one.</p>`
  return { subject, html }
}

async function deliver(to: string[], subject: string, html: string) {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESEND_API_KEY}` },
      body: JSON.stringify({ from: 'Volunteer Manager <notifications@berkeleyomnium.com>', to, subject, html }),
    })
    return response.ok
  } catch {
    return false
  }
}

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  if (!hasSchedulerCredential(req.headers, SUPABASE_SERVICE_ROLE_KEY)) return json({ error: 'Unauthorized' }, 401)

  const recipients = ALERT_EMAIL.split(',').map((email) => email.trim()).filter(Boolean)
  if (!recipients.length || !RESEND_API_KEY) return json({ error: 'Alert email is not configured' }, 500)

  const { test = false } = await req.json().catch(() => ({}))
  const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

  // A test reports what is open now without claiming it, so the hourly run still alerts.
  const { data, error } = test
    ? await db.rpc('delivery_health_problems')
    : await db.rpc('claim_delivery_alerts')
  if (error) {
    console.error('Delivery check failed', { code: error.code })
    return json({ error: 'Delivery check failed' }, 500)
  }

  const problems = (data ?? []) as Problem[]
  if (!problems.length && !test) return json({ sent: 0 })

  const { subject, html } = buildAlertEmail(problems, test)
  if (await deliver(recipients, subject, html)) return json({ sent: problems.length, test })

  console.error('Alert delivery failed', { problems: problems.length })
  if (!test) {
    await db.rpc('release_delivery_alerts', { p_keys: problems.map((p) => p.alert_key) })
  }
  return json({ error: 'Alert delivery failed' }, 502)
})
