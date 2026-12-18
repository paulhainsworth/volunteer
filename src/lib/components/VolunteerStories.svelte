<script>
  const clubNews = 'https://berkeleybikeclub.org/news';
  const stories = [
    { slug: 'berkeley-omnium-volunteer-appreciation-night', title: 'Berkeley Omnium Volunteer Appreciation Night' },
    { slug: 'the-backbone-of-berkeley-omnium-thank-you-volunteers', title: 'The Backbone of 2026 Berkeley Omnium: Thank You, Volunteers' },
    { slug: 'thank-you-for-showing-up-berkeley-hills-road-race', title: 'Thank You for Showing Up: Berkeley Hills Road Race' },
    { slug: 'thank-you-for-showing-up-berkeley-streets-race', title: 'Thank You for Showing Up: Berkeley Streets Race' },
    { slug: 'looking-ahead-to-berkeley-omnium-2027', title: 'Looking Ahead to Berkeley Omnium 2027' },
  ];
</script>

<section aria-labelledby="volunteer-stories-heading">
  <h2 id="volunteer-stories-heading">Thank you to our volunteers</h2>
  <p>From checking in riders to clearing the last barricade, your work makes both race days possible. Here’s how Berkeley Bicycle Club celebrated the people behind the Omnium.</p>
  <ul>
    {#each stories as { slug, title } (slug)}
      <li><a href={`${clubNews}/${slug}`}>{title}</a></li>
    {/each}
  </ul>
</section>

<style>
  section {
    border-top: 1px solid var(--border-color);
    padding-top: 1.5rem;
    margin-bottom: 2rem;
  }

  h2 {
    margin: 0 0 0.5rem;
    font-size: 1.375rem;
  }

  p {
    max-width: 65ch;
    margin: 0 0 0.5rem;
    color: var(--text-muted);
  }

  ul {
    margin: 0;
    padding-inline-start: 1.25rem;
  }

  a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
</style>
