<script>
  /** From openTimeQuestion in shiftReadiness.js. Nothing shows when it is null. */
  export let question = null;
</script>

{#if question}
  <p>{question.note}
    <a href={`mailto:berkeleyomnium@gmail.com?subject=${encodeURIComponent(question.subject)}`}>{question.ask}</a>
  </p>
{/if}

<style>
  p {
    margin: 0.2rem 0 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
    line-height: 1.45;
    text-wrap: pretty;
  }

  a {
    color: var(--primary-color);
    text-decoration: underline;
    text-underline-offset: 0.15em;
  }
</style>
