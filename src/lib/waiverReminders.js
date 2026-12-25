/** Who still has to sign the current waiver. The dashboard, the Users page and the reminder email all use this. */

function localIsoDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function hasConfirmedSignup(volunteer) {
  return (volunteer?.signups || []).some((signup) => signup.status === 'confirmed');
}

// Mirrors public.has_applicable_waiver: an adult declaration covers events on or after its assessment date.
function hasApplicableWaiver(volunteer, waiverVersion, assessmentDate) {
  return (volunteer.waivers || []).some((waiver) =>
    waiver.waiver_version === waiverVersion && waiver.age_assessment_date && (
      (waiver.declared_minor === true && waiver.parent_signed_at) ||
      (waiver.declared_minor === false && waiver.age_assessment_date <= assessmentDate)
    )
  );
}

/**
 * Whether the volunteer's waiver is current and covers their confirmed shifts.
 * The database checks each confirmed signup against its event date (or today when the role has none).
 * Past shifts and volunteers without a shift use today, matching the standalone waiver page the reminder link opens.
 */
export function hasCurrentWaiver(volunteer, waiverVersion) {
  const today = localIsoDate();
  const dates = (volunteer.signups || [])
    .filter((signup) => signup.status === 'confirmed')
    .map((signup) => signup.role?.event_date)
    .map((date) => (date && date > today ? date : today));
  return (dates.length > 0 ? dates : [today]).every((date) => hasApplicableWaiver(volunteer, waiverVersion, date));
}

/** Volunteers with a confirmed shift whose waiver is missing, out of date or doesn't cover it. */
export function volunteersNeedingWaiver(volunteers, waiverVersion) {
  return volunteers.filter((volunteer) => hasConfirmedSignup(volunteer) && !hasCurrentWaiver(volunteer, waiverVersion));
}
