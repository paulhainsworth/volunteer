/** Who still has to sign the current waiver. The dashboard count and the reminder email both use this. */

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

// The database checks each confirmed signup against its event date (or today when the role has none).
// Past shifts use today, matching the standalone waiver page the reminder link opens.
function hasSignedCurrentWaiver(volunteer, waiverVersion) {
  const today = localIsoDate();
  return (volunteer.signups || [])
    .filter((signup) => signup.status === 'confirmed')
    .every((signup) => {
      const eventDate = signup.role?.event_date;
      return hasApplicableWaiver(volunteer, waiverVersion, eventDate && eventDate > today ? eventDate : today);
    });
}

/** Volunteers with a confirmed shift whose waiver is missing, out of date or doesn't cover it. */
export function volunteersNeedingWaiver(volunteers, waiverVersion) {
  return volunteers.filter((volunteer) => hasConfirmedSignup(volunteer) && !hasSignedCurrentWaiver(volunteer, waiverVersion));
}
