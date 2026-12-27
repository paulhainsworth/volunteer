---
name: Berkeley Omnium Volunteer Hub
description: A plain club tool for finding and claiming a Berkeley Omnium shift.
colors:
  shift-blue: "#4d9fff"
  shift-blue-hover: "#2d7dd2"
  link-hover: "#8ac1ff"
  action-blue: "#2467ad"
  light-action-blue: "#005ebf"
  action-blue-press: "#0056b3"
  action-blue-deep: "#00458e"
  success: "#48bb78"
  warning: "#f6ad55"
  danger: "#fc8181"
  info: "#4fd1c5"
  text: "#e2e8f0"
  text-secondary: "#a0aec0"
  text-muted: "#cbd5e0"
  page: "#0e1014"
  surface: "#1b1e24"
  surface-sunken: "#14171c"
  surface-raised: "#252a32"
  border: "#383f4a"
  input-border: "#626e7e"
  success-surface: "#13291f"
  success-text: "#96e7b5"
  success-border: "#2c6549"
  warning-surface: "#302414"
  warning-text: "#ffda94"
  warning-border: "#735729"
  danger-surface: "#331c22"
  danger-text: "#ffb1b9"
  danger-border: "#7b3a46"
  info-surface: "#172940"
  info-text: "#b4d7ff"
  info-border: "#385a81"
  light-shift-blue: "#005ebf"
  light-shift-blue-hover: "#0056b3"
  light-text: "#1a1a1a"
  light-text-secondary: "#586575"
  light-text-muted: "#495057"
  light-page: "#f5f7fa"
  light-surface: "#ffffff"
  light-surface-sunken: "#f8f9fa"
  light-surface-raised: "#e9ecef"
  light-border: "#dee2e6"
  light-input-border: "#ced4da"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "3rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "normal"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "normal"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "normal"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "normal"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "normal"
rounded:
  sm: "4px"
  md: "6px"
  lg: "12px"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
components:
  button-primary:
    backgroundColor: "{colors.action-blue}"
    textColor: "#ffffff"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0.75rem 1.5rem"
  button-primary-hover:
    backgroundColor: "{colors.action-blue-press}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "0.75rem 1.5rem"
  button-primary-active:
    backgroundColor: "{colors.action-blue-deep}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.shift-blue}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "1rem 2rem"
  button-disabled:
    backgroundColor: "{colors.light-text-secondary}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "0.75rem 1.5rem"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0.75rem"
  card-shift:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: "1.25rem"
  nav:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    padding: "0.625rem 0"
---

# Design System: Berkeley Omnium Volunteer Hub

## Overview

**Creative North Star: "The Shift Board"**

This is a plain club tool. Dark is the default. Type is the system font. Shift Blue marks a link or an action, and status colors say whether something succeeded, needs attention, or failed. The page should read like a board of shifts, not a campaign.

Density sits between a form and a roster. The homepage has room for the headline and the shift cards. Admin and signup screens are closer together. Nothing here is a marketing site, and nothing here should grow a second visual language beside the board.

The kids' clinic page keeps its own cream, blue, and orange. That palette stays on that page.

**Key Characteristics:**

- Dark by default, with a light theme remembered in the browser.
- One job color: Shift Blue for links and primary actions.
- System type at a readable body size. Headings are the same family, heavier, tighter.
- Surfaces are flat at rest. A border and a background step do the separating.
- A shadow appears when someone points at a shift card or button, or when a menu overlays the page.

## Colors

The default theme is dark. Frontmatter colors without a `light-` prefix are that theme. The `light-` colors are the same roles after the visitor switches theme. Status colors come in a mark, a quiet surface, and a border, and they are for state, not for decoration.

### Primary

- **Shift Blue** (`shift-blue`): Links, the focus ring, and the theme-aware action color. In the default theme it is the brighter blue. The pressed partner is `shift-blue-hover`. Link hover in the dark theme is `link-hover`.
- **Action Blue** (`action-blue`): The primary button fill uses `--primary-button-bg` with white text. In the dark theme it is deeper than Shift Blue so the label remains readable. In the light theme the two colors match.

### Neutral

- **Night Page** (`page`): The page behind everything.
- **Panel** (`surface`): Cards, fields, and the secondary button fill.
- **Sunken Bar** (`surface-sunken`): The navigation bar, the administrator sidebar and the footer.
- **Raised Step** (`surface-raised`): The current nav item and the open mobile control.
- **Mist Text** (`text`): Primary text.
- **Secondary Text** (`text-secondary`): Footer and supporting text.
- **Muted Text** (`text-muted`): Taglines, empty states, and the scrollbar thumb on hover.
- **Hairline** (`border`): Card, bar, and menu edges.
- **Field Edge** (`input-border`): Input and select borders before focus.

Light theme uses the `light-` tokens for the same roles: a pale page, a white panel, near-black text, and the classic Shift Blue.

### Named Rules

**The One Blue Rule.** Shift Blue is the only action color on the hub. Success, warning, danger, and info are status. They do not become buttons.

**The Theme Token Rule.** New color uses the theme variables. Do not paste Action Blue into a new screen.

## Typography

**Display Font:** the system UI stack (with Arial, then sans-serif)
**Body Font:** the same stack
**Label/Mono Font:** none. Labels use the same stack, heavier.

**Character:** One family, no display face. Size and weight make the hierarchy. Body copy is loose enough to read a waiver. Headings are tight.

### Hierarchy

- **Display** (semibold, the display size, tight leading): The homepage headline only.
- **Headline** (semibold, the headline size, tight leading): Section titles, such as the shift list.
- **Title** (heavier than semibold, the title size, tight leading): The wordmark beside the club logo.
- **Body** (regular, the body size, loose leading): Paragraphs, fields, and form buttons.
- **Label** (semibold, the label size): Navigation items and field labels.

### Named Rules

**The One Family Rule.** Do not add a second typeface for emphasis. Weight and size are the emphasis.

## Layout

The app is a single column of content inside a bar. The shared column stops at 1200px and pads 1rem on the sides. The homepage column stops earlier, at 1000px. The homepage hero is centered. Below the intro and photo row, the homepage shows the shift filters and the first four shifts that need people for each race, each race with a Show all button, then a link to every shift by team on `#/volunteer`. A search or filter shows the full list, so visitors can still sign up without leaving the page. On phones, search and the Filters button share a row, and the Event day menu sits behind Filters because the race switch already picks the race. Shift cards wrap in a grid whose columns are at least 260px.

Spacing steps are extra-small, small, medium, large, and extra-large. Reach for those steps before inventing a new gap.

The bar spans up to 1440px, wider than page content. When the links leave no room for the title, the title text is hidden (it stays in the link's accessible name) and the logo remains. At 1140px and below, the bar collapses to a logo, a 44px menu button, and an overlay menu. The overlay is at most 23rem wide.

Administrators have more links than a bar can hold, so on Berkeley Omnium's site they get a 14.5rem sidebar on the left that stays in place while the page scrolls. At 1140px and below it becomes a panel, at most 20rem wide, that slides in from the right.

## Imagery

The homepage shows one row of three captioned volunteer photos under the intro, taken from berkeleyomnium.com. Each photo is a flat tile with the hairline edge and the large radius, and its caption names the job in the picture. No text sits on a photo and no gradient covers it. Crops follow the subject's focal point so faces stay in frame. Phones show only the first photo, as a 5:2 strip, so the shift list stays near the top. Each team in the shift list shows a small photo of its job, matched by team name in `src/lib/teamPhotos.js`; a team with no photo of its own job shows its race. Row photos are decorative because the team name labels the row, and the shift's Details window shows the same photo with alt text. Photos stay off admin, shift signup forms, and roster screens. My shifts uses one photo beside the schedule heading. Upcoming shifts and teammate shifts sit side by side on desktop and stack in that order on phones. Each job page at `#/roles/:id` shows the same team photo beside its title.

**Data on the jobs page.** The race weekend timeline on `#/roles` fills a job's phases with the secondary text color on a tertiary track, and the experience meter uses three rising bars. Shift Blue stays on the job links, the filters' pressed state and the actions, per The One Blue Rule. First-timer fit uses the success text color next to a written label, so color is never the only cue.

## Elevation & Depth

Surfaces are flat at rest. Depth is a background step plus a 1px hairline. A shadow is a response: the medium shadow on a hovered shift card or homepage button, the large shadow on the open mobile menu and a few overlays, the small shadow on a minor raised control. Theme color changes fade over 0.3s. Hover color and lift use 0.2s.

### Shadow Vocabulary

- **Rest:** none. Use a hairline and a surface step.
- **Point:** the medium shadow. Hover on a shift card or a homepage button, and only when the pointer can hover.
- **Overlay:** the large shadow. The mobile menu and the administrator panel.
- **Whisper:** the small shadow. A minor raised control, not a card at rest.

### Named Rules

**The Flat Until You Point Rule.** A card at rest has no shadow. If a shadow is doing the job of a border, use the border.

## Motion & Interaction

Motion confirms what the visitor did; it never decorates. A button gives a little when pressed: `scale(0.97)` from the shared rule in `src/app.css`. Color changes take 150ms. Presses and small movements use the shared `--ease-out` curve. Hover effects sit inside `@media (hover: hover) and (pointer: fine)` so a tap on a phone does not leave a button stuck in its hover color, and focus styles stay outside that query. Transitions name their properties instead of `all`. With reduced motion, presses do not scale and animations finish at once; color changes stay.

## Shapes

Corners are small and consistent. Fields, nav items, and form buttons use the medium radius. Shift cards use the large radius. The small radius is for minor chrome. The homepage call-to-action uses 8px, which is not on this scale. Do not spread that exception.

Borders are 1px hairlines. The secondary button is the exception: a 2px Shift Blue stroke. The focus ring is a 2px Shift Blue outline, 2px outside the control.

## Components

Plain and pressable. A control looks like a control: solid primary, outlined secondary, a field with an edge, a card that is a link.

### Buttons

- **Shape:** Medium radius on forms. The homepage pair uses 8px.
- **Primary:** Action Blue fill, white text, semibold. Forms use 0.75rem 1.5rem. A full-width form button uses 1rem vertical padding. Disabled turns the fill to the light secondary text color and drops the pointer.
- **Hover / Focus:** Hover darkens the fill to Action Blue Press. The homepage primary goes to Action Blue Deep on press. Focus is the 2px Shift Blue ring. Homepage hover may add the medium shadow, and only for a fine pointer.
- **Secondary:** Panel fill, Shift Blue text, 2px Shift Blue stroke, homepage padding.

### Cards / Containers

- **Corner Style:** Large radius.
- **Background:** Panel, on the night page.
- **Shadow Strategy:** None at rest. Medium shadow on hover for a fine pointer.
- **Border:** 1px hairline.
- **Internal Padding:** 1.25rem. The grid gap is one spacing step.

**Shift card** (`src/lib/components/ShiftCard.svelte`, the one card for every shift list). The title gets the full width. Below it are only the lines that tell shifts apart: date, time, estimate, place, meeting point, open spots, critical need, and the leader once one is assigned. The place is skipped when the meeting point already names it, and the race line is skipped when the section heading names the race. A badge appears only for Filling Up, Almost Full, Full, or the visitor's own shift; an open shift has none. Sign Up and Details sit in a footer row pinned to the bottom, so buttons line up across a row of cards.

**Team panel** (`src/routes/admin/RolesList.svelte`). The Shifts page lists each team as one bordered panel with its leader, role count and open spots. Teams missing critical people start open. Less common actions sit in the three-dot menu (`src/lib/components/ActionsMenu.svelte`).

**Shift row** (`src/routes/leader/Dashboard.svelte`, `src/routes/admin/roles/RoleRow.svelte`). Staff rosters list shifts by day in one bordered panel instead of a table per shift. A row shows the time, name, team, and one block per spot (a bar above 12 spots), with open spots in the warning text color and a full shift in the success text color. Opening the row shows one line per volunteer. On phones, the email and phone become 44px icon links. Editing and adding stay hidden until asked for.

**Priority list** (`src/routes/admin/Dashboard.svelte`). The admin dashboard lists the shifts to act on, not totals to read: one bordered panel whose whole rows link to the roster, using the same staffing blocks as a shift row. Lists longer than seven show five until opened. A section with nothing to do says so in a sentence or disappears.

**Person row** (`src/routes/admin/volunteers/VolunteerRow.svelte`). The Users page lists people in one bordered panel instead of a table. A row shows the name, team, next shift, and only the exceptions: a Leader or Admin label, or "Waiver needed" in the warning text color. Opening it shows shifts beside contact details.

**Race-day list** (`src/routes/RaceDay.svelte`). Used standing up, on a phone, by someone talking to the person in front of them: the whole name is the tick target, at least 52px tall, with the phone number beside it. A failed save is fixed to the bottom of the window so it is seen wherever the person was tapping. The printed version is black on white with rules and tick boxes, whatever the theme.

**Setup list** (`src/routes/events/EventStep.svelte`). Work done once a year is a checklist, not a page of forms: one bordered panel of numbered steps, each saying in a few words what's done or missing. The next step is filled Action Blue and starts open; a finished one gets a check in the success color. One step is open at a time.

### Icons

Line icons from `src/lib/components/Icon.svelte`: 24px grid, 1.75 stroke, drawn in the current text color at the text size, and decorative (`aria-hidden`) because the text beside each one carries the meaning. Detail icons use the secondary text color. Emoji are not icons: they render differently on each system and bring their own colors.

### Inputs / Fields

- **Style:** Full width, 1px field edge, medium radius, body type, 0.75rem padding. Labels sit above the field, semibold, with a small gap.
- **Focus:** The outline is removed. The edge becomes Shift Blue, with a soft 3px Action Blue ring.
- **Error / Disabled:** Errors use the danger surface, text, and border. Disabled fields use the sunken surface and show no pointer.

### Navigation

The bar is the sunken surface with a hairline under it. The brand is the club logo plus the title "Omnium Volunteer Hub". In the dark theme the logo is inverted to white. Links are label-sized, primary text, medium radius. Hover and the current page use the raised step, not Shift Blue text. Focus uses the same 2px ring as buttons. At 1140px and below the links move into an overlay with the large shadow. The menu button is 44px square.

**Administrator sidebar** (`src/lib/components/AdminNav.svelte`). The logo sits above the title. Each link is a 44px row with a line icon, and the current one uses the raised step with semibold text, including on pages inside that section. Hover on any other link uses half that step, so only one looks selected. Links for running the event come first; the administrator's own shifts sit under a small "Your volunteering" label. Help, the theme switch and the account stay at the bottom. As a panel it dims the page behind it.

### Status

Success, warning, danger, and info each have a mark, a surface, and a border. Use the set together for a message. A shift's critical need is a call for attention, not an error, so it uses the warning text color. A note can also be a sunken-to-info surface with a 4px Shift Blue stripe on its left edge.

## Words on screen

Use one name for each thing, on every page and in emails:

- **Shift:** a job at a time that people sign up for. Don't call it a role or an opportunity. The database, routes (`/admin/roles`), CSV columns and code still say role.
- **Team:** a group of shifts with a leader.
- **My shifts:** the shifts you signed up for. **Shifts I lead:** the ones you run. On Berkeley Omnium's site, a club event's are **Club shifts I lead**. **Find a shift:** the open list.
- **Role** on screen means only what an account can do: volunteer, leader or administrator.

## Do's and Don'ts

### Do:

- **Do** keep dark as the default and honor a stored light preference.
- **Do** use the theme variables for new color, type, space, and radius.
- **Do** leave cards flat, and add a shadow only for hover or an overlay.
- **Do** keep one Shift Blue for links, focus, and the primary action.
- **Do** put the focus ring on anything that can be reached from the keyboard.

### Don't:

- **Don't** add a second typeface, a gradient, or a marketing hero treatment.
- **Don't** hardcode Action Blue, Action Blue Press, or Action Blue Deep in new UI.
- **Don't** use status colors as button fills.
- **Don't** let the kids' clinic cream, orange, or clinic blue into the hub.
- **Don't** invent an 8px radius. Use the small, medium, or large step.
- **Don't** use emoji as icons. Use the line icons in `Icon.svelte`.
