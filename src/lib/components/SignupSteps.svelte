<script>
  /** The step a new volunteer is on: 1 while filling in their details, 2 once the link is sent. */
  export let remote = false;
  export let current = 1;

  const steps = [remote ? 'Fill in your details' : 'Have your email and an emergency contact’s name and phone ready', 'Open the link we email you', 'Sign the waiver to get your spot'];
</script>

{#if remote && current === 1}
  <p>Even for remote work, your volunteer profile needs an emergency contact’s name and phone number. Event owners, your assigned leaders and Berkeley hub staff can use them to reach someone in an emergency.</p>
{/if}
<ol class="signup-steps" aria-label="Steps to sign up">
  {#each steps as step, index}
    {@const number = index + 1}
    <li class:done={number < current} class:current={number === current} aria-current={number === current ? 'step' : undefined}>
      <span class="marker" aria-hidden="true">{number < current ? '✓' : number}</span>
      <span>{step}{#if number < current}<span class="visually-hidden"> (done)</span>{/if}</span>
    </li>
  {/each}
</ol>
{#if current === 1}
  <p>If you’re under 18, a parent or guardian signs the waiver.</p>
{/if}

<style>
  .signup-steps {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
    gap: 0.5rem 1rem;
    margin: 0.75rem 0 1rem;
    padding: 0;
    list-style: none;
    text-align: left;
  }

  li {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    color: var(--text-secondary);
    line-height: 1.35;
  }

  .current {
    color: var(--text-primary);
    font-weight: 600;
  }

  p {
    margin: 0 0 1rem;
    color: var(--text-secondary);
    line-height: 1.5;
    text-wrap: pretty;
  }

  .marker {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    border: 1px solid var(--text-secondary);
    border-radius: 50%;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .current .marker {
    border-color: #0056b3;
    background: #0056b3;
    color: #fff;
  }

  .done .marker {
    border-color: var(--success-text);
    color: var(--success-text);
  }
  @media (max-width: 600px) {
    .signup-steps { grid-template-columns: 1fr; gap: .2rem; margin: .35rem 0; }
    .marker { width: 1.3rem; height: 1.3rem; }
    p { margin-bottom: .25rem; }
  }
</style>
