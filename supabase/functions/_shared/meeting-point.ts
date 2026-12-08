// Race-day check-in for volunteer emails. Mirrors raceDatesByYear and registrationPlaceByRace in
// src/lib/raceDays.js (Edge Functions cannot import from src); tests/edge/meeting-point.test.ts keeps them equal.
export const meetingPointByDate: Record<string, string> = {
  '2026-04-18': 'Registration, Orinda BART parking lot',
  '2026-04-19': 'Registration, Ohlone Park at McGee',
  '2027-04-17': 'Registration, Orinda BART parking lot',
  '2027-04-18': 'Registration, Ohlone Park at McGee',
}

export function meetingPointFor(date: string | null | undefined) {
  return date ? meetingPointByDate[date.slice(0, 10)] ?? null : null
}
