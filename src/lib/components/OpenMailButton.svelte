<script>
  import { webmailFor } from '../webmail';

  /** The address the sign-in or verification link was sent to. */
  export let email = '';

  $: mail = webmailFor(email);
</script>

{#if mail}
  <a class="open-mail" href={mail.url} target="_blank" rel="noopener noreferrer">
    Open {mail.name}<span aria-hidden="true">&nbsp;↗</span><span class="visually-hidden"> (opens in a new tab)</span>
  </a>
{/if}

<style>
  .open-mail {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin: 0.5rem 0;
    padding: 0.5rem 1.25rem;
    border-radius: 6px;
    background: var(--primary-button-bg);
    color: white;
    font-weight: 600;
    text-decoration: none;
  }

  @media (hover: hover) and (pointer: fine) {
    .open-mail:hover {
      filter: brightness(1.1);
    }
  }

  .open-mail:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
</style>
