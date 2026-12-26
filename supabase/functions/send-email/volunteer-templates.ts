import { defaultMeetingPoints, meetingPointFor, type MeetingPoints } from '../_shared/meeting-point.ts';
import { omniumBrand, type MailBrand } from '../_shared/mail-brand.ts';
const htmlEntities: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};

export function isVolunteerNotification(kind: unknown): kind is VolunteerNotification {
  return kind === 'confirmation' || kind === 'guardian_signup' ||
    kind === 'guardian_waiver' || kind === 'cancellation' ||
    kind === 'handoff_invite' || kind === 'handoff_accepted';
}

type VolunteerNotification = 'confirmation' | 'guardian_signup' | 'guardian_waiver' | 'cancellation' |
  'handoff_invite' | 'handoff_accepted';
// Sent by the scheduled send-shift-reminders function, never requested from the browser.
type ScheduledNotification = 'shift_reminder';

type Notice = {
  recipients: string[];
  volunteerName: string | null;
  firstName: string | null;
  guardianName: string | null;
  roleId: string | null;
  roleName: string | null;
  roleDate: string | null;
  roleMonth: string | null;
  roleStart: string | null;
  roleEnd: string | null;
  roleLocation: string | null;
  daysBefore?: number | null;
  leaderName?: string | null;
  leaderEmail?: string | null;
  leaderPhone?: string | null;
  handoffId?: string | null;
  fromName?: string | null;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => htmlEntities[character]);
}

/** Builds the mail for the shift's event. Berkeley Omnium's wording, links and meeting points are the defaults. */
export function buildVolunteerMail(
  kind: VolunteerNotification | ScheduledNotification,
  notice: Notice,
  meetingPoints: MeetingPoints = defaultMeetingPoints,
  brand: MailBrand = omniumBrand(),
) {
  const site = `${brand.siteOrigin}/#`;
  const eventLabel = brand.subjectName;
  const volunteer = notice.volunteerName?.trim() || 'the volunteer';
  const guardianGreeting = escapeHtml(notice.guardianName?.trim() || 'there');
  const roleName = notice.roleName || 'volunteer shift';
  const roleDate = notice.roleDate
    ? new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(notice.roleDate))
    : notice.roleMonth
      ? new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(notice.roleMonth))
      : 'Flexible';
  const roleTime = notice.roleStart && notice.roleEnd
    ? `${notice.roleStart.slice(0, 5)}–${notice.roleEnd.slice(0, 5)}`
    : 'Flexible';
  // Race-day meeting points are Berkeley Omnium's.
  const meetAt = brand.isOmnium ? meetingPointFor(notice.roleDate, meetingPoints) : null;
  const roleInfo = `<ul><li><strong>${escapeHtml(roleName)}</strong></li><li>Date: ${escapeHtml(roleDate)}</li><li>Time: ${escapeHtml(roleTime)}</li>${notice.roleLocation ? `<li>Location: ${escapeHtml(notice.roleLocation)}</li>` : ''}${meetAt ? `<li>Meet at: ${escapeHtml(meetAt)}</li>` : ''}</ul>`;
  const roleLink = `<p><a href="${site}/signup/${encodeURIComponent(notice.roleId || '')}">View shift details</a></p>`;

  let subject: string;
  let html: string;
  switch (kind) {
    case 'confirmation':
      subject = `You're signed up: ${roleName} – ${eventLabel}`;
      html = `<h2>Thanks for volunteering!</h2><p>Hi ${escapeHtml(notice.firstName || 'there')},</p><p>You're signed up for:</p>${roleInfo}${roleLink}`;
      break;
    case 'guardian_signup':
      subject = `Confirmation: You signed the waiver for ${volunteer} – ${eventLabel}`;
      html = `<h2>Parent/Guardian confirmation</h2><p>Hi ${guardianGreeting},</p><p>You signed the waiver on behalf of <strong>${escapeHtml(volunteer)}</strong>.</p>${roleInfo}${roleLink}`;
      break;
    case 'guardian_waiver':
      subject = `Confirmation: You signed the waiver for ${volunteer} – ${eventLabel}`;
      html = `<h2>Parent/Guardian confirmation</h2><p>Hi ${guardianGreeting},</p><p>You signed the waiver on behalf of <strong>${escapeHtml(volunteer)}</strong>.</p><p><a href="${site}/my-signups">Volunteer hub – My shifts</a></p>`;
      break;
    case 'cancellation':
      subject = `Volunteer Cancellation: ${roleName}`;
      html = `<h2>Volunteer Cancellation Notice</h2><p><strong>${escapeHtml(volunteer)}</strong> has cancelled their signup for:</p>${roleInfo}<p>You may want to reach out to find a replacement.</p>`;
      break;
    case 'handoff_invite': {
      const from = notice.fromName?.trim() || 'A volunteer';
      // A fixed subject keeps sender-chosen profile names out of the subject line.
      subject = `A volunteer shift was offered to you: ${roleName} – ${eventLabel}`;
      html = `<h2>Can you take this volunteer shift?</h2><p>Hi,</p><p><strong>${escapeHtml(from)}</strong> can't make this ${escapeHtml(eventLabel)} shift and asked us to offer it to you:</p>${roleInfo}<p><a href="${site}/handoff/${encodeURIComponent(notice.handoffId || '')}">Review and accept the shift</a></p><p>Sign in with this email address to accept. If you'd rather not, ignore this email and the shift stays with ${escapeHtml(from)}.</p>`;
      break;
    }
    case 'handoff_accepted':
      subject = `Shift handed off: ${roleName}`;
      html = `<h2>Volunteer shift handed off</h2><p><strong>${escapeHtml(volunteer)}</strong> has taken over this shift from <strong>${escapeHtml(notice.fromName?.trim() || 'another volunteer')}</strong>:</p>${roleInfo}<p>The roster now lists ${escapeHtml(volunteer)} instead.</p>`;
      break;
    case 'shift_reminder': {
      const when = notice.daysBefore === 1 ? 'tomorrow' : 'in one week';
      subject = `${notice.daysBefore === 1 ? 'Tomorrow' : 'Next week'}: ${roleName} – ${eventLabel}`;
      const leaderContact = [notice.leaderEmail, notice.leaderPhone].filter(Boolean).map((value) => escapeHtml(value as string)).join(' · ');
      const leader = notice.leaderName || notice.leaderEmail
        ? `<p>Your volunteer leader is ${escapeHtml(notice.leaderName || 'available')}${leaderContact ? ` (${leaderContact})` : ''}.</p>`
        : '';
      html = `<h2>See you ${when}!</h2><p>Hi ${escapeHtml(notice.firstName || 'there')},</p><p>This is a reminder that you're volunteering ${when}:</p>${roleInfo}${leader}<p>For what the job involves, read the <a href="${site}/signup/${encodeURIComponent(notice.roleId || '')}">shift description</a>. You're already signed up, so there's no form to fill in.</p><p>Can't make it? Hand the shift to someone or cancel it in <a href="${site}/my-signups">My shifts</a> so your leader isn't left short.</p>`;
      break;
    }
  }
  return { subject, html, recipients: notice.recipients };
}
