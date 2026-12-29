import { handle } from '../../supabase/functions/request-event-setup/handler.ts'

const sample = { name: 'Test', event: 'Example race', date: '2027-04-17', spots: '20',
  email: 'test@example.invalid', requestId: crypto.randomUUID(), website: '' }
function request(data = {}, origin = 'https://volunteer.berkeleyomnium.com') {
  return new Request('https://example.invalid', { method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...sample, ...data }) })
}

Deno.test('rejects malformed or cross-origin requests before sending', async () => {
  const never = () => { throw Error('unexpected delivery') }
  for (const fields of [{ date: '2027-02-30' }, { spots: 0 }, { email: 'bad' }, { name: 'a\nb' }, { website: 'bot' }]) {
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
