import { staffingEstimate } from '../_shared/staffingEstimate.ts'
import { OMNIUM_SITE, SENDER_ADDRESS } from '../_shared/mail-brand.ts'

const headers = {
  'Access-Control-Allow-Origin': OMNIUM_SITE,
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const response = (status: number) => Response.json({ accepted: status === 200 }, { status, headers })
const line = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max && !/[\x00-\x1f\x7f]/.test(value) && value.trim().length > 0

// Limit bursts per warm worker. The recipient and subject never come from the request.
let windowStart = 0
let attempts = 0
export async function handle(req: Request, key: string | undefined, send = fetch, record?: (id: string) => Promise<void>) {
  if (req.headers.get('origin') !== OMNIUM_SITE) return response(403)
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return response(405)
  if (!req.headers.get('content-type')?.startsWith('application/json')) return response(415)
  if (Number(req.headers.get('content-length')) > 4096) return response(413)
  const body = await req.json().catch(() => null)
  if (!body || body.website !== '') return response(400)
  const { name, event, email, date, requestId } = body
  const spots = staffingEstimate(body.spots)
  if (!line(name, 80) || !line(event, 120) || !line(email, 254) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof date !== 'string' || (date !== '' && (!/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) ||
      spots === null || (body.reminders !== undefined && typeof body.reminders !== 'boolean') ||
      typeof requestId !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)) return response(400)
  if (!key) return response(503)
  if (Date.now() - windowStart >= 60000) {
    attempts = 0
    windowStart = Date.now()
  }
  if (++attempts > 10) return response(429)
  try {
    const result = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': 'setup/' + requestId },
      body: JSON.stringify({
        from: SENDER_ADDRESS,
        to: ['berkeleyomnium@gmail.com'],
        subject: 'Volunteer hub setup request',
        text: ['Club or event: ' + event, 'Event date: ' + (date || 'Still planning'), 'Estimated spots: ' + (spots || 'Still planning'),
          ...(body.reminders ? ['Please help set up volunteer reminders seven days and one day before each dated shift.'] : []),
          'Contact: ' + name, 'Email: ' + email].join('\n'),
      }),
      signal: AbortSignal.timeout(10000),
    })
    if (!result.ok || !(await result.json()).id) return response(502)
    // An accounting failure must never invite a duplicate email.
    try {
      await record?.(requestId)
    } catch {
      console.error('Setup receipt could not be recorded')
    }
    return response(200)
  } catch {
    return response(502)
  }
}

