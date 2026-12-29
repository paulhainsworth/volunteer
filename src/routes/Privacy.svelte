<script>
  import { CLUB_CONTACT_URL } from '../lib/contactsAvailability';
  import { siteEvent } from '../lib/siteEvent';
</script>

{#if $siteEvent.isOmnium}
<article class="privacy-page">
  <header>
    <h1>Privacy notice</h1>
    <p class="effective">Effective December 26, 2026</p>
    <p class="lede">
      The Berkeley Bicycle Club runs this volunteer hub to staff the Berkeley Omnium. We collect only what we
      need to fill shifts and keep volunteers safe on race day. Event staff use it to run the event. We don't
      sell it or use it for ads, and Google Analytics stays off unless you turn it on.
    </p>
    <p>
      This notice covers volunteer.berkeleyomnium.com. The race website, berkeleyomnium.com, has
      <a href="https://berkeleyomnium.com/privacy">its own privacy policy</a>.
    </p>
  </header>

  <section aria-labelledby="privacy-collect">
    <h2 id="privacy-collect">We collect what it takes to staff a shift</h2>
    <ul>
      <li>If you request an event site, we email your name, email address, event name and any date or staffing estimate you provide to Berkeley Bicycle Club. When the mail provider accepts it, we record a random request number and the time to count inquiries and avoid counting retries twice.</li>
      <li>Your account: name, email, phone number and the team or club you ride with.</li>
      <li>An emergency contact: their name and phone number, and your relationship if you give it.</li>
      <li>Your shifts: the shifts you sign up for, cancel or hand to someone else. To hand off a shift, you give us the other person's email address. On the day, whoever runs your shift can record when you arrived.</li>
      <li>Your waiver: the waiver you agreed to, the name you signed with, the date and your age declaration. For a volunteer under 18, a parent or guardian adds their name, email, phone number and signature.</li>
      <li>Kids' clinic registration: the parent's name and email, and the child's name, age and gender, with the parent's consent to the clinic waiver.</li>
    </ul>
    <p>
      We don't knowingly collect information from a child under 13, except what a parent gives us to register
      that child for the kids' clinic.
    </p>
  </section>

  <section aria-labelledby="privacy-who">
    <h2 id="privacy-who">Only the people running the event see your details</h2>
    <ul>
      <li>Event administrators see volunteer accounts, shifts, waivers and emergency contacts.</li>
      <li>Volunteer leaders see the volunteers on the shifts they run. Leaders and administrators can also look up a volunteer's contact details and emergency contact, so they can reach someone quickly on race day.</li>
      <li>Your team's coaches, if your team has a coach registered with us, get a list of the team's volunteers with name, email, phone number and shift, so the team knows who volunteered for it.</li>
      <li>The public sees your first name and last initial on a shift only if you choose to show it. You can hide it again from My shifts.</li>
    </ul>
    <p>
      Services that run the hub handle your information for us: Supabase stores it, Resend sends our emails,
      Vercel hosts the site, and Google provides Analytics if you allow it. The daily staffing summary we send
      organizers contains counts, not names.
    </p>
  </section>

  <section aria-labelledby="privacy-analytics">
    <h2 id="privacy-analytics">Google Analytics is optional and off until you allow it</h2>
    <p>
      If you choose Allow analytics, Google Analytics counts visits to the home page, shift list and organizer page.
      We count clicks on Find a volunteer shift, signup starts, link requests, dashboard previews and setup inquiries without including form answers. Google
      records the page, your approximate location, and your device and browser, and it sets first-party
      cookies named <code>_ga</code> to tell visits apart. It doesn't measure sign-in, private signup, waiver, account
      or staff pages, and we turn off Google Signals and ad personalization.
    </p>
    <p>
      If your browser sends a Global Privacy Control signal, we treat it as a no: the question never appears
      and the Google tag never loads. You can change your choice any time with Analytics settings at the
      bottom of the page. Turning it off stops measurement and deletes the cookies. Google keeps Analytics data
      for the period set in our account, no longer than 14 months.
      <a href="https://policies.google.com/technologies/partner-sites" rel="noreferrer">How Google uses this data</a>.
    </p>
  </section>

  <section aria-labelledby="privacy-keep">
    <h2 id="privacy-keep">We keep records across seasons, and you can ask to see or delete yours</h2>
    <p>
      Your account, shifts and waivers stay on file from one season to the next. That lets returning volunteers
      sign in and pick up where they left off, and the signed waiver is the club's record of your consent.
      Hand-off invitations expire. Your browser stores your sign-in, your light or dark theme and your analytics
      choice. Signing out clears your sign-in.
    </p>
    <p>
      You can update your name, phone number and emergency contact on your profile. To see, correct or delete
      anything else we hold about you or your child,
      <a href={CLUB_CONTACT_URL}>contact the Berkeley Bicycle Club</a>.
      If this notice changes, we'll update the date at the top.
    </p>
  </section>
</article>
{:else}
<!-- Another club's event site: its organizers run the event on the Berkeley Bicycle Club's hub.
     Analytics never loads on these sites (src/lib/analytics.js checks the origin). -->
<article class="privacy-page">
  <header>
    <h1>Privacy notice</h1>
    <p class="effective">Effective December 26, 2026</p>
    <p class="lede">
      {$siteEvent.name}’s organizers use the Berkeley Bicycle Club’s volunteer hub to staff their event. We
      collect only what it takes to fill shifts and keep volunteers safe. The organizers and the club’s hub
      staff use it to run the event. We don’t sell it, use it for ads or measure your visits.
    </p>
    <p>
      Here “we” means {$siteEvent.name}’s organizers and the Berkeley Bicycle Club. This notice covers this
      volunteer site; the organizers’ own websites have their own policies.
    </p>
  </header>

  <section aria-labelledby="privacy-collect">
    <h2 id="privacy-collect">We collect what it takes to staff a shift</h2>
    <ul>
      <li>Your account: name, email, phone number and the team or club you ride with.</li>
      <li>An emergency contact: their name and phone number, and your relationship if you give it.</li>
      <li>Your shifts: the shifts you sign up for, cancel or hand to someone else. To hand off a shift, you give us the other person’s email address. On the day, whoever runs your shift can record when you arrived.</li>
      <li>Your waiver: {$siteEvent.name}’s waiver, the name you signed with, the date and your age declaration. For a volunteer under 18, a parent or guardian adds their name, email, phone number and signature.</li>
    </ul>
  </section>

  <section aria-labelledby="privacy-who">
    <h2 id="privacy-who">The event’s organizers and the club’s hub staff see your details</h2>
    <ul>
      <li>{$siteEvent.name}’s organizers see the account details of everyone who signs up for their event’s shifts: name, email, phone number and team or club. Once you’re confirmed for a shift, they also see your emergency contact, so someone can reach them on the day.</li>
      <li>A leader of one of the event’s shifts or teams sees the same details, emergency contact included, for the volunteers confirmed on what they lead, and nothing else. The organizers choose each leader by email, and they see their leaders’ name, email, phone number and team or club.</li>
      <li>The Berkeley Bicycle Club runs the hub. Its administrators and volunteer leaders can look up a volunteer’s contact details and emergency contact, so someone can be reached quickly on the day.</li>
      <li>The public sees how many spots on each shift are filled, not who filled them.</li>
    </ul>
    <p>
      Services that run the hub handle your information for us: Supabase stores it, Resend sends the emails
      and Vercel hosts the site.
    </p>
  </section>

  <section aria-labelledby="privacy-analytics">
    <h2 id="privacy-analytics">This site doesn’t use analytics or advertising cookies</h2>
    <p>
      We don’t measure visits to this site, and no Google or advertising code loads here. Your browser stores
      only your sign-in and your light or dark theme. Signing out clears your sign-in.
    </p>
  </section>

  <section aria-labelledby="privacy-keep">
    <h2 id="privacy-keep">We keep records across seasons, and you can ask to see or delete yours</h2>
    <p>
      One account works for every event on the hub, including the Berkeley Omnium. Your account, shifts and
      waivers stay on file from one season to the next, and the signed waiver is the record of your consent.
      Hand-off invitations expire.
    </p>
    <p>
      You can update your name, phone number and emergency contact on your profile. To reach
      {$siteEvent.name}’s organizers, reply to any email you got about the event. To see, correct or delete
      anything else we hold about you, <a href={CLUB_CONTACT_URL}>contact the Berkeley Bicycle Club</a>.
      If this notice changes, we’ll update the date at the top.
    </p>
  </section>
</article>
{/if}

<style>
  .privacy-page {
    max-width: 720px;
    margin: 0 auto;
    padding: 2rem 1rem 3rem;
    color: var(--text-primary);
    line-height: 1.6;
  }

  h1 {
    font-size: 2rem;
    margin: 0 0 0.25rem;
  }

  .effective {
    margin: 0 0 1.25rem;
    color: var(--text-muted);
  }

  p {
    margin: 0 0 1rem;
  }

  .lede {
    font-size: 1.1rem;
  }

  h2 {
    font-size: 1.25rem;
    margin: 2rem 0 0.75rem;
  }

  ul {
    padding-left: 1.25rem;
    margin: 0 0 1rem;
  }

  li {
    margin-bottom: 0.5rem;
  }

  a {
    color: var(--primary-color);
    text-decoration: underline;
    text-underline-offset: 0.15em;
  }

  code {
    font-size: 0.95em;
  }
</style>
