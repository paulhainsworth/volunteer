import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

import { buildVolunteerMail, isVolunteerNotification } from './volunteer-templates.ts'
import { readMeetingPoints } from '../_shared/meeting-point.ts'
import { brandForRole, brandForWaiver, omniumBrand, SENDER_ADDRESS, senderFields } from '../_shared/mail-brand.ts'

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
// Staff and group mail keep Berkeley Omnium's sender; volunteer notices use their event's.
const DEFAULT_SENDER = senderFields(omniumBrand())
const MAX_BCC_RECIPIENTS = 49

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function jsonError(error: string, status: number) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function jsonSuccess(body: Record<string, unknown>) {
  return new Response(JSON.stringify({ success: true, ...body }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

async function deliverEmail(to: string | string[], subject: string, html: string, bcc: string[] = [], idempotencyKey?: string, sender = DEFAULT_SENDER) {
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${RESEND_API_KEY}`,
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify({
      ...sender,
      to: Array.isArray(to) ? to : [to], subject, html,
      ...(bcc.length ? { bcc } : {}),
    }),
  })
  if (!result.ok) {
    console.error('Mail provider rejected delivery', { status: result.status })
    return { status: result.status }
  }
  const data = await result.json()
  return { id: data.id }
}

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    if (req.method !== 'POST') {
      return jsonError('Method not allowed', 405)
    }
    const bearer = req.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)
    if (!bearer) return jsonError('Authentication required', 401)

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: { user }, error: authError } = await supabase.auth.getUser(bearer[1])
    if (authError || !user) return jsonError('Authentication required', 401)

    const body = await req.json()
    if (body.notification !== undefined) {
      const { kind, reference } = body.notification ?? {}
      if (!isVolunteerNotification(kind) || (typeof reference !== 'string' ||
          !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(reference))) {
        return jsonError('Invalid volunteer notification', 400)
      }
      const { data: notice, error } = await supabase.rpc('claim_volunteer_mail', {
        p_volunteer: user.id,
        p_kind: kind,
        p_reference: reference,
      })
      if (error) return jsonError('Failed to prepare volunteer notification', 500)
      if (!notice) return jsonSuccess({ skipped: true })
      // A guardian waiver notice names a waiver; every other notice names a shift.
      const brand = kind === 'guardian_waiver'
        ? await brandForWaiver(supabase, reference)
        : await brandForRole(supabase, notice.roleId)
      const mail = buildVolunteerMail(kind, notice, await readMeetingPoints(supabase), brand)
      const { subject, html } = mail
      const sender = senderFields(brand)
      if (kind === 'cancellation') {
        // One message to the role's leader with every admin account blind-copied, so the leader
        // doesn't see their addresses and one cancellation is one send.
        const unique = (emails: unknown) => Array.isArray(emails)
          ? [...new Set(emails.filter((email) => typeof email === 'string').map((email) => email.trim().toLowerCase()).filter(Boolean))]
          : []
        const leaders = unique(mail.recipients)
        const admins = unique(notice.blindCopies).filter((email) => !leaders.includes(email))
        if (!leaders.length && !admins.length) return jsonSuccess({ skipped: true })
        const delivery = await deliverEmail(leaders.length ? leaders : admins, subject, html, leaders.length ? admins : [], undefined, sender)
          .catch(() => ({ status: 500 }))
        if (delivery.status) return jsonError('Failed to send one or more notifications', 502)
        return jsonSuccess({})
      }
      const recipients = mail.recipients
      const deliveries = await Promise.allSettled(recipients.map((to) => deliverEmail(to, subject, html, [], undefined, sender)))
      if (deliveries.some((delivery) => delivery.status === 'rejected' || delivery.value.status)) {
        return jsonError('Failed to send one or more notifications', 502)
      }
      return jsonSuccess({})
    }

    const isGroupMail = body.bcc !== undefined
    if (isGroupMail || Deno.env.get('SEND_EMAIL_STAFF_ONLY') !== 'false') {
      const { data: profile, error } = await supabase.from('profiles')
        .select('role').eq('id', user.id).maybeSingle()
      if (isGroupMail) {
        if (error || profile?.role !== 'admin') return jsonError('Administrator access required', 403)
      } else if (error || !['admin', 'volunteer_leader'].includes(profile?.role)) {
        return jsonError('Staff access required', 403)
      }
    }

    if (isGroupMail) {
      const { bcc, to, cc, subject, html, idempotencyKey } = body
      if (to !== undefined || cc !== undefined || typeof subject !== 'string' || !subject.trim() ||
          typeof html !== 'string' || !html.trim() || !Array.isArray(bcc) ||
          bcc.length < 1 || bcc.length > MAX_BCC_RECIPIENTS ||
          bcc.some((address) => typeof address !== 'string' || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address.trim())) ||
          typeof idempotencyKey !== 'string' || !/^communications\/[a-f0-9-]{36}\/\d+$/.test(idempotencyKey)) {
        return jsonError('Invalid BCC message', 400)
      }

      const recipients = [...new Set<string>(bcc.map((address) => address.trim().toLowerCase()))]
        .filter((address) => address !== SENDER_ADDRESS)
      const delivery = await deliverEmail(SENDER_ADDRESS, subject, html, recipients, idempotencyKey)
      if (delivery.status === 429) return jsonError('Mail provider rate limit reached', 429)
      if (delivery.status) return jsonError('Failed to send BCC email', 502)
      return jsonSuccess({ id: delivery.id })
    }

    const { to, subject, html } = body
    if ([to, subject, html].some((value) => typeof value !== 'string' || !value.trim())) {
      return jsonError('Missing required fields: to, subject, html', 400)
    }

    const delivery = await deliverEmail(to, subject, html)
    if (delivery.status) return jsonError('Failed to send email', delivery.status)
    return jsonSuccess({ id: delivery.id })
  } catch {
    console.error('Mail delivery did not complete')
    return new Response(
      JSON.stringify({ error: 'Failed to send email' }),
      { 
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    )
  }
})

