/** Files the Users page downloads. */
import { isFlexibleTime } from './utils/timeDisplay';

const toCsv = (rows) => rows
  .map((row, index) => (index === 0 ? row : row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`)).join(','))
  .join('\n');

/**
 * One line per volunteer.
 * @param {(volunteer: object) => string} describeWaiver "Yes", "No", or blank when it couldn't be checked.
 */
export function volunteerListCsv(volunteers, describeWaiver) {
  return toCsv([
    ['First Name', 'Last Name', 'Email', 'Phone', 'Total Signups', 'Total Hours', 'Waiver Signed'],
    ...volunteers.map((volunteer) => [
      volunteer.first_name || '',
      volunteer.last_name || '',
      volunteer.email,
      volunteer.phone || '',
      volunteer.totalSignups,
      volunteer.totalHours,
      describeWaiver(volunteer)
    ])
  ]);
}

/** One line per signup, or only the signups for one shift. */
export function shiftRosterCsv(volunteers, shiftId = '') {
  const rows = volunteers.flatMap((volunteer) => {
    const signups = shiftId
      ? volunteer.confirmedSignups.filter((signup) => signup.role?.id === shiftId)
      : volunteer.signups;
    return signups.filter((signup) => signup.role).map(({ role, phone }) => {
      const flexible = isFlexibleTime(role);
      return [
        `${volunteer.first_name || ''} ${volunteer.last_name || ''}`.trim(),
        volunteer.email,
        volunteer.phone || phone || '',
        role.name,
        role.event_date || '',
        flexible ? 'Flexible' : role.start_time || '',
        flexible ? 'Flexible' : role.end_time || ''
      ];
    });
  });
  return toCsv([['Volunteer Name', 'Email', 'Phone', 'Role', 'Event Date', 'Start Time', 'End Time'], ...rows]);
}

export function downloadFile(contents, filename, type) {
  const url = URL.createObjectURL(contents instanceof Blob ? contents : new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers start the download after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
