<script>
  import OpenMailButton from '../../lib/components/OpenMailButton.svelte';
  import { auth } from '../../lib/stores/auth';
  import { querystring } from 'svelte-spa-router';
  import { intentPurpose, knownIntent, rememberSignInIntent } from '../../lib/signInIntent';

  $: roleId = new URLSearchParams($querystring).get('signup_role');
  $: signupRole = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(roleId ?? '') ? roleId : null;
  // A shift to return to always comes first.
  $: intent = signupRole ? null : knownIntent(new URLSearchParams($querystring).get('intent'));

  let email = '';
  let error = '';
  let loading = false;
  let emailSent = false;

  // We never check emergency contact here so magic links are always sent (e.g. for
  // admin-created leaders who will complete emergency contact after clicking the link).
  async function handleLogin() {
    error = '';
    loading = true;

    try {
      await auth.signInWithMagicLink(email, signupRole);
      rememberSignInIntent(intent);
      emailSent = true;
    } catch (err) {
      error = err.message || 'Failed to send sign-in link';
    } finally {
      loading = false;
    }
  }
</script>

<div class="auth-page">
  <div class="auth-card">
    <h1>Sign In</h1>
    {#if signupRole}
      <p class="subtitle">Use the email you volunteered with before. We’ll send you a sign-in link that takes you back to your shift.</p>
    {:else if intent}
      <p class="subtitle">{intentPurpose(intent)} Use the email you volunteered with and we’ll send you a sign-in link. No password needed.</p>
    {:else}
      <p class="subtitle">Enter your email and we'll send you a verification link. No password needed.</p>
    {/if}

    {#if emailSent}
      <div class="success-message" role="status">
        <p><strong>Check your email</strong></p>
        <p>If an account exists for <strong>{email}</strong>, you'll receive a sign-in link.</p>
        <OpenMailButton {email} />
        <p class="hint">Didn't receive it? Check your spam folder or <span class="keep-together"><button type="button" class="btn-link" on:click={() => (emailSent = false)}>try again</button>.</span></p>
      </div>
    {:else}
      {#if error}
        <div class="alert alert-error" role="alert">
          {error}
        </div>
      {/if}

      <form on:submit|preventDefault={handleLogin}>
        <div class="form-group">
          <label for="email">Email</label>
          <input
            type="email"
            id="email"
            bind:value={email}
            autocomplete="email"
            required
            placeholder="you@example.com"
            disabled={loading}
          />
        </div>

        <button type="submit" class="btn btn-primary btn-full" disabled={loading}>
          {loading ? 'Sending link...' : 'Send sign-in link'}
        </button>
      </form>
    {/if}
    {#if signupRole}
      <a class="btn-link back-link" href="#/signup/{signupRole}">Back to shift signup</a>
    {/if}
  </div>
</div>

<style>
  .auth-page {
    min-height: calc(100vh - 200px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2rem 1rem;
  }

  .auth-card {
    background: var(--bg-primary);
    padding: 3rem;
    border-radius: 12px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.1);
    width: 100%;
    max-width: 450px;
  }

  /* On a phone the form sits near the top, where the keyboard leaves it visible. */
  @media (max-width: 640px) {
    .auth-page {
      min-height: 0;
      align-items: flex-start;
      padding: 1.5rem 1rem;
    }

    .auth-card {
      padding: 1.75rem 1.25rem;
    }
  }

  h1 {
    margin: 0 0 0.5rem 0;
    font-size: 2rem;
    color: var(--text-primary);
  }

  .subtitle {
    color: var(--text-secondary);
    margin-bottom: 2rem;
    line-height: 1.5;
  }

  .alert {
    padding: 1rem;
    border-radius: 8px;
    margin-bottom: 1.5rem;
  }

  .alert-error {
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
  }

  .form-group {
    margin-bottom: 1.5rem;
  }

  label {
    display: block;
    margin-bottom: 0.5rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  input {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
  }

  input:focus {
    outline: none;
    border-color: var(--primary-color);
  }

  input:disabled {
    background: var(--bg-secondary);
    cursor: not-allowed;
  }

  .btn {
    padding: 0.75rem 1.5rem;
    border: none;
    border-radius: 6px;
    font-size: 1rem;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-primary:hover:not(:disabled) {
      background: #0056b3;
    }
  }

  .btn-primary:disabled {
    background: #6c757d;
    cursor: not-allowed;
  }

  .btn-full {
    width: 100%;
  }

  .success-message {
    padding: 1rem 0;
  }

  .success-message p {
    margin: 0 0 0.75rem;
    color: var(--text-primary);
  }

  .success-message .hint {
    color: var(--text-secondary);
    font-size: 0.9rem;
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: 0.5rem;
  }

  .keep-together {
    white-space: nowrap;
  }

  .btn-link {
    background: none;
    border: none;
    color: var(--primary-color);
    cursor: pointer;
    text-decoration: underline;
    padding: 0;
    font-size: inherit;
  }
</style>
