import { handle } from './handler.ts'

async function record(id: string) {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!key) throw new Error()
  const receipt = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/setup_receipts', {
    method: 'POST',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
      Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ request_id: id }),
    signal: AbortSignal.timeout(2500),
  })
  if (!receipt.ok) throw new Error()
}

Deno.serve(req => handle(req, Deno.env.get('RESEND_API_KEY'), fetch, record))
