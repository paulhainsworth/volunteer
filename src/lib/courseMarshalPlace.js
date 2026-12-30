import { defaultMeetingPoints, raceEventDay } from './raceDays.js';

/** The short name for road race registration, shared by the marshal and registration cards. */
export const EAST_LOT_LABEL = 'Orinda BART East Lot';

// Published registration places and course maps for course marshals.
// Road race: BikeReg and the Berkeley Bicycle Club list registration at the
// Orinda BART East Lot, 11 Camino Pablo, Orinda, CA 94563, and the Three Bears
// course at the Strava route below.
// Criterium: the same notes list registration on McGee Avenue at Hearst Avenue,
// beside Ohlone Park, and the criterium course at the Strava route below.
const PLACES = {
  bhrr: {
    id: 'bhrr',
    race: 'Berkeley Hills Road Race',
    meetup: 'the Orinda BART East Lot',
    label: EAST_LOT_LABEL,
    address: '11 Camino Pablo, Orinda, CA 94563',
    meetupNote: 'Meet at road race registration: the Orinda BART East Lot, on the northeast side of the parking lot by the registration table.',
    meetupMap: 'https://maps.app.goo.gl/oexoVpaesLaGpGRn6',
    meetupMapLabel: 'Map of the East Lot',
    courseNote: 'The course is the Three Bears loop. Marshals stand along that loop.',
    courseMap: 'https://www.strava.com/routes/2927070857541963972',
    courseMapLabel: 'Map of the road race course',
  },
  bsc: {
    id: 'bsc',
    race: 'Berkeley Streets Criterium',
    meetup: 'McGee Avenue at Hearst Avenue',
    address: 'McGee Avenue at Hearst Avenue, Berkeley, CA 94703',
    meetupNote: 'Meet at criterium registration on McGee Avenue at Hearst Avenue, on the inside of the course beside Ohlone Park.',
    meetupMap: 'https://maps.app.goo.gl/8tnfZMMCJYxPRyQE9',
    meetupMapLabel: 'Map of criterium registration',
    courseNote: 'The course is the four-corner criterium beside Ohlone Park. Marshals stand along that course.',
    courseMap: 'https://www.strava.com/routes/3190869617122366078',
    courseMapLabel: 'Map of the criterium course',
  },
};

const COURSE_MARSHAL = /\bcourse[\s-]?marshals?\b/i;

/** Both race days, for the shared course marshal job page. */
export const courseMarshalJobPlaces = [PLACES.bhrr, PLACES.bsc];

/**
 * Registration meetup and course map for a course marshal shift.
 * The shift name picks the race when it names one. Otherwise the race day does.
 * Returns null for any other shift, including a course marshal on an unpublished date.
 */
export function courseMarshalPlace(role) {
  const name = role?.name ?? '';
  if (!COURSE_MARSHAL.test(name)) return null;
  const bhrr = /\b(BHRR|Hills Road Race)\b/i.test(name);
  const bsc = /\b(BSC|Streets Criterium|Criterium)\b/i.test(name);
  let race = null;
  if (bhrr && !bsc) race = 'bhrr';
  else if (bsc && !bhrr) race = 'bsc';
  else {
    const day = raceEventDay(role);
    if (day === 'bhrr' || day === 'bsc') race = day;
  }
  return race ? PLACES[race] : null;
}

/**
 * One line for a shift card. The lot name joins the address while the organizers' meeting point
 * is still that place. A meeting point moved somewhere else leaves the address on its own.
 */
export function placeLine(place, meetingPoint = null) {
  if (!place.label) return place.address;
  const street = place.address.split(',')[0].toLowerCase();
  const samePlace = !meetingPoint
    || (meetingPoint.address
      ? meetingPoint.address.toLowerCase().includes(street)
      : meetingPoint.place === defaultMeetingPoints[place.id].place
        || meetingPoint.place.toLowerCase().includes(place.label.toLowerCase()));
  return samePlace ? `${place.label}, ${place.address}` : place.address;
}

/** A road race or criterium course marshal shift with a spot still open. */
export function needsMarshals(role) {
  const open = (Number(role?.positions_total) || 0) - (Number(role?.positions_filled) || 0);
  return open > 0 && courseMarshalPlace(role) !== null;
}

/** A road race course marshal shift with a spot still open. */
export function needsRoadRaceMarshals(role) {
  return needsMarshals(role) && courseMarshalPlace(role).id === 'bhrr';
}

/** Sorts those shifts first, road race before criterium. The races need more marshals than any other volunteers. */
export function compareMarshalNeed(a, b) {
  const need = (role) => Number(needsMarshals(role)) + Number(needsRoadRaceMarshals(role));
  return need(b) - need(a);
}
