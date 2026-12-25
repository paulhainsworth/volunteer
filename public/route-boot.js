(function () {
  try {
    var path = location.pathname;
    if (path.endsWith('/index.html')) {
      path = path.slice(0, -'/index.html'.length) || '/';
    } else if (path.endsWith('.html')) {
      path = path.slice(0, -'.html'.length);
    }
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    if (!path) path = '/';
    if (location.hash && location.hash !== '#') return;
    if (path === '/kids') {
      location.hash = '/kids';
      return;
    }
    if (path === '/board') {
      location.hash = '/board';
      return;
    }
    if (['/for-clubs', '/bike-race-volunteers', '/bike-race-volunteer-timeline', '/volunteer-shift-description', '/volunteer-reminder-emails'].includes(path)) {
      location.hash = path;
      return;
    }
    if (path === '/privacy') {
      location.hash = '/privacy';
      return;
    }
    if (path === '/contacts') {
      var contactsEnd = new Date('2027-04-18T23:59:59.999-07:00').getTime();
      if (Date.now() <= contactsEnd) {
        location.hash = '/contacts';
      } else {
        // Outside the race-day window, send visitors to the club's contact page (CLUB_CONTACT_URL).
        location.replace('https://berkeleybikeclub.org/contact');
      }
    }
  } catch (e) {}
})();
