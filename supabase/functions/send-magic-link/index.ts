/**
 * Sends a magic link email using our branded HTML (same layout as docs/magic-link-email-revised.html).
 * Used when a user requests a sign-in link from the login page (#/auth/login).
 */
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { brandForRedirect, senderFields, type MailBrand } from '../_shared/mail-brand.ts'
import { acceptMailRedirect } from '../_shared/auth-mail-redirect.ts'

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function escapeHref(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

function buildMagicLinkHtml(actionLink: string, brand: MailBrand): string {
  const href = escapeHref(actionLink)
  const eventName = escapeHtml(brand.eventName)
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Log in to ${eventName} Volunteer Hub</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f5f7;font-family:Arial,Helvetica,sans-serif;">

  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f5f7;padding:24px 0;">
    <tr>
      <td align="center">

        <table width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #e5e7eb;max-width:520px;width:100%;">
          <tr>
            <td style="background:#1a56b0;padding:24px 32px;text-align:center;">
              <div style="color:#ffffff;font-size:18px;font-weight:700;">${eventName}</div>
              <div style="color:#b4d4f0;font-size:13px;margin-top:4px;">Volunteer Hub</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 24px;">
              <p style="margin:0 0 8px;font-size:18px;font-weight:700;color:#111827;">Your login link</p>
              <p style="margin:0 0 24px;font-size:15px;color:#4b5563;line-height:1.5;">
                We received a request to log in. Click the button below to sign in — no password needed.
              </p>
              <table cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="center">
                    <a href="${href}"
                       style="display:inline-block;background:#1a56b0;color:#ffffff;text-decoration:none;font-size:16px;font-weight:600;padding:12px 32px;">
                      Log In to Volunteer Hub
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:20px 0 0;font-size:13px;color:#6b7280;text-align:center;">
                This link expires in 60 minutes and can only be used once.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px;">
              <hr style="border:none;border-top:1px solid #e5e7eb;margin:0;" />
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px 24px;font-size:13px;color:#6b7280;line-height:1.5;">
              If you didn't request this link, you can safely ignore this email. Someone may have entered your email address by mistake.
            </td>
          </tr>
        </table>

        <table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;">
          <tr>
            <td style="padding:16px 32px;text-align:center;font-size:12px;color:#9ca3af;">
              ${escapeHtml(brand.footer)}
            </td>
          </tr>
        </table>

      </td>
    </tr>
  </table>

</body>
</html>`
}

interface RequestBody {
  to: string
  redirectTo: string
  /** When false, only returns action_link (no email). Requires admin JWT — used to embed links in admin-sent messages. */
  sendEmail?: boolean
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...corsHeaders, 'Access-Control-Max-Age': '86400' } })
  }

  try {
    const { to, redirectTo, sendEmail = true }: RequestBody = await req.json()

    if (typeof to !== 'string' || !to.trim() || typeof redirectTo !== 'string' || !redirectTo.trim()) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: to, redirectTo' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const normalizedEmail = to.trim().toLowerCase()

    const accepted = await acceptMailRedirect(
      redirectTo,
      sendEmail === false,
      sendEmail === true,
      () => createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY),
      async (supabaseAdmin) => {
        if (sendEmail === false) {
          const authHeader = req.headers.get('Authorization')
          if (!authHeader?.startsWith('Bearer ')) {
            return new Response(
              JSON.stringify({ error: 'Missing or invalid Authorization header' }),
              { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
          }
          const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim()
          const {
            data: { user: caller },
            error: callerErr,
          } = await supabaseAdmin.auth.getUser(accessToken)
          if (callerErr || !caller?.id) {
            return new Response(
              JSON.stringify({ error: 'Invalid or expired token' }),
              { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
          }
          const { data: callerProfile, error: profileErr } = await supabaseAdmin
            .from('profiles')
            .select('role')
            .eq('id', caller.id)
            .single()
          if (profileErr || callerProfile?.role !== 'admin') {
            return new Response(
              JSON.stringify({ error: 'Forbidden: admin only' }),
              { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
          }
          return null
        }

        const { data: allowed, error: limitError } = await supabaseAdmin.rpc('claim_auth_mail_request', {
          p_channel: 'login', p_email: normalizedEmail,
        })
        if (limitError) {
          console.error('Auth email rate limit unavailable')
          return new Response(JSON.stringify({ error: 'Email temporarily unavailable' }), {
            status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
        if (allowed !== true) {
          return new Response(JSON.stringify({ success: true }), {
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
        return null
      },
    )
    if (!accepted) {
      return new Response(
        JSON.stringify({ error: 'Invalid sign-in destination' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }
    if ('stop' in accepted) return accepted.stop
    const { redirect: safeRedirect, admin: supabaseAdmin } = accepted

    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: normalizedEmail,
      options: { redirectTo: safeRedirect },
    })

    if (linkError) {
      console.error('Magic-link generation failed', { status: linkError.status })
      const msg = linkError.message || ''
      const looksLikeMissingUser =
        /finding user|user not found|no user|not registered|email address.*not.*found/i.test(msg)
      if (sendEmail && looksLikeMissingUser) {
        return new Response(JSON.stringify({ success: true }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      const status = looksLikeMissingUser ? 400 : 500
      return new Response(
        JSON.stringify({
          error: looksLikeMissingUser
            ? 'No Auth login exists for this email (or email does not match Auth).'
            : 'Failed to generate magic link',
        }),
        { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const actionLink =
      (linkData as { action_link?: string })?.action_link ??
      (linkData as { properties?: { action_link?: string } })?.properties?.action_link

    if (!actionLink) {
      console.error('Magic-link generation returned no action link')
      return new Response(
        JSON.stringify({ error: 'Magic link not returned' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (sendEmail === false) {
      return new Response(JSON.stringify({ success: true, action_link: actionLink }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // The link's site decides whose name the mail carries: Berkeley Omnium's or a connected event's.
    const brand = await brandForRedirect(supabaseAdmin, safeRedirect)
    const eventName = brand.eventName
    const html = buildMagicLinkHtml(actionLink, brand)

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        ...senderFields(brand),
        to: [normalizedEmail],
        subject: `Log in to ${eventName} Volunteer Hub`,
        html,
      }),
    })

    if (!res.ok) {
      console.error('Magic-link delivery failed', { status: res.status })
      const status = res.status
      const message =
        status === 429
          ? 'Too many sign-in attempts. Please wait a few minutes and try again.'
          : 'Failed to send sign-in email. Please try again.'
      return new Response(
        JSON.stringify({ error: message }),
        { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    console.error('Unexpected magic-link request failure', { name: (error as Error).name })
    return new Response(
      JSON.stringify({ error: 'Failed to process sign-in request. Please try again.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
/** Escape text for HTML so an event name can't add markup. */
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

