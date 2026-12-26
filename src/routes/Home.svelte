<script>
  import { auth } from '../lib/stores/auth';
  import { push } from 'svelte-spa-router';
  import { onMount } from 'svelte';
  import VolunteerImpact from '../lib/components/VolunteerImpact.svelte';
  import BrowseRoles from './volunteer/BrowseRoles.svelte';
  import { formatWebsiteMessage, loadPublishedWebsiteMessages } from '../lib/websiteMessages';

  // Photos and alt text come from berkeleyomnium.com. Focus keeps faces in frame when a tile crops the photo.
  const volunteerPhotos = [
    { name: 'volunteers-01', width: 1000, height: 667, focus: '58% 22%', caption: 'Hand up bottles at the feed zone',
      alt: 'A smiling volunteer handing up water bottles at a feed zone' },
    { name: 'volunteers-03', width: 1200, height: 800, focus: '50% 30%', caption: 'Check riders in at registration',
      alt: 'Volunteers and racers filling out forms at a sign-in table under a canopy' },
    { name: 'road-race-01', width: 1200, height: 800, focus: '0% 50%', caption: 'Help run the race on course',
      alt: 'A group of riders approaching the finish line on a hillside road, with a race motorcycle and an official at the roadside' },
  ];

  let websiteMessages;
  // The shift list waits for auth so signed-in visitors are redirected before it loads.
  let showShifts = false;

  onMount(() => {
    let cancelled = false;
    const run = async () => {
      let waited = 0;
      while ($auth.loading && waited < 5000 && !cancelled) {
        await new Promise((r) => setTimeout(r, 100));
        waited += 100;
      }
      if (cancelled) return;
      if ($auth.user) {
        // Admins and leaders stay here so they can browse and sign up for shifts themselves.
        const isStaff = $auth.isAdmin || $auth.profile?.role === 'volunteer_leader';
        if (!isStaff) {
          push('/volunteer');
          return;
        }
      }

      showShifts = true;
      void loadPublishedWebsiteMessages().then((messages) => {
        if (!cancelled) websiteMessages = messages;
      });
    };
    run();
    return () => {
      cancelled = true;
    };
  });
</script>

<div class="home">
  <header class="hero">
    <h1>Help grow East Bay youth cycling</h1>
    <p class="tagline">Take a shift at the Berkeley Omnium and help six East Bay high school mountain bike teams. <span class="more-detail">Volunteers make race day happen, and the proceeds go to the teams.</span></p>
    {#if $auth.user}
      <div class="cta-buttons">
        {#if $auth.isAdmin}
          <a href="#/admin" class="btn btn-primary">Go to Dashboard</a>
        {:else if $auth.profile?.role === 'volunteer_leader'}
          <a href="#/leader" class="btn btn-primary">See the shifts I lead</a>
        {:else}
          <a href="#/my-signups" class="btn btn-primary">My shifts</a>
        {/if}
      </div>
    {/if}
    <div class="hero-links">
      {#if !$auth.user}
        <details class="how-it-works">
          <summary>How signing up works</summary>
          <p>Pick a shift, fill in your details and an emergency contact, and open the link we email you. Then sign the waiver to get your spot. If you’re under 18, a parent or guardian signs it.</p>
        </details>
      {/if}
      <a class="friend-shifts-link" href="#/volunteer/friends">Find a friend’s shift</a>
    </div>
  </header>

  <ul class="volunteer-photos" aria-label="Volunteers at past races">
    {#each volunteerPhotos as photo, index (photo.name)}
      <li>
        <figure>
          <picture>
            <source srcset={`/images/volunteers/${photo.name}.avif`} type="image/avif" />
            <img src={`/images/volunteers/${photo.name}.jpg`} alt={photo.alt} width={photo.width} height={photo.height}
              loading={index === 0 ? 'eager' : 'lazy'} decoding="async" style:object-position={photo.focus} />
          </picture>
          <figcaption>{photo.caption}</figcaption>
        </figure>
      </li>
    {/each}
  </ul>

  {#if showShifts}
    <BrowseRoles embedded>
      <VolunteerImpact slot="before-stories" />
    </BrowseRoles>
    {#if websiteMessages?.homepage_thanks}
      <p class="support homepage-thanks">{formatWebsiteMessage(websiteMessages.homepage_thanks, websiteMessages.event_year)}</p>
    {/if}
  {/if}
</div>

<style>
  .home {
    max-width: 1000px;
    margin: 0 auto;
  }

  .hero {
    text-align: left;
    padding: 1.5rem 0 0.5rem;
  }

  .hero h1 {
    font-size: clamp(2rem, 5.5vw, 3.75rem);
    font-weight: 700;
    line-height: 1.08;
    margin: 0 0 0.75rem;
    max-width: 20ch;
    text-wrap: balance;
  }

  .tagline {
    line-height: 1.6;
    margin: 0 0 1rem;
    font-size: clamp(1.0625rem, 2.2vw, 1.25rem);
    color: var(--text-primary);
    max-width: 56ch;
  }

  .hero-links {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 0 1.5rem;
  }

  /* Opened, the explanation takes the full row and the friend link moves below it. */
  .how-it-works[open] {
    flex-basis: 100%;
  }

  .how-it-works summary {
    min-height: 44px;
    align-content: center;
    color: var(--primary-color);
    font-weight: 600;
    cursor: pointer;
  }

  .how-it-works summary:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .how-it-works p {
    margin: 0 0 0.75rem;
    max-width: 65ch;
    line-height: 1.6;
    color: var(--text-muted);
  }

  .friend-shifts-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    font-weight: 600;
  }

  .cta-buttons {
    display: flex;
    gap: 1rem;
    justify-content: flex-start;
    flex-wrap: wrap;
  }

  .btn {
    padding: 0.75rem 1.5rem;
    font-size: 0.9375rem;
    font-weight: 600;
    text-decoration: none;
    border-radius: var(--radius-md);
    border: none;
    cursor: pointer;
    transition: background-color 0.2s ease, box-shadow 0.2s ease;
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: #fff;
  }

  .btn-primary:active {
    background: var(--primary-hover);
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-primary:hover {
      background: var(--primary-hover);
      box-shadow: var(--shadow-md);
    }
  }

  .btn:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .support {
    color: var(--text-muted);
    font-size: 1rem;
    line-height: 1.6;
    max-width: 65ch;
    margin: 1.5rem 0 2rem;
    text-wrap: pretty;
  }

  .homepage-thanks {
    margin-top: 0.75rem;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }

  .volunteer-photos {
    list-style: none;
    margin: 1rem 0 1.5rem;
    padding: 0;
    display: grid;
    grid-template-columns: minmax(0, 1.6fr) repeat(2, minmax(0, 1fr));
    gap: 1rem;
  }

  .volunteer-photos figure {
    margin: 0;
  }

  .volunteer-photos img {
    display: block;
    width: 100%;
    height: clamp(9rem, 20vw, 16rem);
    object-fit: cover;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    background: var(--bg-secondary);
  }

  .volunteer-photos figcaption {
    margin-top: 0.5rem;
    font-size: 0.875rem;
    line-height: 1.4;
    color: var(--text-muted);
  }

  @media (max-width: 768px) {
    .hero {
      padding-top: 0;
    }
  }

  /* On phones one wider photo keeps the shift list near the top. */
  @media (max-width: 600px) {
    .volunteer-photos {
      grid-template-columns: 1fr;
    }

    .volunteer-photos li:not(:first-child) {
      display: none;
    }

    .volunteer-photos img {
      height: auto;
      aspect-ratio: 5 / 2;
    }

    .more-detail {
      display: none;
    }
  }
</style>
