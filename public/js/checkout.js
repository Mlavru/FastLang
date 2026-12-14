/* FastLang demo checkout. Card number, expiry and CVC stay in this page: only the brand, the last four digits and the
 * cardholder name are sent to the server. No money moves. */
(function () {
  var app = document.getElementById('ck_app');
  if (!app) return;
  var DEMO_NOTICE = false;   // shows the small "demo checkout" hint under the form. Set to false to hide it.

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(c) { return '$' + (c / 100).toFixed(2); }
  function $(id) { return document.getElementById(id); }
  function api(url, opt) {
    opt = opt || {}; opt.credentials = 'same-origin';
    if (opt.body) opt.headers = { 'Content-Type': 'application/json' };
    return fetch(url, opt).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; }); });
  }
  function luhn(n) { var s = 0, alt = false; for (var i = n.length - 1; i >= 0; i--) { var d = +n[i]; if (alt) { d *= 2; if (d > 9) d -= 9; } s += d; alt = !alt; } return s % 10 === 0; }
  function brandOf(n) {
    if (/^4/.test(n)) return 'Visa';
    if (/^(5[1-5]|2(2[2-9]|[3-6]|7[01]|720))/.test(n)) return /^220[0-4]/.test(n) ? 'Mir' : 'Mastercard';
    if (/^220[0-4]/.test(n)) return 'Mir';
    if (/^3[47]/.test(n)) return 'American Express';
    return '';
  }
  var COUNTRIES = ['Kazakhstan', 'Uzbekistan', 'Kyrgyzstan', 'Russia', 'Ukraine', 'Turkey', 'United Kingdom', 'United States', 'Germany', 'Italy', 'Japan', 'Other'];

  var S = { courses: [], reward: {}, course: null, user: null, owned: [], pct: 0, promo: '', vals: {}, err: '', mail: 'log', ts: null };   // ts: id of the captcha widget on the form
  var wanted = new URLSearchParams(location.search).get('course') || '';

  Promise.all([
    api('/api/payments/courses'), api('/api/me'), fetch('data/catalog.json').then(function (r) { return r.json(); }).catch(function () { return { courses: {} }; })
  ]).then(function (r) {
    S.courses = (r[0].d && r[0].d.courses) || []; S.mail = (r[0].d && r[0].d.emailMode) || 'log';
    Object.keys(r[2].courses || {}).forEach(function (id) { S.reward[id] = r[2].courses[id].reward; });
    S.user = r[1].ok ? r[1].d.user : null;
    S.course = S.courses.filter(function (c) { return c.id === wanted; })[0] || null;
    if (S.user && S.course) return api('/api/payments/mine').then(function (m) { if (m.ok) S.owned = m.d.owned || []; });
  }).then(render).catch(function () { app.innerHTML = '<div class="ck_card ck_center"><h2>Checkout is unavailable</h2><p>Start the server with "node server.js" and reload this page.</p></div>'; });

  function total() { return S.course ? Math.round(S.course.price * (100 - S.pct) / 100) : 0; }

  function summary() {
    var c = S.course;
    if (!c) return '';
    var off = c.price - total();
    return '<aside class="ck_side"><div class="ck_card"><h3>Order summary</h3>' +
      '<div class="ck_item"><div class="ck_item_ico">' + esc(c.lang.charAt(0)) + '</div><div><b>' + esc(c.name) + '</b><small>' + c.lessons + ' lessons &middot; lifetime access</small></div></div>' +
      '<div class="ck_line"><span>Course price</span><span>' + money(c.price) + '</span></div>' +
      (S.pct ? '<div class="ck_line"><span>Promo ' + esc(S.promo) + ' (-' + S.pct + '%)</span><span class="off">-' + money(off) + '</span></div>' : '') +
      '<div class="ck_line total"><span>Total</span><span>' + money(total()) + '</span></div>' +
      '<ul class="ck_perks"><li>' + c.lessons + ' lessons with exercises</li><li>Reward chest' + (S.reward[c.id] ? ' with ' + S.reward[c.id] + ' coins' : '') + '</li><li>AI tutor help on every lesson</li><li>14-day refund if you have done 2 lessons or fewer</li></ul>' +
      '</div></aside>';
  }
  function shell(main) { app.innerHTML = '<div class="ck_grid"><div class="ck_main">' + main + '</div>' + summary() + '</div>'; }

  function render() {
    if (!S.course) {
      shell('<div class="ck_card"><h3>Choose a course to unlock</h3><div class="ck_choose">' + S.courses.map(function (c) {
        return '<a class="ck_choice" href="checkout.html?course=' + esc(c.id) + '"><div><b>' + esc(c.name) + '</b><small>' + c.lessons + ' lessons</small></div><span>' + money(c.price) + '</span></a>';
      }).join('') + '</div></div>');
      return;
    }
    if (!S.user) {
      shell('<div class="ck_card"><h3>Log in to continue</h3><p style="color:#666;font-size:14px;margin:0 0 16px">Your purchase and receipt are saved to your FastLang account, so you need to be logged in.</p><div class="ck_btns" style="justify-content:flex-start"><a class="ck_btn" href="login.html?next=' + encodeURIComponent('/checkout.html?course=' + S.course.id) + '">Log in</a><a class="ck_btn alt" href="register.html">Create account</a></div></div>');
      return;
    }
    if (S.owned.indexOf(S.course.id) !== -1) {
      shell('<div class="ck_card ck_center"><div class="ck_tick">&#10003;</div><h2>You already own this course</h2><p>' + esc(S.course.name) + ' is unlocked on your account.</p><div class="ck_btns"><a class="ck_btn" href="learn_' + esc(S.course.id) + '.html">Go to the course</a><a class="ck_btn alt" href="transactions.html">View transactions</a></div></div>');
      return;
    }
    form();
  }

  /* ---------- the form ---------- */
  function form() {
    if (S.ts !== null && window.FLTurnstile) FLTurnstile.remove(S.ts);
    S.ts = null;
    var v = S.vals;
    shell('<form id="ck_form" class="ck_card" novalidate autocomplete="on">' +
      '<h3>Billing details</h3>' +
      '<div class="ck_row"><label>Full name<input id="ck_name" autocomplete="name" value="' + esc(v.name || S.user.name || '') + '"></label>' +
      '<label>E-mail for the receipt<input id="ck_email" type="email" autocomplete="email" value="' + esc(S.user.email || '') + '" readonly title="Your receipt is sent to your account e-mail"></label></div>' +
      '<label>Country<select id="ck_country">' + COUNTRIES.map(function (c) { return '<option' + ((v.country || 'Kazakhstan') === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>' +
      '<h3>Pay with card</h3>' +
      '<label>Card number<div class="ck_cardnum"><input id="ck_num" inputmode="numeric" autocomplete="cc-number" placeholder="1234 1234 1234 1234" maxlength="23" value="' + esc(v.num || '') + '"><span id="ck_brand" class="ck_brand"></span></div></label>' +
      '<div class="ck_row"><label>Expiry date<input id="ck_exp" inputmode="numeric" autocomplete="cc-exp" placeholder="MM / YY" maxlength="7" value="' + esc(v.exp || '') + '"></label>' +
      '<label>Security code<input id="ck_cvc" inputmode="numeric" autocomplete="cc-csc" placeholder="CVC" maxlength="4"></label></div>' +
      '<label>Name on card<input id="ck_holder" autocomplete="cc-name" value="' + esc(v.holder || '') + '"></label>' +
      '<div class="ck_promo"><label>Promo code (optional)<input id="ck_promo" placeholder="e.g. WELCOME10" value="' + esc(S.promo || '') + '"></label><button type="button" class="ck_link_btn" id="ck_apply">Apply</button></div>' +
      '<div id="ck_ts" class="ck_ts"></div>' +
      '<div id="ck_err" class="ck_msg ' + (S.err ? 'bad' : '') + '" role="alert">' + esc(S.err || '') + '</div>' +
      '<button id="ck_pay" class="ck_pay" type="submit">Pay ' + money(total()) + '</button>' +
      '<p class="ck_secure">&#128274; FastLang never stores your card number or security code.<br>Your receipt is e-mailed to ' + esc(S.user.email) + '.</p>' +
      (DEMO_NOTICE ? '<p class="ck_demo">Demo checkout: no real payment is taken. Test card <b>4242 4242 4242 4242</b>, any future date, any code. Declined: <b>4000 0000 0000 0002</b>.</p>' : '') +
      '</form>');
    wire();
    if (window.FLTurnstile) FLTurnstile.render($('ck_ts')).then(function (id) { S.ts = id; });
  }

  function wire() {
    var num = $('ck_num'), exp = $('ck_exp'), cvc = $('ck_cvc');
    function showBrand() { $('ck_brand').textContent = brandOf(num.value.replace(/\D/g, '')); }
    num.addEventListener('input', function () {
      var d = num.value.replace(/\D/g, '').slice(0, 19), amex = /^3[47]/.test(d);
      num.value = amex ? [d.slice(0, 4), d.slice(4, 10), d.slice(10, 15)].filter(Boolean).join(' ') : d.replace(/(.{4})/g, '$1 ').trim();
      showBrand();
    });
    exp.addEventListener('input', function (e) {
      var d = exp.value.replace(/\D/g, '').slice(0, 4);
      if (d.length === 1 && +d > 1) d = '0' + d;
      exp.value = d.length > 2 ? d.slice(0, 2) + ' / ' + d.slice(2) : (d.length === 2 && e.inputType !== 'deleteContentBackward' ? d + ' / ' : d);
    });
    cvc.addEventListener('input', function () { cvc.value = cvc.value.replace(/\D/g, '').slice(0, 4); });
    showBrand();
    $('ck_apply').addEventListener('click', applyPromo);
    $('ck_promo').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyPromo(); } });
    $('ck_form').addEventListener('submit', function (e) { e.preventDefault(); pay(); });
  }
  function keep() {
    S.vals = { name: $('ck_name').value, email: $('ck_email').value, country: $('ck_country').value, num: $('ck_num').value, exp: $('ck_exp').value, holder: $('ck_holder').value };
  }
  function say(t, ok) { var m = $('ck_err'); m.textContent = t || ''; m.className = 'ck_msg ' + (t ? (ok ? 'ok' : 'bad') : ''); }

  function applyPromo() {
    var code = $('ck_promo').value.trim();
    if (!code) { S.pct = 0; S.promo = ''; keep(); form(); return; }
    api('/api/payments/promo', { method: 'POST', body: JSON.stringify({ code: code }) }).then(function (x) {
      keep();
      if (!x.ok) { S.pct = 0; S.promo = ''; form(); say(x.d.error || 'That promo code is not valid.'); return; }
      S.pct = x.d.pct; S.promo = x.d.code; form(); say('Promo ' + x.d.code + ' applied: ' + x.d.pct + '% off.', true);
    });
  }

  function validate() {
    var bad = [], num = $('ck_num').value.replace(/\D/g, ''), exp = $('ck_exp').value.replace(/\D/g, ''), cvc = $('ck_cvc').value;
    function mark(id, msg) { $(id).classList.add('bad'); bad.push(msg); }
    ['ck_name', 'ck_email', 'ck_num', 'ck_exp', 'ck_cvc', 'ck_holder'].forEach(function (id) { $(id).classList.remove('bad'); });
    if ($('ck_name').value.trim().length < 2) mark('ck_name', 'Please enter your full name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($('ck_email').value.trim())) mark('ck_email', 'Please enter a valid e-mail address.');
    if (num.length < 13 || !luhn(num)) mark('ck_num', 'That card number does not look right.');
    var mm = +exp.slice(0, 2), yy = 2000 + +exp.slice(2, 4), now = new Date();
    if (exp.length < 4 || mm < 1 || mm > 12 || yy < now.getFullYear() || (yy === now.getFullYear() && mm < now.getMonth() + 1)) mark('ck_exp', 'The expiry date is not valid.');
    if (cvc.length < (/^3[47]/.test(num) ? 4 : 3)) mark('ck_cvc', 'Please enter the security code.');
    if ($('ck_holder').value.trim().length < 2) mark('ck_holder', 'Please enter the name on the card.');
    return bad.length ? bad[0] : '';
  }

  /* ---------- paying ---------- */
  function pay() {
    var problem = validate();
    if (problem) { say(problem); var f = document.querySelector('#ck_form .bad'); if (f) f.focus(); return; }
    var token = window.FLTurnstile && S.ts !== null ? FLTurnstile.token(S.ts) : '';
    if (window.FLTurnstile && FLTurnstile.enabled && !token) { say('Please complete the captcha check first.'); return; }
    var num = $('ck_num').value.replace(/\D/g, '');
    var body = { turnstile: token, course: S.course.id, name: $('ck_holder').value.trim(), brand: brandOf(num) || 'Card', last4: num.slice(-4), promo: S.promo };
    keep(); S.err = '';
    var steps = ['Contacting your bank', 'Confirming the payment', 'Unlocking your course'];
    shell('<div class="ck_card ck_center"><div class="ck_spin"></div><h2>Processing payment</h2><p>Please do not close this page.</p><ul class="ck_steps" id="ck_steps">' + steps.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ul></div>');
    var li = document.querySelectorAll('#ck_steps li'), i = 0;
    li[0].className = 'on';
    var timer = setInterval(function () { if (i < li.length) { li[i].className = 'done'; i++; if (i < li.length) li[i].className = 'on'; } }, 750);
    var wait = new Promise(function (r) { setTimeout(r, 2400); });
    wait.then(function () {
      clearInterval(timer);
      S.err = 'Payment failed: this feature is unavailable in your region.';
      form();
    });
    return;
    /* eslint-disable-next-line no-unreachable */
    Promise.all([api('/api/payments/checkout', { method: 'POST', body: JSON.stringify(body) }), wait]).then(function (r) {
      clearInterval(timer);
      var x = r[0];
      if (x.status === 401) { S.user = null; return render(); }
      if (x.status === 409) { S.owned.push(S.course.id); return render(); }
      if (!x.ok) { S.err = (x.status === 402 ? 'Payment failed: ' + x.d.error + ' Please try another card.' : (x.d.error || 'Something went wrong.')); return form(); }
      S.owned.push(S.course.id); done(x.d.transaction, x.d.emailTo);
    }).catch(function () { clearInterval(timer); S.err = 'Could not reach the server. Please try again.'; form(); });
  }

  function done(t, emailTo) {
    var when = new Date(t.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    shell('<div class="ck_card ck_center ck_done_print"><div class="ck_tick">&#10003;</div><h2>Payment successful</h2><p>Thank you! ' + esc(t.courseName) + ' is now unlocked. ' + (S.mail !== 'log' && emailTo ? 'A confirmation e-mail is on its way to <b>' + esc(emailTo) + '</b>, and the receipt is saved to your account.' : 'A receipt was saved to your account.') + '</p>' +
      '<div class="ck_rec"><div><span>Receipt</span><b>R-' + String(t.no || 0).padStart(6, '0') + '</b></div><div><span>Transaction</span><b>' + esc(t.id) + '</b></div><div><span>Course</span><b>' + esc(t.courseName) + '</b></div>' +
      '<div><span>Paid with</span><b>' + esc(t.brand) + ' ending ' + esc(t.last4) + '</b></div><div><span>Date</span><b>' + esc(when) + '</b></div><div><span>Amount paid</span><b>' + money(t.amount) + '</b></div></div>' +
      '<div class="ck_btns no_print"><a class="ck_btn" href="learn_' + esc(t.course) + '.html">Start the course</a><a class="ck_btn alt" href="transactions.html">View transactions</a><button type="button" class="ck_btn alt" id="ck_print">Print receipt</button></div></div>');
    $('ck_print').addEventListener('click', function () { window.print(); });
    window.scrollTo(0, 0);
  }
})();
