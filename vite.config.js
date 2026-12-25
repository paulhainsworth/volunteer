import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// Writes the organizer pages' copy into their HTML files, so it can be read without JavaScript.
const organizerContent = {
  name: 'organizer-content',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace(/<!-- content:([a-z-]+) -->/g, (_match, name) =>
      readFileSync(new URL(`./src/lib/content/${name}.html`, import.meta.url), 'utf8')),
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte(), organizerContent],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        kids: 'kids.html',
        board: 'board.html',
        forClubs: 'for-clubs.html',
        bikeRaceVolunteers: 'bike-race-volunteers.html',
        bikeRaceVolunteerTimeline: 'bike-race-volunteer-timeline.html',
        volunteerShiftDescription: 'volunteer-shift-description.html',
        volunteerReminderEmails: 'volunteer-reminder-emails.html',
      },
    },
  },
})
