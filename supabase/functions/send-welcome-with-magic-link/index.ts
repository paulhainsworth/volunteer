/**
 * Sends the welcome email with a magic link so the user can sign in with one click.
 * Uses Supabase Admin to generate the link (server-side only).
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
}

/** Escape for HTML href so URL query params don't break the attribute. */
function escapeHref(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

const OMNIUM_SITE_URL = 'https://berkeleyomnium.com/'

/** Escape text for HTML so an event name can't add markup. */
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

/** Lower-risk template: solid colors, no gradients/emoji. See docs/magic-link-email-revised.html */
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

/** Welcome email: one-time first message with welcome copy + magic link. */
function buildWelcomeHtml(actionLink: string, brand: MailBrand, promptWaiverAndEmergencyContact?: boolean): string {
  const href = escapeHref(actionLink)
  const siteHref = escapeHref(OMNIUM_SITE_URL)
  const eventName = escapeHtml(brand.eventName)
  // Berkeley Omnium's welcome tells its fundraising story; another event gets a plain thank-you.
  const aboutBlock = brand.isOmnium
    ? `              <p style="margin:0 0 24px;font-size:15px;color:#4b5563;line-height:1.6;">
                Thanks for signing up to help at ${eventName}. Your support as a volunteer is what makes Berkeley Omnium possible! 100% of race proceeds from the Omnium are donated to six East Bay high school mountain bike teams. In 2025, we donated $22,000 in race proceeds to help these teams get more kids on bikes, mostly supporting their loaner bike programs so that students who can't afford a bike can still ride with the teams. Thank you for your support!
              </p>
              <p style="margin:0 0 24px;font-size:15px;color:#4b5563;line-height:1.6;">
                To learn more about the event, check out the <a href="${siteHref}" style="color:#1a56b0;text-decoration:underline;">Omnium site here</a>.
              </p>
`
    : `<p style="margin:0 0 24px;font-size:15px;color:#4b5563;line-height:1.6;">
                Thanks for signing up to help at ${eventName}. Your support as a volunteer is what makes the event possible. Thank you!
              </p>
`
  const waiverPromptBlock = promptWaiverAndEmergencyContact
    ? `<p style="margin:0 0 24px;font-size:15px;color:#4b5563;line-height:1.6;">
        When you sign in, you'll be asked to sign the liability waiver and provide emergency contact information if you haven't already.
      </p>`
    : ''
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Welcome to ${eventName} Volunteer Hub</title>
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
              <p style="margin:0 0 16px;font-size:18px;font-weight:700;color:#111827;">Welcome to the Volunteer Hub</p>
${aboutBlock}              ${waiverPromptBlock}
              <p style="margin:0 0 8px;font-size:18px;font-weight:700;color:#111827;">Your login link</p>
              <p style="margin:0 0 24px;font-size:15px;color:#4b5563;line-height:1.5;">
                Click the button below to sign in — no password needed.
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
              If you didn't sign up for the Volunteer Hub, you can safely ignore this email.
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
  first_name: string
  /** Full URL to redirect after sign-in (e.g. https://example.com/#/volunteer). Must be in Supabase redirect allow list. */
  redirectTo: string
  /** When true, include verbiage asking the volunteer to sign in to sign the waiver and provide emergency contact (e.g. when added by admin/leader). */
  promptWaiverAndEmergencyContact?: boolean
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { to, first_name, redirectTo, promptWaiverAndEmergencyContact }: RequestBody = await req.json()

    if (typeof to !== 'string' || !to.trim() || !redirectTo) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: to, redirectTo' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const normalizedEmail = to.trim().toLowerCase()

    const accepted = await acceptMailRedirect(
      redirectTo,
      false,
      false,
      () => createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY),
      async (supabaseAdmin) => {
        const bearer = req.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)
        const caller = bearer ? await supabaseAdmin.auth.getUser(bearer[1]) : null
        if (caller?.error || !caller?.data.user?.id) {
          return new Response(JSON.stringify({ error: 'Sign in to send a welcome email' }), {
            status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
        if (caller.data.user.email?.trim().toLowerCase() !== normalizedEmail) {
          const { data: profile, error } = await supabaseAdmin.from('profiles')
            .select('role').eq('id', caller.data.user.id).maybeSingle()
          if (error || profile?.role !== 'admin') {
            return new Response(JSON.stringify({ error: 'Administrator access is required' }), {
              status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            })
          }
        }

        const { data: allowed, error: limitError } = await supabaseAdmin.rpc('claim_auth_mail_request', {
          p_channel: 'welcome', p_email: normalizedEmail,
        })
        if (limitError) {
          console.error('Auth email rate limit unavailable')
          return new Response(JSON.stringify({ error: 'Email temporarily unavailable' }), {
            status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
        if (allowed !== true) {
          return new Response(JSON.stringify({ error: 'Please wait before sending another welcome email' }), {
            status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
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
      console.error('Welcome link generation failed', { status: linkError.status })
      return new Response(
        JSON.stringify({ error: 'Failed to generate magic link' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Response shape: { properties: { action_link }, user, ... } or top-level action_link
    const actionLink =
      (linkData as { action_link?: string })?.action_link ??
      (linkData as { properties?: { action_link?: string } })?.properties?.action_link

    if (!actionLink) {
      console.error('Welcome link generation returned no action link')
      return new Response(
        JSON.stringify({ error: 'Magic link not returned' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // The link's site decides whose name the mail carries: Berkeley Omnium's or a connected event's.
    const brand = await brandForRedirect(supabaseAdmin, safeRedirect)
    const eventName = brand.eventName
    const html = buildWelcomeHtml(actionLink, brand, !!promptWaiverAndEmergencyContact)

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        ...senderFields(brand),
        to: [normalizedEmail],
        subject: `Welcome to ${eventName}`,
        html,
      }),
    })

    if (!res.ok) {
      console.error('Welcome email delivery failed', { status: res.status })
      return new Response(
        JSON.stringify({ error: 'Failed to send welcome email' }),
        { status: res.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const data = await res.json()
    return new Response(
      JSON.stringify({ success: true, id: data.id }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    console.error('Unexpected welcome email failure', { name: (error as Error).name })
    return new Response(
      JSON.stringify({ error: 'Failed to process welcome email request' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
