<script>
  import OpenMailButton from './OpenMailButton.svelte';
  import { supabase } from '../supabaseClient';

  export let email;
  export let roleId;
  let busy = false;
  let error = '';
  export let edit;
  let sentAgain = false;

  async function retry() {
    sentAgain = false;
    busy = true;
    error = '';
    const redirect = new URL('/', window.location.origin);
    redirect.searchParams.set('signup_role', roleId);
    try {
      const result = await supabase.auth.resend({
        type: 'signup', email: email.trim(), options: { emailRedirectTo: redirect.href }
      });
      if (result.error) throw result.error;
      sentAgain = true;
    } catch {
      error = 'We couldn’t resend the link. Wait a minute and try again.';
    } finally {
      busy = false;
    }
  }
</script>

<p>Look for the link at <strong>{email.trim().replace(/^(.).*@/, '$1•••@')}</strong>. Check your spam folder too.</p>
<OpenMailButton {email} />
<div>
  <button type="button" class="btn btn-secondary" disabled={busy} on:click={retry}>{busy ? 'Sending…' : 'Resend link'}</button>
  <button type="button" class="btn btn-secondary" disabled={busy} on:click={edit}>Change email address</button>
</div>
{#if error}<p role="alert">{error}</p>{:else if sentAgain}<p role="status">Check your inbox for the new link.</p>{/if}

<style>
  div { display: flex; gap: .5rem; flex-wrap: wrap; margin-top: .75rem; }
  p { overflow-wrap: anywhere; }
  button { min-height: 44px; padding: .5rem .75rem; font: inherit; color: var(--primary-color); background: var(--bg-primary); border: 1px solid currentColor; border-radius: var(--radius-md); cursor: pointer; }
</style>
