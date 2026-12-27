import { formatRoleScheduleDate, formatTimeRange } from './utils/timeDisplay';

// Codes like {volunteer_name} that Communications fills in before an email goes out.

/** The same for everyone on a shift, so they need one chosen shift. */
export const SHIFT_FIELDS = ['role_name', 'date', 'time', 'location'];
const LINK_FIELDS = ['magic_link', 'magic_link_word'];
const PERSONAL_FIELDS = ['volunteer_name', ...LINK_FIELDS];
const CODE = /\{(\w+)\}/g;

const codesIn = (text) => [...text.matchAll(CODE)].map((match) => match[1]);

export function shiftValues(shift) {
  if (!shift) return {};
  return {
    role_name: shift.name,
    date: formatRoleScheduleDate(shift, 'long'),
    time: formatTimeRange(shift),
    location: shift.location?.trim() || undefined,
  };
}

/** Fills every code it has a value for, in one pass, so a value is never read as a code. */
export function fillFields(text, values) {
  return text.replace(CODE, (code, field) => values[field] ?? code);
}

/** Whether the message differs per person, so it can't go out as one blind-copied email. */
export function isPersonal(text) {
  return codesIn(text).some((field) => PERSONAL_FIELDS.includes(field));
}

/** Why this message can't be sent as written, or an empty string. */
export function messageProblem(subject, body, shift) {
  const fields = [...codesIn(subject), ...codesIn(body)];
  const unknown = fields.find((field) => !SHIFT_FIELDS.includes(field) && !PERSONAL_FIELDS.includes(field));
  if (unknown) return `{${unknown}} isn’t a code we can fill in. Remove it, or use the Insert buttons.`;
  if (codesIn(subject).some((field) => LINK_FIELDS.includes(field))) return 'A sign-in link only works in the message, not in the subject.';
  const shiftField = fields.find((field) => SHIFT_FIELDS.includes(field));
  if (shiftField && !shift) return `To use {${shiftField}}, choose “Volunteers for specific shift” and pick the shift. Otherwise remove it.`;
  if (fields.includes('location') && !shiftValues(shift).location) return 'This shift has no location. Add one on the Shifts page, or remove {location}.';
  return '';
}
