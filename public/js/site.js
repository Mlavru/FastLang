/* Small site-wide helpers: header search, newsletter box, footer year, event dates, register prefill. */
(function () {
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  /* footer year */
  all('#fl_year').forEach(function (y) { y.textContent = new Date().getFullYear(); });

  /* search: sends the visitor to the course list, filtered by what they typed */
  all('#search_form, .header_search_form').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = form.querySelector('input[type=search]'), q = inp ? inp.value.trim() : '';
      if (q) location.href = 'courses.html?q=' + encodeURIComponent(q);
    });
  });
  if (/courses\.html$/.test(location.pathname)) {
    var q = (new URLSearchParams(location.search).get('q') || '').trim().toLowerCase();
    var row = document.querySelector('.courses_row');
    if (q && row) {
      var shown = 0;
      all('.course_col').forEach(function (col) {
        var hit = col.textContent.toLowerCase().indexOf(q) !== -1;
        col.style.display = hit ? '' : 'none'; if (hit) shown++;
      });
      var note = document.createElement('div');
      note.className = 'fl_search_note';
      note.appendChild(document.createTextNode((shown ? shown + ' course' + (shown === 1 ? '' : 's') + ' for \u201C' : 'No courses match \u201C') + new URLSearchParams(location.search).get('q') + '\u201D. '));
      var a = document.createElement('a'); a.href = 'courses.html'; a.textContent = 'Show all courses'; note.appendChild(a);
      row.parentNode.insertBefore(note, row);
    }
  }

  /* footer newsletter box */
  var nf = document.getElementById('newsletter_form');
  if (nf) nf.addEventListener('submit', function (e) {
    e.preventDefault();
    var box = document.createElement('div'); box.className = 'fl_thanks'; box.textContent = 'Thanks for subscribing!';
    nf.parentNode.replaceChild(box, nf);
  });

  /* events on the home page are always in the near future: data-event-in="7" means "a week from today" */
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  all('[data-event-in]').forEach(function (ev) {
    var d = new Date(Date.now() + parseInt(ev.getAttribute('data-event-in'), 10) * 864e5);
    var day = ev.querySelector('.event_day'), mon = ev.querySelector('.event_month');
    if (day) day.textContent = d.getDate(); if (mon) mon.textContent = MONTHS[d.getMonth()];
  });

  /* the home-page sign-up box sends name and e-mail on to the register page */
  if (/register\.html$/.test(location.pathname)) {
    var p = new URLSearchParams(location.search);
    ['name', 'email'].forEach(function (k) { var i = document.getElementById(k); if (i && p.get(k) && !i.value) i.value = p.get(k); });
  }
})();
