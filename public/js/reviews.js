/* FastLang reviews: the reviews page (#rv_app) and the home-page teaser (#rv_home). All text is inserted as text, never HTML. */
(function () {
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; }
  function stars(n, big) {
    var s = el('span', 'rv_stars'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', n + ' out of 5 stars');
    for (var i = 1; i <= 5; i++) s.appendChild(el('span', i <= Math.round(n) ? 'on' : 'off', '\u2605'));
    return s;
  }
  function when(ts) { try { return new Date(ts).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch (e) { return ''; } }
  function api(url, opt) {
    opt = opt || {}; opt.credentials = 'same-origin';
    if (opt.body) opt.headers = { 'Content-Type': 'application/json' };
    return fetch(url, opt).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; }); });
  }
  function card(r) {
    var li = el('li', 'rv_item' + (r.mine ? ' mine' : ''));
    var head = el('div', 'rv_head');
    head.appendChild(el('div', 'rv_av', (r.name || '?').trim().charAt(0).toUpperCase()));
    var who = el('div', 'rv_who'); who.appendChild(el('b', '', r.name));
    who.appendChild(el('small', '', when(r.ts) + (r.edited ? ' \u00B7 edited' : '')));
    head.appendChild(who); head.appendChild(stars(r.rating));
    li.appendChild(head);
    li.appendChild(el('p', 'rv_text', r.text));
    if (r.courseName || r.mine) {
      var tags = el('div', 'rv_tags');
      if (r.courseName) tags.appendChild(el('span', 'rv_tag', r.courseName));
      if (r.mine) tags.appendChild(el('span', 'rv_tag you', 'Your review'));
      li.appendChild(tags);
    }
    return li;
  }

  /* ---------- home-page teaser: top 3 reviews, hidden when there are none ---------- */
  var home = document.getElementById('rv_home');
  if (home) {
    api('/api/reviews?sort=top&limit=3').then(function (x) {
      if (!x.ok || !x.d.reviews || !x.d.reviews.length) return;
      var grid = home.querySelector('.rv_home_grid'); grid.textContent = '';
      x.d.reviews.forEach(function (r) { var c = card(r); c.classList.remove('mine'); grid.appendChild(c); });
      var sub = home.querySelector('.rv_home_sub');
      if (sub) sub.textContent = x.d.summary.avg + ' out of 5 from ' + x.d.summary.count + ' review' + (x.d.summary.count === 1 ? '' : 's');
      home.hidden = false;
    }).catch(function () {});
  }


  /* ---------- course page: summary and the best reviews for one course ---------- */
  var cr = document.getElementById('rv_course_box');
  if (cr) {
    var cid = cr.getAttribute('data-course');
    api('/api/reviews?course=' + encodeURIComponent(cid) + '&sort=top&limit=3').then(function (x) {
      cr.textContent = '';
      var d = x.d || {};
      if (!x.ok || !d.summary || !d.summary.count) {
        var p0 = el('div', 'panel_text'); p0.appendChild(el('p', '', 'No reviews for this course yet.'));
        var l0 = el('p'); var a0 = el('a', '', 'Be the first to write one \u2192'); a0.href = 'reviews.html?course=' + encodeURIComponent(cid); l0.appendChild(a0); p0.appendChild(l0); cr.appendChild(p0); return;
      }
      var head = el('div', 'rv_course_head'); head.appendChild(el('b', 'rv_avg_num', d.summary.avg.toFixed(1)));
      head.appendChild(stars(d.summary.avg)); head.appendChild(el('span', '', d.summary.count + ' review' + (d.summary.count === 1 ? '' : 's')));
      cr.appendChild(head);
      var ul = el('ul', 'rv_list'); d.reviews.forEach(function (r) { var c = card(r); c.classList.remove('mine'); ul.appendChild(c); }); cr.appendChild(ul);
      var more = el('p'); var a = el('a', '', 'Read all reviews \u2192'); a.href = 'reviews.html?course=' + encodeURIComponent(cid); more.appendChild(a); cr.appendChild(more);
    }).catch(function () { cr.textContent = ''; });
  }

  /* ---------- reviews page ---------- */
  var app = document.getElementById('rv_app');
  if (!app) return;
  var $ = function (id) { return document.getElementById(id); };
  var PAGE = 10, state = { course: '', sort: 'new', offset: 0, loggedIn: false, mine: null, rating: 0 };

  var courseSel = $('rv_f_course'), sortSel = $('rv_f_sort'), formCourse = $('rv_course');
  var list = $('rv_list'), more = $('rv_more'), formBox = $('rv_formbox');

  function fillCourses(names) {
    names.forEach(function (c) {
      [courseSel, formCourse].forEach(function (sel) { var o = el('option', '', c.name); o.value = c.id; sel.appendChild(o); });
    });
  }
  fetch('data/catalog.json').then(function (r) { return r.json(); }).then(function (cat) {
    fillCourses(Object.keys(cat.courses).map(function (id) { return { id: id, name: cat.courses[id].name }; }));
    var want = new URLSearchParams(location.search).get('course');
    if (want && cat.courses[want]) { courseSel.value = want; state.course = want; }
    load(true);
  }).catch(function () { load(true); });

  function renderSummary(s) {
    $('rv_avg_num').textContent = s.count ? s.avg.toFixed(1) : '\u2013';
    var holder = $('rv_avg_stars'); holder.textContent = ''; holder.appendChild(stars(s.avg));
    $('rv_avg_count').textContent = s.count ? s.count + ' review' + (s.count === 1 ? '' : 's') : 'No reviews yet';
    var bars = $('rv_bars'); bars.textContent = '';
    for (var star = 5; star >= 1; star--) {
      var n = s.dist[star - 1], pct = s.count ? Math.round(n / s.count * 100) : 0;
      var li = el('li', 'rv_bar'); li.appendChild(el('b', '', String(star)));
      var track = el('i'); var fill = el('span'); fill.style.width = pct + '%'; track.appendChild(fill); li.appendChild(track);
      li.appendChild(el('em', '', String(n))); bars.appendChild(li);
    }
  }

  function load(reset) {
    if (reset) state.offset = 0;
    var q = '/api/reviews?limit=' + PAGE + '&offset=' + state.offset + '&sort=' + state.sort + (state.course ? '&course=' + encodeURIComponent(state.course) : '');
    more.hidden = true;
    api(q).then(function (x) {
      if (!x.ok) {
        if (reset) { list.textContent = ''; var e = el('li', 'rv_empty'); e.appendChild(el('h3', '', 'Reviews are not available right now')); e.appendChild(el('p', '', x.d.error || 'Please try again in a moment.')); list.appendChild(e); }
        return;
      }
      var d = x.d;
      state.loggedIn = d.loggedIn; state.mine = d.mine;
      renderSummary(d.summary);
      if (reset) list.textContent = '';
      if (!d.reviews.length && reset) {
        var em = el('li', 'rv_empty'); em.appendChild(el('h3', '', state.course ? 'No reviews for this course yet' : 'No reviews yet'));
        em.appendChild(el('p', '', 'Be the first to share how learning with FastLang is going.')); list.appendChild(em);
      }
      d.reviews.forEach(function (r) { list.appendChild(card(r)); });
      state.offset += d.reviews.length;
      more.hidden = !d.hasMore;
      renderForm();
    }).catch(function () {
      if (reset) { list.textContent = ''; var e = el('li', 'rv_empty'); e.appendChild(el('h3', '', 'Could not reach the server')); e.appendChild(el('p', '', 'Start it with "node server.js" and reload this page.')); list.appendChild(e); }
    });
  }

  courseSel.addEventListener('change', function () { state.course = courseSel.value; load(true); });
  sortSel.addEventListener('change', function () { state.sort = sortSel.value; load(true); });
  $('rv_more_btn').addEventListener('click', function () { load(false); });

  /* ---------- write / edit form ---------- */
  var built = false, pickBtns = [], textarea, counter, msg, saveBtn, delBtn;
  function setRating(n) {
    state.rating = n;
    pickBtns.forEach(function (b, i) { b.classList.toggle('on', i < n); b.setAttribute('aria-checked', i + 1 === n ? 'true' : 'false'); });
  }
  function say(text, ok) { msg.textContent = text || ''; msg.className = 'rv_msg ' + (ok ? 'ok' : 'bad'); }

  function renderForm() {
    if (!state.loggedIn) {
      formBox.textContent = '';
      var box = el('div', 'rv_login');
      box.appendChild(el('h3', '', 'Write a review'));
      box.appendChild(el('p', '', 'Everyone can read reviews. To write one, log in or create a free account.'));
      var a1 = el('a', 'rv_btn', 'Log in'); a1.href = 'login.html?next=' + encodeURIComponent('/reviews.html');
      var a2 = el('a', 'rv_btn_alt', 'Register'); a2.href = 'register.html';
      var row = el('div', 'rv_row'); row.appendChild(a1); row.appendChild(a2); box.appendChild(row);
      formBox.appendChild(box); built = false; return;
    }
    if (!built) buildForm();
    $('rv_form_title').textContent = state.mine ? 'Your review' : 'Write a review';
    saveBtn.textContent = state.mine ? 'Update review' : 'Post review';
    delBtn.hidden = !state.mine;
    if (state.mine && document.activeElement !== textarea && !textarea.dataset.dirty) {
      textarea.value = state.mine.text; formCourse.value = state.mine.course || ''; setRating(state.mine.rating); updateCount();
    }
  }
  function updateCount() { counter.textContent = textarea.value.length + ' / 1000'; }

  function buildForm() {
    formBox.textContent = '';
    var form = el('form', 'rv_form'); form.noValidate = true;
    var h = el('h3'); h.id = 'rv_form_title'; form.appendChild(h);
    form.appendChild(el('label', '', 'Your rating'));
    var pick = el('div', 'rv_pick'); pick.setAttribute('role', 'radiogroup'); pick.setAttribute('aria-label', 'Rating');
    for (var i = 1; i <= 5; i++) (function (n) {
      var b = el('button', '', '\u2605'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', n + (n === 1 ? ' star' : ' stars'));
      b.addEventListener('click', function () { setRating(n); });
      pick.appendChild(b); pickBtns.push(b);
    })(i);
    form.appendChild(pick);
    var l2 = el('label', '', 'About which course? (optional)'); l2.htmlFor = 'rv_course_clone';
    form.appendChild(l2); formCourse.hidden = false; formCourse.id = 'rv_course_clone'; form.appendChild(formCourse);
    var l3 = el('label', '', 'Your review'); l3.htmlFor = 'rv_text'; form.appendChild(l3);
    textarea = el('textarea'); textarea.id = 'rv_text'; textarea.maxLength = 1000; textarea.placeholder = 'What do you like? What could be better?';
    textarea.addEventListener('input', function () { textarea.dataset.dirty = '1'; updateCount(); });
    form.appendChild(textarea);
    counter = el('div', 'rv_count', '0 / 1000'); form.appendChild(counter);
    msg = el('div', 'rv_msg'); msg.setAttribute('role', 'status'); form.appendChild(msg);
    var row = el('div', 'rv_row');
    saveBtn = el('button', 'rv_btn', 'Post review'); saveBtn.type = 'submit';
    delBtn = el('button', 'rv_btn_alt rv_btn_danger', 'Delete'); delBtn.type = 'button'; delBtn.hidden = true;
    row.appendChild(saveBtn); row.appendChild(delBtn); form.appendChild(row);
    formBox.appendChild(form); built = true;

    form.addEventListener('submit', function (e) {
      e.preventDefault(); say('');
      if (!state.rating) return say('Please choose 1 to 5 stars.');
      if (textarea.value.trim().length < 5) return say('Please write at least 5 characters.');
      saveBtn.disabled = true;
      api('/api/reviews', { method: 'POST', body: JSON.stringify({ rating: state.rating, text: textarea.value, course: formCourse.value }) }).then(function (x) {
        saveBtn.disabled = false;
        if (!x.ok) return say(x.d.error || 'Could not save your review.');
        delete textarea.dataset.dirty; say(x.status === 201 ? 'Thank you! Your review is live.' : 'Your review was updated.', true);
        load(true);
      }).catch(function () { saveBtn.disabled = false; say('Could not reach the server.'); });
    });
    delBtn.addEventListener('click', function () {
      if (!confirm('Delete your review?')) return;
      api('/api/reviews', { method: 'DELETE' }).then(function (x) {
        if (!x.ok) return say(x.d.error || 'Could not delete.');
        state.mine = null; textarea.value = ''; setRating(0); delete textarea.dataset.dirty; updateCount(); say('Your review was deleted.', true); load(true);
      }).catch(function () { say('Could not reach the server.'); });
    });
  }
})();
