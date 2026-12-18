type WebsiteMessagesReader = {
  from(table: 'website_messages'): {
    select(columns: 'event_year'): {
      eq(column: 'id', value: 1): { maybeSingle(): PromiseLike<{ data: { event_year?: unknown } | null }> }
    }
  }
}

/** Names the event in mail with the year admins set on Website messages, such as "2027 Berkeley Omnium". */
export function eventNameFor(year: unknown): string {
  return Number.isInteger(year) ? `${year} Berkeley Omnium` : 'Berkeley Omnium'
}

/** Reads the event year; mail still goes out, without a year, if it can't be read. */
export async function readEventName(client: WebsiteMessagesReader): Promise<string> {
  try {
    const { data } = await client.from('website_messages').select('event_year').eq('id', 1).maybeSingle()
    return eventNameFor(data?.event_year)
  } catch {
    return eventNameFor(null)
  }
}
