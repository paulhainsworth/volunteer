<script>
  import { teamPhotos } from '../teamPhotos';

  const steps = [
    {
      title: 'Take a shift',
      description: 'Check riders in at registration, hand up bottles, or help out on course.',
      photo: teamPhotos.bhrrRegistration,
    },
    {
      title: 'Help run race weekend',
      description: 'Work alongside other volunteers to put on the Hills Road Race and Streets Criterium.',
      photo: teamPhotos.followCar,
    },
    {
      title: 'Support local riders',
      description: 'Proceeds go to East Bay high school teams in NICA, the National Interscholastic Cycling Association.',
      photo: teamPhotos.juniors,
    },
  ];

  let inView = false;

  function animateOnce(node) {
    if (!('IntersectionObserver' in window)) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      inView = true;
      observer.disconnect();
    }, { threshold: 0.2 });
    observer.observe(node);
    return { destroy: () => observer.disconnect() };
  }

  function browseShifts() {
    const heading = document.getElementById('homepage-volunteer-shifts');
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start' });
  }
</script>

<section class="impact" aria-labelledby="volunteer-impact-heading">
  <figure>
    <figcaption>
      <h2 id="volunteer-impact-heading">What your shift makes possible</h2>
      <p>When you volunteer at the Berkeley Omnium, you help East Bay students ride and race.</p>
    </figcaption>

    <ol class="steps" role="list" class:in-view={inView} use:animateOnce>
      {#each steps as { title, description, photo } (title)}
        <li>
          <picture>
            {#if photo.avif !== false}<source srcset={photo.src + '.avif'} type="image/avif" />{/if}
            <img src={photo.src + '.jpg'} alt={photo.alt} loading="lazy" decoding="async"
              style:object-position={photo.focus} />
          </picture>
          <div>
            <h3>{title}</h3>
            <p>{description}</p>
          </div>
        </li>
      {/each}
    </ol>
  </figure>

  <div class="actions">
    <button type="button" on:click={browseShifts}>Browse volunteer shifts</button>
    <a href="https://berkeleyomnium.com/impact">Where the proceeds go</a>
  </div>
</section>

<style>
  .impact {
    background: var(--bg-secondary);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-lg);
    margin: 2rem 0;
    padding: clamp(1rem, 3.5vw, 2rem);
  }

  figure,
  h2,
  h3,
  p {
    margin: 0;
  }

  h2 {
    font-size: clamp(1.25rem, 3vw, 1.625rem);
    margin-bottom: 0.375rem;
  }

  h3 {
    font-size: 1rem;
    margin-bottom: 0.25rem;
  }

  p {
    color: var(--text-muted);
    line-height: 1.5;
  }

  .steps {
    list-style: none;
    margin: 1.5rem 0;
    padding: 0;
  }

  .steps li {
    position: relative;
    display: grid;
    grid-template-columns: clamp(4.5rem, 22vw, 7rem) minmax(0, 1fr);
    gap: 0.75rem;
    border-left: 2px solid var(--border-color);
    padding: 0 0 1.25rem 1rem;
  }

  .steps li:last-child {
    border-left-color: transparent;
    padding-bottom: 0;
  }

  .steps li::before {
    content: '';
    position: absolute;
    top: 0;
    left: -0.4375rem;
    width: 0.75rem;
    height: 0.75rem;
    background: var(--primary-color);
    border-radius: 50%;
  }

  picture,
  img {
    display: block;
    width: 100%;
  }

  img {
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: var(--radius-md);
    background: var(--border-color);
  }

  .actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
  }

  .actions button,
  .actions a {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
  }

  .actions button {
    padding: 0.5rem 1rem;
    background: var(--primary-button-bg);
    color: #fff;
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    font-weight: 600;
    text-align: left;
  }

  @media (hover: hover) and (pointer: fine) {
    .actions button:hover {
      background: var(--primary-hover);
    }
  }

  .actions :focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .actions a {
    text-decoration: underline;
    text-underline-offset: 0.16em;
  }

  @media (min-width: 640px) {
    .steps {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 1rem;
      border-top: 2px solid var(--border-color);
    }

    .steps li {
      display: block;
      border: 0;
      padding: 1rem 0 0;
    }

    img {
      aspect-ratio: 2 / 1;
      margin-bottom: 0.625rem;
    }

    .steps li::before {
      top: -0.4375rem;
      left: 0;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .steps.in-view li::before {
      animation: trace-step 360ms ease-out;
    }

    .steps.in-view li:nth-child(2)::before {
      animation-delay: 100ms;
    }

    .steps.in-view li:nth-child(3)::before {
      animation-delay: 200ms;
    }

    @keyframes trace-step {
      45% { box-shadow: 0 0 0 4px var(--primary-color); }
    }
  }
</style>
