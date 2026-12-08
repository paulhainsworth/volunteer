import { buildRoleCalendarFile } from './timeDisplay';

/** Downloads a shift as an .ics file. Returns false when the shift has no calendar date. */
export function downloadRoleCalendar(role, { uid } = {}) {
  const icsContent = buildRoleCalendarFile(role, { uid });
  if (!icsContent) return false;

  const blob = new Blob([icsContent], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${role.name.replace(/\s+/g, '-')}.ics`;
  a.click();
  // Some Safari versions drop the download if the URL is revoked in the same task.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
