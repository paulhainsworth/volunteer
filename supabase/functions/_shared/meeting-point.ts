// Race-day check-in for volunteer emails. Leaders and admins edit the place and address in
// race_meeting_points; the race dates mirror raceDatesByYear in src/lib/raceDays.js, and
// tests/edge/meeting-point.test.ts keeps the dates and the defaults equal to the site's.
export type MeetingPoint = { place: string; address: string }
export type MeetingPoints = Record<'bhrr' | 'bsc', MeetingPoint>

export const raceByDate: Record<string, 'bhrr' | 'bsc'> = {
  '2026-04-18': 'bhrr',
  '2026-04-19': 'bsc',
  '2027-04-17': 'bhrr',
  '2027-04-18': 'bsc',
}

export const defaultMeetingPoints: MeetingPoints = {
  bhrr: { place: 'Registration, Orinda BART parking lot', address: '' },
  bsc: { place: 'Registration, Ohlone Park at McGee', address: '' },
}

type Reader = { from: (table: string) => { select: (columns: string) => PromiseLike<{ data: unknown; error: unknown }> } }

/** The edited meeting points, or the defaults when they cannot be read. */
export async function readMeetingPoints(client: Reader): Promise<MeetingPoints> {
  try {
    const { data, error } = await client.from('race_meeting_points').select('race, place, address')
    if (error || !Array.isArray(data)) return defaultMeetingPoints
    const points = { ...defaultMeetingPoints }
    for (const row of data as Array<{ race: string; place: string; address: string | null }>) {
      if (row.race === 'bhrr' || row.race === 'bsc') points[row.race] = { place: row.place, address: row.address || '' }
    }
    return points
  } catch {
    return defaultMeetingPoints
  }
}

/** "place, address" for a race-day date, or null for other dates. */
export function meetingPointFor(date: string | null | undefined, points: MeetingPoints = defaultMeetingPoints) {
  const race = date ? raceByDate[date.slice(0, 10)] : undefined
  const point = race ? points[race] : undefined
  if (!point) return null
  return point.address && !point.place.toLowerCase().includes(point.address.toLowerCase())
    ? `${point.place}, ${point.address}`
    : point.place
}
