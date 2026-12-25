import { escapeHtml } from './utils/escapeHtml';
// Berkeley Omnium is the first event; its id is fixed by the events migration
// (supabase/migrations/20261210120000_add_events.sql).
export const BERKELEY_OMNIUM_EVENT_ID = 'b0000000-0000-4000-8000-000000000001';

// A short event name for links: lowercase letters, numbers and single dashes, at most 63
// characters, matching the events.slug check in the database.
export function eventSlug(name) {
  return String(name ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/g, '');
}

// The email an administrator can send when they make someone an Event Owner.
export function ownerInviteEmail({ eventName, firstName, loginUrl }) {
  const event = escapeHtml(eventName);
  const url = escapeHtml(loginUrl);
  return {
    subject: `You're an owner of ${eventName} on the Volunteer Hub`,
    html: `
      <p>Hi ${escapeHtml(firstName || 'there')},</p>
      <p>You've been made an owner of <strong>${event}</strong> on the Volunteer Hub. Owners set up the event's shifts, teams and waiver, and see who signs up.</p>
      <p>To get started, visit <a href="${url}">${url}</a> and sign in with this email address. We'll email you a sign-in link; no password needed.</p>
      <p>If you weren't expecting this, reply to this email and we'll remove you.</p>
    `,
  };
}

/** Whether a shift is Berkeley Omnium's own, so its race days, meeting points and job guides apply. */
export function isOmniumShift(role) {
  return (role?.event_id ?? BERKELEY_OMNIUM_EVENT_ID) === BERKELEY_OMNIUM_EVENT_ID;
}
