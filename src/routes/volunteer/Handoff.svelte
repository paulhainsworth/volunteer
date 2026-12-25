<script>
  import { onMount } from 'svelte';
  import { push } from 'svelte-spa-router';
  import { siteEvent } from '../../lib/siteEvent';
  import { auth } from '../../lib/stores/auth';
  import { createVolunteerAccount } from '../../lib/volunteerSignup';
  import { acceptHandoff, getHandoff, rememberPendingHandoff, takePendingHandoff } from '../../lib/handoffs';
  import { formatRoleScheduleDate, formatTimeRange } from '../../lib/utils/timeDisplay';

  export let params = {};

  let state = 'loading'; // loading | signed-out | not-invited | unavailable | pending | waiver | accepted
  let handoff = null;
  let error = '';
  let accepting = false;
  let showNewAccount = false;
  let creating = false;
  let awaitingVerification = false;
  let account = {
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    emergency_contact_name: '',
    emergency_contact_phone: ''
  };

  $: handoffId = params.id;
  $: route = `/handoff/${handoffId}`;
  // A club event without its own address is accepted on Berkeley Omnium's site, so name whose waiver to sign.
  $: waiverEvent = handoff?.eventId && handoff.eventId !== $siteEvent.id ? `&event=${handoff.eventId}` : '';
  $: role = handoff && {
    event_date: handoff.eventDate,
    completion_month: handoff.completionMonth,
    start_time: handoff.startTime,
    end_time: handoff.endTime
  };

  onMount(load);

  async function load() {
    error = '';
    const { user, profile } = await auth.waitForReady();
    if (!user) {
      state = 'signed-out';
      return;
    }
    // Signed in, so the link no longer needs to survive a sign-in redirect.
    takePendingHandoff();
    if (!profile?.emergency_contact_name) {
      try {
        sessionStorage.setItem('postOnboardingRoute', route);
      } catch {
        // Onboarding falls back to the default page.
      }
      push('/onboarding');
      return;
    }
    await refresh();
  }

  async function refresh() {
    try {
      handoff = await getHandoff(handoffId);
      if (!handoff) state = 'not-invited';
      else if (handoff.status === 'pending') state = 'pending';
      else if (handoff.acceptedByYou) state = 'accepted';
      else state = 'unavailable';
    } catch (err) {
      error = err.message || 'Could not load this hand-off.';
      state = 'unavailable';
    }
  }

  function signIn() {
    rememberPendingHandoff(handoffId);
    push('/auth/login');
  }

  async function createAccount() {
    error = '';
    const required = ['first_name', 'last_name', 'email', 'emergency_contact_name', 'emergency_contact_phone'];
    if (required.some((field) => !account[field].trim())) {
      error = 'Fill in your name, email, and emergency contact.';
      return;
    }
    creating = true;
    rememberPendingHandoff(handoffId);
    try {
      const result = await createVolunteerAccount({ ...account, email: account.email.trim() });
      if (result.pendingVerification) awaitingVerification = true;
      else await load();
    } catch (err) {
      error = err.message || 'Could not create your account.';
    } finally {
      creating = false;
    }
  }

  async function accept() {
    error = '';
    accepting = true;
    try {
      const result = await acceptHandoff(handoffId);
      state = result.waiverRequired ? 'waiver' : 'accepted';
    } catch (err) {
      const message = err.message || 'Could not accept this shift.';
      // The offer may have changed, so show its current state with the reason.
      await refresh();
      error = message;
    } finally {
      accepting = false;
    }
  }
</script>

<div class="handoff-page">
  <div class="card">
    <h1>Take over a volunteer shift</h1>

    {#if error}
      <div class="alert-error" role="alert">{error}</div>
    {/if}

    {#if state === 'loading'}
      <p class="muted">Loading…</p>
    {:else if state === 'signed-out'}
      {#if awaitingVerification}
        <div role="status">
          <p>
            Check your email and confirm your account. Confirming in this browser brings you back to accept the shift.
            On another device, open the invitation link again after confirming.
          </p>
        </div>
      {:else}
        <p class="muted">
          A volunteer asked us to offer you their shift. Sign in with the email address the invitation was sent to.
        </p>
        <button type="button" class="btn btn-primary btn-full" on:click={signIn}>Sign in to continue</button>
        {#if !showNewAccount}
          <button type="button" class="btn btn-link" on:click={() => (showNewAccount = true)}>
            New to the volunteer hub? Create an account
          </button>
        {:else}
          <form class="new-account" on:submit|preventDefault={createAccount}>
            <h2>Create your account</h2>
            <p class="muted">Use the email address the invitation was sent to.</p>
            <div class="row">
              <div class="form-group">
                <label for="handoff-first">First name</label>
                <input id="handoff-first" autocomplete="given-name" bind:value={account.first_name} disabled={creating} />
              </div>
              <div class="form-group">
                <label for="handoff-last">Last name</label>
                <input id="handoff-last" autocomplete="family-name" bind:value={account.last_name} disabled={creating} />
              </div>
            </div>
            <div class="form-group">
              <label for="handoff-email">Email</label>
              <input id="handoff-email" type="email" autocomplete="email" bind:value={account.email} disabled={creating} />
            </div>
            <div class="form-group">
              <label for="handoff-phone">Phone (optional)</label>
              <input id="handoff-phone" type="tel" autocomplete="tel" bind:value={account.phone} disabled={creating} />
            </div>
            <div class="form-group">
              <label for="handoff-ec-name">Emergency contact name</label>
              <input id="handoff-ec-name" bind:value={account.emergency_contact_name} disabled={creating} />
            </div>
            <div class="form-group">
              <label for="handoff-ec-phone">Emergency contact phone</label>
              <input id="handoff-ec-phone" type="tel" bind:value={account.emergency_contact_phone} disabled={creating} />
            </div>
            <button type="submit" class="btn btn-primary btn-full" disabled={creating}>
              {creating ? 'Creating account…' : 'Create account'}
            </button>
          </form>
        {/if}
      {/if}
    {:else if state === 'not-invited'}
      <p>
        This hand-off was sent to a different email address. Sign out and sign in with the address that received the
        invitation.
      </p>
    {:else if state === 'unavailable'}
      <p>
        {#if handoff?.status === 'accepted'}
          This shift has already been accepted.
        {:else if handoff?.status === 'expired'}
          This invitation has expired. Ask the volunteer to send a new one.
        {:else}
          This invitation is no longer available.
        {/if}
      </p>
      <a class="btn btn-secondary" href="#/volunteer">Browse open shifts</a>
    {:else if handoff}
      <p class="muted">{handoff.fromFirstName || 'A volunteer'} can't make this shift and offered it to you:</p>
      <div class="shift">
        <p class="shift-name">{handoff.roleName}</p>
        <p>{formatRoleScheduleDate(role, 'long')}</p>
        <p>{formatTimeRange(role)}</p>
        {#if handoff.location}<p>{handoff.location}</p>{/if}
      </div>
      {#if state === 'pending'}
        <button type="button" class="btn btn-primary btn-full" on:click={accept} disabled={accepting}>
          {accepting ? 'Accepting…' : 'Accept this shift'}
        </button>
      {:else if state === 'waiver'}
        <div role="status">
          <p>Sign the current volunteer waiver, then come back here to accept the shift.</p>
        </div>
        <a class="btn btn-primary btn-full" href={`#/volunteer/waiver?return=${encodeURIComponent(route)}${waiverEvent}`}>
          Sign the waiver
        </a>
      {:else if state === 'accepted'}
        <div role="status">
          <p><strong>You're signed up.</strong> {handoff.fromFirstName || 'The volunteer'} and your leader have been told.</p>
        </div>
        <a class="btn btn-primary btn-full" href="#/my-signups">Go to My Signups</a>
      {/if}
    {/if}
  </div>
</div>

<style>
  .handoff-page {
    display: flex;
    justify-content: center;
    padding: 2rem 1rem;
  }

  .card {
    background: var(--bg-primary);
    padding: 2rem;
    border-radius: 12px;
    box-shadow: var(--shadow-md);
    width: 100%;
    max-width: 480px;
  }

  h1 {
    font-size: 1.6rem;
    margin-bottom: 1rem;
  }

  h2 {
    font-size: 1.15rem;
    margin: 1.5rem 0 0.25rem;
  }

  p {
    margin-bottom: 0.75rem;
  }

  .muted {
    color: var(--text-secondary);
  }

  .alert-error {
    padding: 0.85rem 1rem;
    border-radius: 8px;
    margin-bottom: 1rem;
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
  }

  .shift {
    padding: 1rem;
    margin-bottom: 1.25rem;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--bg-secondary);
  }

  .shift p {
    margin-bottom: 0.25rem;
  }

  .shift-name {
    font-weight: 700;
  }

  .row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
  }

  @media (max-width: 480px) {
    .row {
      grid-template-columns: 1fr;
    }
  }

  .form-group {
    margin-bottom: 1rem;
  }

  label {
    display: block;
    margin-bottom: 0.35rem;
    font-weight: 600;
  }

  input {
    width: 100%;
    padding: 0.7rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    background: var(--bg-primary);
    color: var(--text-primary);
  }

  .btn {
    display: inline-block;
    min-height: 44px;
    padding: 0.7rem 1.25rem;
    border: none;
    border-radius: 6px;
    font-size: 1rem;
    font-weight: 600;
    text-align: center;
    text-decoration: none;
  }

  .btn-primary {
    background: #0069d9;
    color: #fff;
  }

  .btn-primary:disabled {
    background: #6c757d;
  }

  .btn-secondary {
    background: var(--bg-tertiary);
    color: var(--text-primary);
  }

  .btn-link {
    margin-top: 0.75rem;
    padding-inline: 0;
    background: none;
    color: var(--primary-color);
    text-decoration: underline;
  }

  .btn-full {
    width: 100%;
  }

  .btn:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
</style>
