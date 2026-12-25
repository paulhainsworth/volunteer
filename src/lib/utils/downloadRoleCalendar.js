import { get } from 'svelte/store';
import { buildRoleCalendarFile } from './timeDisplay';
import { meetingPointFor, meetingPointText, meetingPoints } from '../meetingPoints';
import { siteEvent } from '../siteEvent';
import { isOmniumShift } from '../events';

export function downloadRoleCalendar(role, signupId) {
  const meetAt = get(siteEvent).isOmnium && isOmniumShift(role)
    ? meetingPointText(meetingPointFor(role, get(meetingPoints)))
    : '';
  const calendar = buildRoleCalendarFile(role, { uid: signupId, meetAt });
  if (!calendar) return;

  const url = URL.createObjectURL(new Blob([calendar], { type: 'text/calendar' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${role.name.replace(/\s+/g, '-')}.ics`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
