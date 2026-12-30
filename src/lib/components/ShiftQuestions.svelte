<script>
  import { needsRoadRaceMarshals } from '../courseMarshalPlace';
  import { missingDetails, publicTitle } from '../shiftReadiness';
  export let role;
  export let leaderName = '';
  $: pending = missingDetails(role).filter(field =>
    ['hours', 'meeting point', 'date'].includes(field) || (field === 'leader' && !leaderName));
  $: subject = encodeURIComponent(`Question about ${publicTitle(role)} ${role.event_date || ''} (${pending.join(', ')})`);
</script>

{#if pending.length}
  <p>The organizer still needs to confirm the {new Intl.ListFormat('en').format(pending)}.
    <a href={`mailto:berkeleyomnium@gmail.com?subject=${subject}`}>Ask the organizer</a>
  </p>
{:else if needsRoadRaceMarshals(role)}
  <p><a href="mailto:berkeleyomnium@gmail.com?subject=Road%20race%20marshal%20briefing%20and%20beginner%20posts">Ask about beginner posts and the marshal briefing</a></p>
{/if}

<style>
  a { text-decoration: underline; text-underline-offset: .15em; }
</style>
