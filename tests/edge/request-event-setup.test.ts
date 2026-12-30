import { handle } from '../../supabase/functions/request-event-setup/handler.ts'

const sample = { name: 'Test', event: 'Example race', date: '2027-04-17', spots: '20',
  email: 'test@example.invalid', requestId: crypto.randomUUID(), website: '' }
function request(data = {}, origin = 'https://volunteer.berkeleyomnium.com') {
  return new Request('https://example.invalid', { method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...sample, ...data }) })
}

Deno.test('rejects malformed or cross-origin requests before sending', async () => {
  const never = () => { throw Error('unexpected delivery') }
  for (const fields of [{ reminders: 'on' }, { date: '2027-02-30' }, { spots: 0 }, { email: 'bad' }, { name: 'a\nb' }, { website: 'bot' }]) {
    if ((await handle(request(fields), 'fake', never)).status !== 400) throw Error('invalid input accepted')
  }
  if ((await handle(request({}, 'https://example.invalid'), 'fake', never)).status !== 403) throw Error('origin')
  if ((await handle(request(), undefined, never)).status !== 503) throw Error('missing key')
})

Deno.test('sends only to the club and keeps the same retry key after provider failure', async () => {
  const deliveries: RequestInit[] = []
  const send = async (_url: unknown, options?: RequestInit) => {
    deliveries.push(options!)
    return deliveries.length === 1 ? new Response(null, { status: 500 }) : Response.json({ id: 'test' })
  }
  for (const status of [502, 200]) {
    const result = await handle(request({ to: 'other@example.invalid' }), 'fake', send)
    if (result.status !== status) throw Error('incorrect result')
  }
  for (const delivery of deliveries) {
    if (JSON.parse(String(delivery.body)).to.join() !== 'berkeleyomnium@gmail.com') throw Error('recipient')
    if (new Headers(delivery.headers).get('Idempotency-Key') !== 'setup/' + sample.requestId) throw Error('retry')
  }
})

Deno.test('planning estimates accept blanks or ordered ranges and count only accepted messages', async () => {
  const receipts: string[] = []
  const record = async (id: string) => { receipts.push(id) }
  const send = async () => Response.json({ id: 'accepted' })
  for (const spots of ['', '30-60']) {
    if ((await handle(request({ date: '', spots }), 'fake', send, record)).status !== 200) throw Error('planning request')
  }
  for (const spots of ['0', '40-20', '1-2-3', '1e4', '1\n']) {
    if ((await handle(request({ spots }), 'fake', send, record)).status !== 400) throw Error('invalid range')
  }
  await handle(request(), 'fake', async () => new Response(null, { status: 502 }), record)
  if (receipts.join() !== [sample.requestId, sample.requestId].join()) throw Error('receipt mismatch')
})

Deno.test('normalizes common estimate formats before emailing', async () => {
  for (const [spots, expected] of [['20–40', '20-40'], ['20 - 40', '20-40'], ['1,000', '1000'], ['1,000 — 2,000', '1000-2000']]) {
    const response = await handle(request({ spots }), 'fake', async (_url, options) => {
      const message = JSON.parse(String(options?.body))
      if (!message.text.includes('Estimated spots: ' + expected)) throw Error('estimate')
      return Response.json({ id: 'accepted' })
    })
    if (response.status !== 200) throw Error('estimate rejected')
  }
  for (const spots of ['1,00', '20–10', '100,000', '10,000-1,000', '1 2']) {
    if ((await handle(request({ spots }), 'fake', () => { throw Error('unexpected delivery') })).status !== 400) throw Error('invalid estimate')
  }
})

Deno.test('only explicit reminder requests appear in the club email', async () => {
  // Use a fresh worker counter so the delivery cases don't exhaust the burst limit.
  const { handle: sendInquiry } = await import('../../supabase/functions/request-event-setup/handler.ts?reminders')
  for (const reminders of [true, false, undefined]) {
    let text = ''
    const response = await sendInquiry(request({ reminders }), 'fake', async (_, options) => {
      text = JSON.parse(String(options?.body)).text
      return Response.json({ id: 'fixture' })
    })
    if (response.status !== 200 || text.includes('seven days and one day') !== Boolean(reminders))
      throw Error('incorrect reminder request')
  }
})
