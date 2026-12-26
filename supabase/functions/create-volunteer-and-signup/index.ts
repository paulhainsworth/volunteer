import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function decodeJwtPayload(token: string) {
  try {
    const [, payload] = token.split('.')
    if (!payload) return null
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    return JSON.parse(atob(padded))
  } catch {
    return null
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const requestId = crypto.randomUUID()
    const authHeader = req.headers.get('Authorization')
    console.log('[create-volunteer-and-signup] request:start', {
      requestId,
      method: req.method,
      hasAuthorization: !!authHeader,
    })
    if (!authHeader?.startsWith('Bearer ')) {
      console.warn('[create-volunteer-and-signup] auth:missing-header', { requestId })
      return new Response(
        JSON.stringify({ error: 'Missing or invalid Authorization header' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)
    const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim()
    const tokenPayload = decodeJwtPayload(accessToken)
    console.log('[create-volunteer-and-signup] auth:token-received', {
      requestId,
      tokenSub: tokenPayload?.sub ?? null,
      tokenExp: tokenPayload?.exp ?? null,
      tokenRole: tokenPayload?.role ?? null,
    })

    const {
      data: { user: authUser },
      error: authError,
    } = await supabaseAdmin.auth.getUser(accessToken)

    if (authError || !authUser?.id) {
      console.warn('[create-volunteer-and-signup] auth:get-user-failed', {
        requestId,
        authError: authError?.message ?? null,
        tokenSub: tokenPayload?.sub ?? null,
        tokenExp: tokenPayload?.exp ?? null,
      })
      return new Response(
        JSON.stringify({ error: 'Invalid or expired token' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }
    console.log('[create-volunteer-and-signup] auth:get-user-ok', {
      requestId,
      authUserId: authUser.id,
      authEmail: authUser.email ?? null,
    })

    const body = await req.json()
    const {
      role_id,
      email,
      first_name,
      last_name,
      phone,
      team_club_affiliation_id,
    } = body
    console.log('[create-volunteer-and-signup] request:body', {
      requestId,
      role_id: role_id ?? null,
      email: email?.trim()?.toLowerCase?.() ?? null,
      first_name: first_name?.trim?.() ?? null,
      last_name: last_name?.trim?.() ?? null,
      has_phone: !!phone,
      team_club_affiliation_id: team_club_affiliation_id ?? null,
    })

    if (!email?.trim() || !first_name?.trim() || !last_name?.trim()) {
      console.warn('[create-volunteer-and-signup] validation:missing-required-fields', { requestId })
      return new Response(
        JSON.stringify({ error: 'Missing required fields: email, first_name, last_name' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const emailNorm = email.trim().toLowerCase()

    const { data: callerProfile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', authUser.id)
      .single()

    const isAdmin = callerProfile?.role === 'admin'
    console.log('[create-volunteer-and-signup] auth:caller-role', {
      requestId,
      authUserId: authUser.id,
      callerRole: callerProfile?.role ?? null,
      isAdmin,
    })

    if (role_id) {
      const { data: roleRow, error: roleError } = await supabaseAdmin
        .from('volunteer_roles')
        .select('id, name, positions_total, leader_id, domain_id')
        .eq('id', role_id)
        .single()

      if (roleError || !roleRow) {
        return new Response(
          JSON.stringify({ error: 'Shift not found' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const isLeaderOfRole = roleRow.leader_id === authUser.id
      let isLeaderOfDomain = false
      if (!isAdmin && roleRow.domain_id) {
        const { data: domainRow } = await supabaseAdmin
          .from('volunteer_leader_domains')
          .select('leader_id')
          .eq('id', roleRow.domain_id)
          .single()
        isLeaderOfDomain = domainRow?.leader_id === authUser.id
      }

      if (!isAdmin && !isLeaderOfRole && !isLeaderOfDomain) {
        return new Response(
          JSON.stringify({ error: 'You are not allowed to add volunteers to this role' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    } else {
      if (!isAdmin) {
        return new Response(
          JSON.stringify({ error: 'Only admins can create a volunteer without assigning a role' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }

    let volunteerId: string

    const { data: existingProfile } = await supabaseAdmin
      .from('profiles')
      .select('id, first_name, last_name, phone, team_club_affiliation_id, role')
      .ilike('email', emailNorm)
      .maybeSingle()

    if (existingProfile) {
      if (existingProfile.role === 'admin' || existingProfile.role === 'volunteer_leader') {
        const roleLabel = existingProfile.role === 'admin' ? 'admin' : 'volunteer leader'
        return new Response(
          JSON.stringify({
            error: `This email already belongs to an existing ${roleLabel} account. Use that existing account instead of creating a new volunteer.`
          }),
          { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      volunteerId = existingProfile.id
      const updates: Record<string, unknown> = {}
      if (!existingProfile.first_name && first_name) updates.first_name = first_name.trim()
      if (!existingProfile.last_name && last_name) updates.last_name = last_name.trim()
      if (phone !== undefined && phone !== existingProfile.phone) updates.phone = phone?.trim() || null
      if (!existingProfile.role) updates.role = 'volunteer'
      if (team_club_affiliation_id != null && existingProfile.team_club_affiliation_id !== team_club_affiliation_id) {
        updates.team_club_affiliation_id = team_club_affiliation_id || null
      }
      if (Object.keys(updates).length > 0) {
        await supabaseAdmin
          .from('profiles')
          .update(updates)
          .eq('id', volunteerId)
      }
    } else {
      const password = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '')
      const createRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${supabaseServiceKey}`,
          'apikey': supabaseServiceKey,
        },
        body: JSON.stringify({
          email: emailNorm,
          password,
          email_confirm: true,
          user_metadata: {
            first_name: first_name.trim(),
            last_name: last_name.trim(),
            team_club_affiliation_id: team_club_affiliation_id || null,
          },
        }),
      })
      if (!createRes.ok) {
        const err = await createRes.text()
        console.error('Create user error:', err)
        return new Response(
          JSON.stringify({ error: 'Failed to create user', details: err }),
          { status: createRes.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      const createData = await createRes.json()
      volunteerId = createData.id

      for (let i = 0; i < 20; i++) {
        const { data: p } = await supabaseAdmin
          .from('profiles')
          .select('id')
          .eq('id', volunteerId)
          .maybeSingle()
        if (p) break
        await new Promise((r) => setTimeout(r, 250))
      }

      const { error: profileUpsertError } = await supabaseAdmin.from('profiles').upsert({
        id: volunteerId,
        email: emailNorm,
        first_name: first_name.trim(),
        last_name: last_name.trim(),
        phone: phone?.trim() || null,
        role: 'volunteer',
        team_club_affiliation_id: team_club_affiliation_id || null,
      })

      if (profileUpsertError) {
        console.error('Profile upsert error:', profileUpsertError)
        return new Response(
          JSON.stringify({ error: 'Failed to create profile', details: profileUpsertError.message }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }

    let roleRow: { id: string; name: string; positions_total?: number } | null = null
    if (role_id) {
      const { data: roleRowData } = await supabaseAdmin
        .from('volunteer_roles')
        .select('id, name, positions_total')
        .eq('id', role_id)
        .single()
      roleRow = roleRowData

      const { data: existingSignup, error: signupLookupError } = await supabaseAdmin
        .from('signups')
        .select('id, status')
        .eq('volunteer_id', volunteerId)
        .eq('role_id', role_id)
        .maybeSingle()

      if (signupLookupError) {
        return new Response(
          JSON.stringify({ error: 'Failed to check signup', details: signupLookupError.message }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      if (existingSignup) {
        if (existingSignup.status === 'cancelled') {
          const { error: reactivationError } = await supabaseAdmin
            .from('signups')
            .update({
              status: 'confirmed',
              phone: phone?.trim() || null,
              waiver_signed: false,
            })
            .eq('id', existingSignup.id)
          if (reactivationError) {
            return new Response(
              // The database still calls a shift a role.
              JSON.stringify({ error: reactivationError.message.replace('This role is', 'This shift is') }),
              { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            )
          }
        } else {
          return new Response(
            JSON.stringify({ error: 'This volunteer is already signed up for this shift.' }),
            { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }
      } else {
        const { error: signupInsertError } = await supabaseAdmin.from('signups').insert({
          role_id,
          volunteer_id: volunteerId,
          status: 'confirmed',
          phone: phone?.trim() || null,
          waiver_signed: false,
        })
        if (signupInsertError) {
          return new Response(
            JSON.stringify({ error: 'Failed to create signup', details: signupInsertError.message }),
            { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }
    }

    const roleName = roleRow?.name ?? 'Unknown role'
    const rolePositionsTotal = Number(roleRow?.positions_total) || 0
    const volunteerName = [first_name, last_name].filter(Boolean).join(' ').trim() || email
    const slackToken = Deno.env.get('SLACK_BOT_TOKEN')
    const slackChannel = Deno.env.get('SLACK_SIGNUP_CHANNEL_ID')
    if (role_id && slackToken && slackChannel) {
      try {
        const { count: roleSignups } = await supabaseAdmin
          .from('signups')
          .select('*', { count: 'exact', head: true })
          .eq('role_id', role_id)
          .eq('status', 'confirmed')
        const { count: totalSignups } = await supabaseAdmin
          .from('signups')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'confirmed')
        const { data: totalPositionsRows } = await supabaseAdmin
          .from('volunteer_roles')
          .select('positions_total')
        const totalPositions = (totalPositionsRows ?? []).reduce((sum, r) => sum + (Number(r.positions_total) || 0), 0)
        const roleFilled = `${roleSignups ?? 0}/${rolePositionsTotal || 1} of ${roleName} filled`
        const allFilled = `${totalSignups ?? 0}/${totalPositions || 1} volunteer spots filled!`
        const text = `:raising_hand: New volunteer signup: *${volunteerName}* (${email}) signed up for *${roleName}*.\n\n${roleFilled}\n${allFilled}`
        const slackRes = await fetch('https://slack.com/api/chat.postMessage', {
          signal: AbortSignal.timeout(5000),
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${slackToken}`,
          },
          body: JSON.stringify({ channel: slackChannel, text }),
        })
        const outcome = await slackRes.json().catch(() => null)
        if (!slackRes.ok || outcome?.ok !== true) {
          console.error('Signup Slack notification rejected', { status: slackRes.status, roleId: role_id })
        }
      } catch {
        console.error('Signup Slack notification failed', { roleId: role_id })
      }
    }

    return new Response(
      JSON.stringify({ volunteerId }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err) {
    console.error('create-volunteer-and-signup error:', err)
    return new Response(
      JSON.stringify({ error: err?.message || 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
