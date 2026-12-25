import { writable } from 'svelte/store';

/** What the signed-in person runs at other clubs' events. Layout looks it up for the menu; Help reads it too. */
export const clubAccess = writable({ ownsEvents: false, leadsClubShifts: false });
