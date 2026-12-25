// An event's owners (or an administrator) email that event's confirmed volunteers. The browser
// sends only the event, an optional shift and the text; claim_event_mail decides who may send,
// picks the recipients and enforces the daily limit, so no address ever comes from the browser.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

import { brandForEvent, SENDER_ADDRESS, senderFields } from '../_shared/mail-brand.ts'
import { buildEventMail, invalidDraft } from './message.ts'

const MAX_BCC_RECIPIENTS = 49

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})
const jsonError = (error: string, status: number, code?: string) => json({ error, ...(code ? { code } : {}) }, status)

type ClaimError = { code?: string; hint?: string; message?: string }

function claimFailure(error: ClaimError) {
  if (error.code === '42501') return jsonError('Only this event’s owners can email its volunteers', 403)
  if (error.hint === 'daily_limit') return jsonError('This event has sent 10 messages in the last 24 hours. Try again tomorrow.', 429, 'daily_limit')
  if (error.hint === 'no_recipients') return jsonError('No confirmed volunteers to email yet', 400, 'no_recipients')
  if (error.code === '22023') return jsonError('This event’s volunteers can’t be emailed from here', 400)
  return jsonError('Failed to prepare the message', 500)
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    if (req.method !== 'POST') return jsonError('Method not allowed', 405)
    const bearer = req.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)
    if (!bearer) return jsonError('Authentication required', 401)

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: { user }, error: authError } = await supabase.auth.getUser(bearer[1])
    if (authError || !user) return jsonError('Authentication required', 401)

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') return jsonError('Invalid message', 400)
    const invalid = invalidDraft(body)
    if (invalid) return jsonError(invalid, 400)
    const { eventId, roleId, draftId, subject, message } = body

    const { data: claim, error } = await supabase.rpc('claim_event_mail', {
      p_sender: user.id,
      p_event: eventId,
      p_role: roleId ?? null,
      p_draft: draftId,
      p_subject: subject.trim(),
    })
    if (error) return claimFailure(error)
    if (claim?.delivered) return json({ success: true, recipients: claim.recipients?.length ?? 0, repeat: true })

    const recipients = [...new Set<string>((Array.isArray(claim?.recipients) ? claim.recipients : [])
      .filter((email: unknown) => typeof email === 'string' && email.trim())
      .map((email: string) => email.trim().toLowerCase()))]
      .filter((email) => email !== SENDER_ADDRESS)
    if (!recipients.length) return jsonError('No confirmed volunteers to email yet', 400, 'no_recipients')

    const brand = await brandForEvent(supabase, eventId)
    const mail = buildEventMail(brand, subject, message)
    // A failed attempt that reached no one is marked, so it doesn't count toward the daily limit.
    // One that had already reached someone clears the mark, because it still counts.
    let accepted = 0
    const markFailedAttempt = async () => {
      const { error: failError } = await supabase.from('event_mail_sends')
        .update({ failed_at: accepted === 0 ? new Date().toISOString() : null }).eq('id', claim.id)
      if (failError) console.error('Event mail failed and could not be marked')
    }
    // Each batch keeps its key, so a retry of the same draft never sends a batch twice.
    for (let start = 0, batch = 0; start < recipients.length; start += MAX_BCC_RECIPIENTS, batch++) {
      const result = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${Deno.env.get('RESEND_API_KEY')}`,
          'Idempotency-Key': `event-mail/${draftId}/${batch}`,
        },
        body: JSON.stringify({
          ...senderFields(brand),
          to: [SENDER_ADDRESS],
          bcc: recipients.slice(start, start + MAX_BCC_RECIPIENTS),
          subject: mail.subject,
          html: mail.html,
        }),
      }).catch(() => null)
      if (!result) {
        console.error('Mail provider unreachable', { batch })
        await markFailedAttempt()
        return jsonError('Some messages weren’t sent. Send again; nobody gets it twice.', 502)
      }
      if (!result.ok) {
        console.error('Mail provider rejected event mail', { status: result.status, batch })
        await markFailedAttempt()
        if (result.status === 429) return jsonError('The mail service is busy. Send again in a minute; nobody gets it twice.', 429)
        return jsonError('Some messages weren’t sent. Send again; nobody gets it twice.', 502)
      }
      accepted += 1
    }

    const { error: markError } = await supabase.from('event_mail_sends')
      .update({ delivered_at: new Date().toISOString() }).eq('id', claim.id)
    if (markError) console.error('Event mail sent but not marked delivered')
    return json({ success: true, recipients: recipients.length, repeat: !!claim.repeat })
  } catch {
    console.error('Event mail did not complete')
    return jsonError('Failed to send the message', 500)
  }
})
