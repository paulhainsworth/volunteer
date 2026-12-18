<script>
  /** A small line icon drawn in the current text color. Decorative: the text beside it carries the meaning. */
  export let name;

  const paths = {
    // A finish-line arch.
    race: 'M3 5h18v5H3zM6 10v10M18 10v10',
    calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
    timer: 'M12 8a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 12v3M10 2h4M12 2v3',
    pin: 'M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12zM12 7a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    meet: 'M5 21V3M5 4h12l-3 4 3 4H5',
    people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
    alert: 'M12 3 2 20h20L12 3zM12 10v4M12 17h.01',
    leader: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
    list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
    chart: 'M4 20h16M7 20v-6M12 20V6M17 20v-9',
    target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01',
    mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  };
</script>

<svg class="icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"
  fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
  <path d={paths[name]} />
</svg>

<style>
  .icon {
    flex-shrink: 0;
    width: 1em;
    height: 1em;
  }
</style>
