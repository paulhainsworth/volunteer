<script>
  import { meetingPointMapUrl } from '../meetingPoints';

  /** { place, address } from race_meeting_points. */
  export let point;
  /** Show this instead of the place, e.g. "At registration" when the shift is already there. */
  export let label = '';
</script>

{#if point}{label || point.place}{#if point.address}, <a class="map-link" href={meetingPointMapUrl(point)} target="_blank" rel="noopener">{point.address}<span class="visually-hidden"> (map, opens in a new tab)</span></a>{/if}{/if}

<style>
  .map-link {
    color: var(--primary-color);
    text-decoration: underline;
  }
</style>
