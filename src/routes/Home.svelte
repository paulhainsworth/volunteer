<script>
  import { auth } from '../lib/stores/auth';
  import { push } from 'svelte-spa-router';
  import { onMount } from 'svelte';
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
        if (!$auth.profile?.emergency_contact_name) {
          push('/onboarding');
          return;
        }
        if ($auth.isAdmin) {
          push('/admin');
        } else if ($auth.profile?.role === 'volunteer_leader') {
          push('/leader');
        } else {
          push('/volunteer');
        }
        return;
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
    <h1>Find a volunteer shift</h1>
    <p class="tagline">Volunteers run the Berkeley Omnium, and the proceeds go to six East Bay high school mountain bike teams. Find a shift that fits your schedule, and let's grow the sport together.</p>
    {#if !$auth.user}
      <p class="stakes">Sign in with the link we email you. If you are under 18, a parent or guardian signs the waiver before the seat is confirmed. Your first visit asks for an emergency contact.</p>
      <p class="jobs-link"><a href="https://berkeleyomnium.com/volunteer">See the jobs at each race on berkeleyomnium.com</a></p>
    {:else}
      <div class="cta-buttons">
        {#if $auth.isAdmin}
          <a href="#/admin" class="btn btn-primary">Go to Dashboard</a>
        {:else if $auth.profile?.role === 'volunteer_leader'}
          <a href="#/leader" class="btn btn-primary">View My Roles</a>
        {:else}
          <a href="#/my-signups" class="btn btn-primary">My Signups</a>
        {/if}
      </div>
    {/if}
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
    <BrowseRoles embedded />

    <p class="support">
      Proceeds go to East Bay high school teams in NICA, the National Interscholastic Cycling Association.
      <a href="https://berkeleyomnium.com/impact">Where the proceeds go</a>
    </p>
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
    font-size: 1.375rem;
    font-weight: 600;
    line-height: 1.2;
    margin: 0 0 0.5rem;
  }

  .tagline,
  .stakes {
    font-size: 1rem;
    line-height: 1.6;
    color: var(--text-muted);
    margin: 0 0 1rem;
    max-width: 65ch;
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

  .btn:focus-visible,
  .support a:focus-visible {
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

  .support a,
  .jobs-link a {
    color: var(--primary-color);
    text-decoration: underline;
    text-underline-offset: 0.16em;
  }

  .support a {
    white-space: nowrap;
  }

  .jobs-link {
    margin: 0 0 1rem;
    font-size: 1rem;
    line-height: 1.6;
  }

  .jobs-link a:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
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
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1rem;
  }

  .volunteer-photos figure {
    margin: 0;
  }

  .volunteer-photos img {
    display: block;
    width: 100%;
    height: auto;
    aspect-ratio: 4 / 3;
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
      padding-top: 1rem;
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
      aspect-ratio: 16 / 9;
    }
  }
</style>
