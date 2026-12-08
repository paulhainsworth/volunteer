import { buildRoleCalendarFile } from './timeDisplay';

export function downloadRoleCalendar(role, signupId) {
  const calendar = buildRoleCalendarFile(role, { uid: signupId });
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
