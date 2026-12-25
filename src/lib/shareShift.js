import { get } from 'svelte/store';
import { isOmniumShift } from './events';
import { siteEvent } from './siteEvent';
import { notify } from './stores/notifications';
import { formatRoleScheduleDate, formatTimeRange } from './utils/timeDisplay';

/**
 * Invite a friend to a shift: the device's share sheet when it has one, otherwise copy the
 * shift's signup link. Used by the signup confirmation and My Signups.
 */
export async function shareShift(role) {
  const url = `${window.location.origin}/#/signup/${role.id}`;
  try {
    if (navigator.share) {
      const schedule = [formatRoleScheduleDate(role, 'long'), formatTimeRange(role)]
        .filter((part) => part !== 'Flexible')
        .join(' · ');
      const site = get(siteEvent);
      const eventName = site.isOmnium && isOmniumShift(role) ? 'the Berkeley Omnium' : role.event?.name || (site.isOmnium ? '' : site.name);
      const at = eventName ? ` at ${eventName}` : '';
      const details = schedule ? ` (${schedule})` : '';
      await navigator.share({ title: role.name, text: `Volunteer with me${at} for ${role.name}${details}.`, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    notify('Link copied. Send it to a friend.');
  } catch (err) {
    // Closing the share sheet is not an error.
    if (err?.name !== 'AbortError') notify(`Copy this link to share: ${url}`, { tone: 'error' });
  }
}
