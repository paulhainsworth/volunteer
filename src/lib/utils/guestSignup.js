const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function firstGuestIssue(f) {
  if (!f.first_name?.trim()) return ['first', 'Enter a first name.'];
  if (!f.last_name?.trim()) return ['last', 'Enter a last name.'];
  const email = f.email?.trim() || '';
  if (!email) return ['email', 'Enter an email address.'];
  if (!EMAIL_RE.test(email)) return ['email', 'Enter an email address like name@example.com.'];
  if (!f.emergency_contact_name?.trim()) return ['emergency-name', 'Enter an emergency contact name.'];
  if (!f.emergency_contact_phone?.trim()) return ['emergency-phone', 'Enter an emergency contact phone.'];
  if (!f.team_club_affiliation_id?.trim()) return ['affiliation', 'Select a team or club.'];
  return null;
}

export function focusIssue(id) {
  const field = document.getElementById(id);
  field?.focus({ preventScroll: true });
  field?.scrollIntoView({ block: 'center', behavior: 'instant' });
}
