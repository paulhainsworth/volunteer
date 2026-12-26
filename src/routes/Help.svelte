<script>
  import { onDestroy, onMount } from 'svelte';
  import { push } from 'svelte-spa-router';
  import { CLUB_CONTACT_URL } from '../lib/contactsAvailability';
  import { siteEvent } from '../lib/siteEvent';
  import { auth } from '../lib/stores/auth';
  import { clubAccess } from '../lib/stores/clubAccess';

  let active = true;
  onDestroy(() => { active = false; });

  onMount(async () => {
    const { user } = await auth.waitForReady();
    if (active && !user) push('/auth/login');
  });

  // The menu names these pages differently on Berkeley Omnium's site and on a club event's own site.
  $: isOmnium = $siteEvent.isOmnium;
  const myShifts = 'My shifts';
  $: leading = isOmnium ? 'Club shifts I lead' : 'Shifts I lead';
  $: browse = isOmnium ? 'Find a shift' : 'Shifts';

  // Shifts I lead and the admin screens are for Berkeley Omnium, so a club event's site leaves them out.
  $: leadsOmnium = isOmnium && ($auth.isAdmin || $auth.profile?.role === 'volunteer_leader');
  $: ownsEvents = $auth.isAdmin || $clubAccess.ownsEvents;
</script>

{#if $auth.user}
<article class="help-page">
  <header>
    <h1>Help</h1>
    <p class="lede">
      Pick a shift, sign the waiver, and <a href="#/my-signups">{myShifts}</a> shows you when and where to
      turn up. If your plans change, you can hand the shift to someone else or cancel it from the same page.
    </p>
  </header>

  <section aria-labelledby="help-start">
    <h2 id="help-start">Sign up and get ready for your shift</h2>
    <ol>
      <li>
        <strong>Find a shift.</strong> Open <a href="#/volunteer">{browse}</a> and choose one with open spots.
        {#if isOmnium}
          You can search, or filter by race day, team and length. Not sure what a job involves?
          <a href="#/roles">Read the job guides</a>.
        {/if}
      </li>
      <li>
        <strong>Confirm it.</strong> The first time, you add an emergency contact and sign the waiver on the
        signup form. Your spot is yours once you see “You’re all set!”
      </li>
      <li>
        <strong>Save the date.</strong> If your shift has a date, choose <strong>Add to Calendar</strong>.
        Reminder emails go out 7 days and 1 day before.
      </li>
      <li>
        <strong>Check the details before you leave home.</strong> {myShifts} has the time, the place and your
        leader’s name, email and phone number if they’ve given one.
        {#if isOmnium}Race-day shifts also say where to meet, with a map link.{/if}
      </li>
    </ol>
  </section>

  <section aria-labelledby="help-change">
    <h2 id="help-change">If you can’t make it, hand off or cancel your shift</h2>
    <p>
      Handing it off is better if you know someone who can go, because the spot stays filled. On {myShifts},
      choose <strong>Hand off shift</strong> and enter their email address. The shift stays yours until they
      accept. The offer lasts seven days, or until the end of the shift’s day if that comes first.
    </p>
    <p>
      Nobody to ask? Choose <strong>Cancel Signup</strong>. That opens the spot for another volunteer and
      emails your leader. If your shift is today or tomorrow, call your leader too.
    </p>
  </section>

  {#if leadsOmnium}
    <section aria-labelledby="help-leader">
      <h2 id="help-leader">If you lead shifts, manage them under Shifts I lead</h2>
      <p><a href="#/leader">Shifts I lead</a> lists each shift you lead with its volunteers and open spots. If you lead a team, choose its shifts there too.</p>
      <p>On the day, open <a href="#/race-day">Race day</a> on your phone and tick people off as they arrive, or print the list to take with you.</p>
      <ul>
        <li>To fill a spot, open the shift and choose <strong>Share invite link</strong> or <strong>Add volunteer</strong>.</li>
        <li>To email the volunteers on all your shifts at once, use the email button at the top.</li>
        <li>To see someone’s emergency contact, open the ⋮ menu beside their name. You can also change the phone number for that shift or remove the volunteer there. Only the volunteer or an administrator can change a name or email.</li>
        <li>To change where volunteers meet, edit <strong>Race-day meeting points</strong> at the bottom of the page. It changes the meeting place for everyone on that race day, not only your team.</li>
      </ul>
    </section>
  {/if}

  {#if $clubAccess.leadsClubShifts}
    <section aria-labelledby="help-leading">
      <h2 id="help-leading">{isOmnium ? 'If you lead a club event’s shift' : 'If you lead a shift'}, find your volunteers under {leading}</h2>
      <p>
        <a href="#/leading">{leading}</a> shows who is confirmed on each shift you lead, with their email, phone
        number and emergency contact. Its race-day page prints the list, or lets you tick people off as they arrive.
        Use those details only for the event. To add or remove a volunteer, ask
        the event’s organizers.
      </p>
    </section>
  {/if}

  {#if ownsEvents}
    <section aria-labelledby="help-owner">
      <h2 id="help-owner">If you run a club event, set it up from My events</h2>
      <p>Open your event from <a href="#/events">My events</a>. The <strong>Setup</strong> tab lists what’s left to do. Volunteers can’t see your shifts until you open signups.</p>
      <ol>
        <li>Set your race day. Every shift moves with it.</li>
        <li>Check the shifts copied in for you. Change how many people you need, add shifts, or delete the ones you won’t run.</li>
        <li>Add your waiver. You can’t open signups without one.</li>
        <li>Choose a leader for a team or shift by email, if you want one. Leave the invitation ticked, and the hub emails them what they lead and where to see it.</li>
        <li>Connect your web address, where volunteers find your shifts. It can take a few hours to start working.</li>
        <li>Choose <strong>Open signups</strong>, then share the link.</li>
      </ol>
      <p>
        After that, the <strong>Volunteers</strong> tab lists who signed up and lets you download the list. Its
        race-day page prints that list, or lets you tick people off on your phone as they arrive.
        <strong>Email</strong> sends them a message (up to 10 a day). If you change the waiver later, everyone has to sign again.
      </p>
      <p>
        When the event is over, its <strong>Setup</strong> tab offers <strong>Run it again</strong>. That starts next year’s event with your
        teams, shifts, waiver and web address, and keeps this year’s volunteers where they are.
      </p>
    </section>
  {/if}

  {#if isOmnium && $auth.isAdmin}
    <section aria-labelledby="help-admin">
      <h2 id="help-admin">If you’re an administrator, start from the page that matches the job</h2>
      <ul>
        <li><a href="#/admin/roles">Shifts</a>: add or edit shifts, assign volunteers, set up teams and their leaders, and move shifts between teams.</li>
        <li><a href="#/admin/volunteers">Users</a>: find a volunteer, see their shift history, or start a new season.</li>
        <li><a href="#/admin/events">Events</a>: create a club’s event and choose its owners.</li>
        <li><a href="#/admin/communications">Communications</a>: email volunteers, send waiver reminders, and turn shift reminders on or off.</li>
      </ul>
    </section>
  {/if}

  <section aria-labelledby="help-faq">
    <h2 id="help-faq">Common questions</h2>

    <h3>Signing in</h3>
    <details>
      <summary>Why is there no password?</summary>
      <p>We email you a sign-in link instead. It works once and expires after 60 minutes, so ask for a new one each time you sign in.</p>
    </details>
    <details>
      <summary>What if my sign-in link doesn’t arrive?</summary>
      <p>
        Check your spam folder, and check that you used the same email address you signed up with. If you’ve
        asked for several links, wait 15 minutes before trying again, because the hub limits how many it sends.
      </p>
    </details>
    <details>
      <summary>How do I change my email, phone number or emergency contact?</summary>
      <p>
        Open <a href="#/profile">your profile</a> by choosing your email address in the menu. If you change your
        email, open the confirmation link we send to the new address.
      </p>
    </details>

    <h3>Shifts</h3>
    <details>
      <summary>Can I take more than one shift?</summary>
      <p>Yes. The hub won’t stop you choosing two that overlap, so compare the times first.</p>
    </details>
    <details>
      <summary>What if the shift I want is full?</summary>
      <p>There’s no waiting list. Check back in case someone cancels, or pick another open shift.</p>
    </details>
    {#if isOmnium}
      <details>
        <summary>How do I find a shift with my friends?</summary>
        <p>
          On {myShifts}, choose <strong>Invite a friend</strong> to send them a link to your shift. If they’ve
          already signed up and shared their name, look for them on <a href="#/volunteer/friends">Find a friend’s shift</a>.
        </p>
      </details>
    {/if}
    <details>
      <summary>What does a flexible time mean?</summary>
      <p>The work doesn’t have a set hour. Your leader will agree a time with you.</p>
    </details>
    <details>
      <summary>Will my calendar update if the shift changes?</summary>
      <p>No. The calendar entry is a copy from the day you added it. {myShifts} always has the current time and place.</p>
    </details>
    <details>
      <summary>Someone handed me their shift. How do I accept it?</summary>
      <p>
        Open the link in the email and sign in with the address it was sent to. A different address won’t work.
        You may need to sign the waiver before you can accept.
      </p>
    </details>

    <h3>Waiver and age</h3>
    <details>
      <summary>Do I have to sign the waiver every time?</summary>
      <p>
        No. One signature covers all your shifts at an event. You sign again if the waiver changes, or if you
        signed before we asked for your age. Each event has its own waiver.
      </p>
    </details>
    <details>
      <summary>Can I volunteer if I’m under 18?</summary>
      <p>
        A parent or guardian has to sign the waiver for you. Have them with you when you sign up, because they
        add their name, email and signature on the same form.
      </p>
    </details>

    <h3>Your details</h3>
    <details>
      <summary>Who can see my details?</summary>
      {#if isOmnium}
        <p>
          Administrators and volunteer leaders can see your contact details and emergency contact. If your team
          has a coach registered with us, they get your name, email, phone number and shift. The public sees your
          name only if you choose <strong>Show my name</strong> on a shift.
          <a href="#/privacy">Read the privacy notice</a>.
        </p>
      {:else}
        <p>
          The event’s organizers, the leader of your shift, and the Berkeley Bicycle Club’s administrators and
          volunteer leaders, who run this hub. <a href="#/privacy">Read the privacy notice</a>.
        </p>
      {/if}
    </details>
    <details>
      <summary>How do I delete my account?</summary>
      <p><a href={CLUB_CONTACT_URL}>Contact the Berkeley Bicycle Club</a> and ask. You can’t delete it from your profile.</p>
    </details>
  </section>

  <section aria-labelledby="help-contact">
    <h2 id="help-contact">Still stuck? Ask a person</h2>
    <p>
      For anything about your shift, contact the leader named on {myShifts}.
      {#if isOmnium}
        If there’s no leader yet, or the problem is with the hub, <a href={CLUB_CONTACT_URL}>contact the Berkeley Bicycle Club</a>.
      {:else}
        If there’s no leader yet, reply to any email you got about {$siteEvent.name} and it goes to the organizers.
      {/if}
    </p>
  </section>
</article>
{/if}

<style>
  .help-page {
    max-width: 720px;
    margin: 0 auto;
    padding: 2rem 1rem 3rem;
    color: var(--text-primary);
    line-height: 1.6;
  }

  h1 {
    font-size: 2rem;
    margin: 0 0 0.75rem;
  }

  h2 {
    font-size: 1.25rem;
    margin: 2.25rem 0 0.75rem;
  }

  h3 {
    font-size: 1rem;
    margin: 1.5rem 0 0.25rem;
    color: var(--text-secondary);
  }

  p {
    margin: 0 0 1rem;
  }

  .lede {
    font-size: 1.1rem;
  }

  ol,
  ul {
    padding-left: 1.5rem;
    margin: 0 0 1rem;
  }

  li {
    margin-bottom: 0.625rem;
  }

  details {
    border-bottom: 1px solid var(--border-color);
  }

  summary {
    padding: 0.75rem 0;
    min-height: 44px;
    font-weight: 600;
    cursor: pointer;
  }

  summary:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  a {
    color: var(--primary-color);
    text-decoration: underline;
    text-underline-offset: 0.15em;
  }
</style>
