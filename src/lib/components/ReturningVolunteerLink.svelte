<script>
  import { confirmDiscard } from '../stores/notifications';

  export let roleId;
  export let hasEdits;
  export let submitting;

  async function handleSignIn(event) {
    // Opening another tab or window leaves this draft in place.
    if (!hasEdits || submitting || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const destination = event.currentTarget.hash;
    if (await confirmDiscard()) window.location.hash = destination;
  }
</script>

<p>
  Volunteered before?
  <a
    href={submitting ? undefined : `#/auth/login?signup_role=${roleId}`}
    aria-disabled={submitting}
    on:click={handleSignIn}
  >Sign in to use your saved details</a>
</p>

<style>
  p {
    margin: 0 0 0.75rem;
    color: var(--text-secondary);
  }

  a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--primary-color);
    font-weight: 600;
    text-decoration: underline;
  }

  a[aria-disabled="true"] {
    color: var(--text-secondary);
    text-decoration: none;
  }

  @media (hover: hover) and (pointer: fine) {
    a[href]:hover {
      color: var(--link-hover);
    }
  }
</style>
