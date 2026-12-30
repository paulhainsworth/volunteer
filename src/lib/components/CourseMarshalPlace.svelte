<script>
  import { courseMarshalJobPlaces, courseMarshalPlace, placeLine } from '../courseMarshalPlace.js';

  /** One shift. Ignored when `job` is set. */
  export let role = null;
  /** The course marshal job page covers both race days. */
  export let job = false;
  /** One line and the course map, for a shift card. */
  export let compact = false;
  /** The organizers' meeting point for that race day, when the shift has one. */
  export let meetingPoint = null;

  $: places = job ? courseMarshalJobPlaces : [courseMarshalPlace(role)].filter(Boolean);
  $: whereId = `course-marshal-where-${job ? 'job' : (role?.id || 'shift')}`;

  function mapName(label) {
    return `${label}, opens in a new tab`;
  }
</script>

{#if places.length > 0}
  {#if compact}
    {#each places as place (place.id)}
      <div class="compact">
        <span>{placeLine(place, meetingPoint)}</span>
        <a href={place.courseMap} target="_blank" rel="noopener" aria-label={mapName(place.courseMapLabel)}>
          {place.courseMapLabel}<span aria-hidden="true"> ↗</span>
        </a>
      </div>
    {/each}
  {:else}
    <section class="place" aria-labelledby={whereId}>
      <svelte:element this={job ? 'h2' : 'h3'} id={whereId}>Where to meet</svelte:element>
      {#each places as place (place.id)}
        <div>
          {#if places.length > 1}
            <svelte:element this={job ? 'h3' : 'h4'} id="course-marshal-{place.id}">{place.race}</svelte:element>
          {/if}
          <p>{place.meetupNote}</p>
          <p class="address">{place.address}</p>
          <p class="maps">
            <a href={place.meetupMap} target="_blank" rel="noopener" aria-label={mapName(place.meetupMapLabel)}>
              {place.meetupMapLabel}<span aria-hidden="true"> ↗</span>
            </a>
            <a href={place.courseMap} target="_blank" rel="noopener" aria-label={mapName(place.courseMapLabel)}>
              {place.courseMapLabel}<span aria-hidden="true"> ↗</span>
            </a>
          </p>
          <p>{place.courseNote}</p>
        </div>
      {/each}
    </section>
  {/if}
{/if}

<style>
  .place {
    margin: 0.75rem 0 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  h2, h3, h4 {
    margin: 0 0 0.35rem;
    font-size: 1rem;
    line-height: 1.3;
  }

  h3, h4 {
    margin-top: 0.85rem;
  }

  p {
    margin: 0.2rem 0 0;
    line-height: 1.45;
  }

  .address {
    font-weight: 600;
  }

  .maps {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
  }

  a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--primary-color);
  }

  a:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .compact {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.15rem 0.6rem;
    min-width: 0;
    font-size: 0.85rem;
    line-height: 1.4;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
</style>
