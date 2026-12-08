// Berkeley Hills Road Race registration meets at the Orinda BART East Lot.
// BikeReg publishes that lot, on the northeast side of the parking lot by the
// registration table. The street address and trips come from the BART Legacy API.
// BART prints this key in its public examples, and the API allows browser calls.
import { raceEventDay } from './raceDays';

export const BART_KEY = 'MW9S-E7SL-26DU-VV8V';
export const ORINDA_ABBR = 'ORIN';
export const BHRR_REGISTRATION_MAP = 'https://maps.app.goo.gl/oexoVpaesLaGpGRn6';

const API = 'https://api.bart.gov/api';
const DAY_MS = 86400000;
// BART schedules cover about ten days back and eight weeks ahead.
const WINDOW_PAST_DAYS = 10;
const WINDOW_FUTURE_DAYS = 56;

/** A road-race registration shift. Sunday criterium registration is a different place. */
export function isBhrrRegistration(role) {
  const name = role?.name ?? '';
  if (!/\bregistration\b/i.test(name)) return false;
  const hills = /\b(BHRR|Hills Road Race)\b/i.test(name);
  const criterium = /\b(BSC|Criterium)\b/i.test(name);
  if (criterium && !hills) return false;
  if (hills) return true;
  return raceEventDay(role) === 'bhrr';
}

export function formatStationAddress(station) {
  if (!station?.address || !station.city) return '';
  const region = [station.state, station.zipcode].filter(Boolean).join(' ');
  return region ? `${station.address}, ${station.city}, ${region}` : `${station.address}, ${station.city}`;
}

/** "08:00:00" becomes the BART time parameter "8:00+am". */
export function bartClock(time) {
  const match = String(time || '').match(/(\d{1,2}):(\d{2})/);
  if (!match) return '6:30+am';
  let hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? 'pm' : 'am';
  hour = hour % 12 || 12;
  return `${hour}:${minute}+${suffix}`;
}

export function minutesOfDay(value) {
  const text = String(value || '');
  const ampm = text.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (ampm) {
    let hour = Number(ampm[1]) % 12;
    if (/pm/i.test(ampm[3])) hour += 12;
    return hour * 60 + Number(ampm[2]);
  }
  const plain = text.match(/(\d{1,2}):(\d{2})/);
  if (!plain) return null;
  return Number(plain[1]) * 60 + Number(plain[2]);
}

function utcDay(iso) {
  return Date.parse(`${iso}T12:00:00Z`);
}

function isoFromMs(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function nextWeekday(todayMs, weekday, max) {
  for (let i = 0; i <= WINDOW_FUTURE_DAYS; i += 1) {
    const day = todayMs + i * DAY_MS;
    if (day > max) break;
    if (new Date(day).getUTCDay() === weekday) return isoFromMs(day);
  }
  return isoFromMs(todayMs);
}

/**
 * The date to ask BART for. Race day is used when it falls in BART's window.
 * Otherwise the same weekday inside the window, marked typical.
 * preferWeekday (0–6) applies when the shift has no date.
 */
export function scheduleFor(eventDate, todayIso, preferWeekday = null) {
  const today = String(todayIso).slice(0, 10);
  const todayMs = utcDay(today);
  const min = todayMs - WINDOW_PAST_DAYS * DAY_MS;
  const max = todayMs + WINDOW_FUTURE_DAYS * DAY_MS;
  const event = eventDate ? String(eventDate).slice(0, 10) : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(event)) {
    const eventMs = utcDay(event);
    if (eventMs >= min && eventMs <= max) return { date: event, typical: false, event };
    return { date: nextWeekday(todayMs, new Date(eventMs).getUTCDay(), max), typical: true, event };
  }
  const weekday = preferWeekday == null ? new Date(todayMs).getUTCDay() : preferWeekday;
  return { date: nextWeekday(todayMs, weekday, max), typical: true, event: '' };
}

export function bartDate(iso) {
  const [year, month, day] = iso.split('-');
  return `${month}/${day}/${year}`;
}

export function weekdayName(iso) {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })
    .format(new Date(`${iso}T12:00:00Z`));
}

export function longDate(iso) {
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${iso}T12:00:00Z`));
}

export function pacificToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now);
}

function asList(value) {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

export function parseTrips(payload) {
  const trips = asList(payload?.root?.schedule?.request?.trip);
  return trips.map((trip) => ({
    depart: trip['@origTimeMin'] || '',
    arrive: trip['@destTimeMin'] || '',
    minutes: trip['@tripTime'] || '',
    legs: asList(trip.leg).map((leg) => ({
      origin: leg['@origin'] || '',
      destination: leg['@destination'] || '',
      depart: leg['@origTimeMin'] || '',
      arrive: leg['@destTimeMin'] || '',
      head: leg['@trainHeadStation'] || '',
      bikes: leg['@bikeflag'] === '1',
    })),
  }));
}

async function bartGet(path, params) {
  const url = new URL(`${API}/${path}`);
  url.searchParams.set('json', 'y');
  url.searchParams.set('key', BART_KEY);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetch(url);
  if (!response.ok) throw new Error(`BART ${response.status}`);
  return response.json();
}

let orindaPromise;
export function loadOrindaStation() {
  if (!orindaPromise) {
    orindaPromise = bartGet('stn.aspx', { cmd: 'stninfo', orig: ORINDA_ABBR })
      .then((payload) => {
        const stations = asList(payload?.root?.stations?.station);
        return stations.find((station) => station.abbr === ORINDA_ABBR) || stations[0] || null;
      })
      .catch((error) => {
        orindaPromise = null;
        throw error;
      });
  }
  return orindaPromise;
}

let stationsPromise;
export function loadStations() {
  if (!stationsPromise) {
    stationsPromise = bartGet('stn.aspx', { cmd: 'stns' })
      .then((payload) => asList(payload?.root?.stations?.station)
        .filter((station) => station.abbr && station.abbr !== ORINDA_ABBR)
        .map((station) => ({ abbr: station.abbr, name: station.name }))
        .sort((a, b) => a.name.localeCompare(b.name)))
      .catch((error) => {
        stationsPromise = null;
        throw error;
      });
  }
  return stationsPromise;
}

/** A trip that arrives at Orinda by the shift start, plus the next one. */
export async function loadTrip({ origin, eventDate, startTime, today, preferWeekday = null }) {
  const schedule = scheduleFor(eventDate, today, preferWeekday);
  const payload = await bartGet('sched.aspx', {
    cmd: 'arrive',
    orig: origin,
    dest: ORINDA_ABBR,
    date: bartDate(schedule.date),
    time: bartClock(startTime),
    b: 1,
    a: 1,
  });
  return { ...schedule, trips: parseTrips(payload) };
}
