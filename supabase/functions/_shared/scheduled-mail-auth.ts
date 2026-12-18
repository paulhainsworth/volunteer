import { timingSafeEqual } from 'node:crypto'

const encoder = new TextEncoder()

export function hasSchedulerCredential(headers: Headers, credential: string | undefined): boolean {
  const token = headers.get('authorization')?.match(/^Bearer[ \t]+(\S+)$/i)?.[1]
  if (!token || !credential) return false

  const supplied = encoder.encode(token)
  const expected = encoder.encode(credential)
  return supplied.byteLength === expected.byteLength && timingSafeEqual(supplied, expected)
}
