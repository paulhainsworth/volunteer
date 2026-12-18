<script>
  import { CLUB_CONTACT_URL } from '../lib/contactsAvailability';
</script>

<article class="privacy-page">
  <header>
    <h1>Privacy notice</h1>
    <p class="effective">Effective December 8, 2026</p>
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
      <li>Your account: name, email, phone number and the team or club you ride with.</li>
      <li>An emergency contact: their name and phone number, and your relationship if you give it.</li>
      <li>Your shifts: the shifts you sign up for, cancel or hand to someone else. To hand off a shift, you give us the other person's email address.</li>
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
      <li>The public sees your first name and last initial on a shift only if you choose to show it. You can hide it again from My Signups.</li>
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
      If you choose Allow analytics, Google Analytics counts visits to the home page and the shift list. It
      records the page, your approximate location, and your device and browser, and it sets first-party
      cookies named <code>_ga</code> to tell visits apart. It doesn't measure sign-in, signup, waiver, account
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
