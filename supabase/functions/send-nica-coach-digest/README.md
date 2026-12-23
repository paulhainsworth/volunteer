# send-nica-coach-digest

Sends a daily email to each active [NICA coach](https://www.berkeleyomnium.com/#/admin/volunteers) (rows in `public.nica_coaches` with `email_end_date >= today` in Pacific).

- **When:** Intended to run at **8:00 a.m. Pacific** once per calendar day.
- **Auth:** Call with `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>`, using the key configured on the target project.
- **Scheduled delivery:** Requests for the same Supabase project, coach, and Pacific date share a [Resend idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys). Resend keeps the key for 24 hours. After Resend accepts the request, the function records the send in `nica_coach_digest_runs`.
- **Payload:** `POST` body `{ "force": true }` skips the 8am Pacific hour check (for manual testing). `{ "force": true }` also re-sends even if a row already exists for today (still useful only with care).

## Deploy

```bash
supabase secrets set RESEND_API_KEY=...
supabase functions deploy send-nica-coach-digest --no-verify-jwt
```

Requires `RESEND_API_KEY` and existing Resend domain setup (same as other notification functions).

## Schedule (8am Pacific)

The GitHub workflow runs at 15:05 and 16:05 UTC, so one run is 8:05 a.m. Pacific in each daylight-saving season. The function no-ops outside the 8am Pacific hour unless `force` is true. Supabase [scheduled triggers](https://supabase.com/docs/guides/functions/schedule-functions) or the database cron script can `POST` this URL with the project's service-role key instead.

Example curl (replace project ref and key):

```bash
curl -sS -X POST \
  'https://<PROJECT_REF>.supabase.co/functions/v1/send-nica-coach-digest' \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{}'
```

## Database

Apply migration `20260411120000_nica_coaches.sql` (creates `nica_coaches` and `nica_coach_digest_runs`).

## Check scheduled delivery

The GitHub Actions job displays the sent count or skip status. If the function reports delivery or configuration errors, the check fails and prints only the failure count. The repository owner should review failed runs and confirm which organizer monitors them. The freshness check fails when scheduled runs are more than 30 hours apart, which is a missed day on this twice-daily schedule.

If Resend returns HTTP 409 during a scheduled run, check whether another run recorded the send. Resend can return 409 while another request is in flight or when the roster changed after it already accepted a request for that day. Confirm delivery before using a manual resend.
