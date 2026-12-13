/* "My transactions": the signed-in learner's payment history, receipts and refunds. */
(function () {
  var root = document.getElementById('tx_app');
  if (!root) return;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(c) { return '$' + (c / 100).toFixed(2); }
  function $(id) { return document.getElementById(id); }
  function api(url, opt) {
    opt = opt || {}; opt.credentials = 'same-origin';
    if (opt.body) opt.headers = { 'Content-Type': 'application/json' };
    return fetch(url, opt).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; }); });
  }
  function rno(t) { return 'R-' + String(t.no || 0).padStart(6, '0'); }
  function when(ms, long) { return new Date(ms).toLocaleString(undefined, long ? { dateStyle: 'long', timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }); }
  var user = null, data = null;

  function load() {
    Promise.all([api('/api/me'), api('/api/payments/mine')]).then(function (r) {
      if (!r[0].ok) {
        root.innerHTML = '<div class="tx_wrap"><div class="tx_empty"><h3>Log in to see your transactions</h3><p>Your purchases and receipts are saved to your account.</p><a class="ck_btn" href="login.html?next=' + encodeURIComponent('/transactions.html') + '">Log in</a></div></div>';
        return;
      }
      user = r[0].d.user; data = r[1].d; render();
    }).catch(function () { root.innerHTML = '<div class="tx_wrap"><div class="tx_empty"><h3>Could not reach the server</h3><p>Start it with "node server.js" and reload this page.</p></div></div>'; });
  }

  function render() {
    var rows = data.transactions, spent = 0, n = 0, ref = 0;
    rows.forEach(function (t) { if (t.status === 'paid') { spent += t.amount; n++; } else if (t.status === 'refunded') ref += t.amount; });
    var h = '<div class="tx_stats"><div class="tx_stat"><b>' + money(spent) + '</b><span>total spent</span></div><div class="tx_stat"><b>' + n + '</b><span>course' + (n === 1 ? '' : 's') + ' purchased</span></div><div class="tx_stat"><b>' + money(ref) + '</b><span>refunded</span></div></div>';
    if (!rows.length) {
      h += '<div class="tx_wrap"><div class="tx_empty"><h3>No transactions yet</h3><p>Introductory and Intermediate courses are free. Advanced courses can be unlocked for $45.</p><a class="ck_btn" href="courses.html">Browse courses</a></div></div>';
    } else {
      h += '<div class="tx_wrap"><table class="tx_table"><thead><tr><th>Date</th><th>Transaction</th><th>Course</th><th>Payment method</th><th class="n">Amount</th><th>Status</th><th></th></tr></thead><tbody>' +
        rows.map(function (t, i) {
          return '<tr><td>' + esc(when(t.createdAt)) + '</td><td class="mono">' + esc(t.id) + '</td><td>' + esc(t.courseName) + (t.promo ? '<small>Promo ' + esc(t.promo) + ' (-' + t.discountPct + '%)</small>' : '') + '</td>' +
            '<td>' + esc(t.brand) + ' &bull;&bull;&bull;&bull; ' + esc(t.last4) + '</td><td class="n">' + money(t.amount) + '</td>' +
            '<td><span class="tx_pill ' + esc(t.status) + '">' + esc(t.status) + '</span>' + (t.status === 'failed' ? '<small>' + esc(t.reason) + '</small>' : '') + '</td>' +
            '<td class="n"><button class="tx_act" data-i="' + i + '">' + (t.status === 'failed' ? 'Details' : 'Receipt') + '</button>' + (t.status === 'paid' && data.emailMode !== 'log' ? '<button class="tx_act" data-mail="' + i + '">Email me</button>' : '') + (t.canRefund ? '<button class="tx_act" data-refund="' + i + '">Refund</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<p style="font-size:13px;color:#888;margin-top:14px">Refunds are available for ' + data.refundDays + ' days after purchase if you have completed ' + data.refundMaxLessons + ' lessons or fewer. See the <a href="terms.html#refunds">refund policy</a>.</p>';
    }
    root.innerHTML = h;
    Array.prototype.forEach.call(root.querySelectorAll('[data-i]'), function (b) { b.addEventListener('click', function () { receipt(rows[+b.getAttribute('data-i')]); }); });
    Array.prototype.forEach.call(root.querySelectorAll('[data-mail]'), function (b) { b.addEventListener('click', function () { mail(rows[+b.getAttribute('data-mail')], b); }); });
    Array.prototype.forEach.call(root.querySelectorAll('[data-refund]'), function (b) { b.addEventListener('click', function () { refund(rows[+b.getAttribute('data-refund')]); }); });
  }

  function mail(t, btn) {
    btn.disabled = true; btn.textContent = 'Sending...';
    api('/api/payments/resend', { method: 'POST', body: JSON.stringify({ id: t.id }) }).then(function (x) {
      var msg = x.ok ? 'Receipt sent to ' + x.d.emailTo : (x.d.error || 'Could not send the e-mail.');
      if (window.FL && FL.toast) FL.toast(msg, x.ok ? '' : 'bad'); else alert(msg);
      btn.disabled = false; btn.textContent = x.ok ? 'Sent \u2713' : 'Email me';
    });
  }

  function refund(t) {
    if (!confirm('Refund ' + t.courseName + ' (' + money(t.amount) + ')? The course will be locked again.')) return;
    api('/api/payments/refund', { method: 'POST', body: JSON.stringify({ id: t.id }) }).then(function (x) {
      if (window.FL && FL.toast) FL.toast(x.ok ? 'Refund issued: ' + money(t.amount) : (x.d.error || 'Could not refund.'), x.ok ? '' : 'bad'); else if (!x.ok) alert(x.d.error);
      load();
    });
  }

  function receipt(t) {
    var failed = t.status === 'failed';
    var m = $('tx_modal');
    m.innerHTML = '<div class="tx_receipt" role="dialog" aria-modal="true" aria-label="Receipt"><h2>' + (failed ? 'Payment attempt' : 'Receipt ' + esc(rno(t))) + '</h2><div class="sub">' + esc(when(t.createdAt, true)) + '</div>' +
      '<div class="ck_rec" style="margin:0 0 16px;max-width:none"><div><span>Transaction</span><b>' + esc(t.id) + '</b></div><div><span>Customer</span><b>' + esc(user.name) + '</b></div><div><span>E-mail</span><b>' + esc(user.email) + '</b></div>' +
      '<div><span>Course</span><b>' + esc(t.courseName) + '</b></div><div><span>Price</span><b>' + money(t.list) + '</b></div>' +
      (t.discountPct ? '<div><span>Promo ' + esc(t.promo) + '</span><b>-' + money(t.list - t.amount) + '</b></div>' : '') +
      '<div><span>' + (failed ? 'Amount (not charged)' : 'Total paid') + '</span><b>' + money(t.amount) + '</b></div><div><span>Payment method</span><b>' + esc(t.brand) + ' ending ' + esc(t.last4) + '</b></div>' +
      '<div><span>Status</span><b>' + esc(t.status) + (failed ? ' - ' + esc(t.reason) : '') + (t.refundedAt ? ' on ' + esc(when(t.refundedAt)) : '') + '</b></div>' +
      (t.emailStatus === 'sent' ? '<div><span>Receipt e-mail</span><b>sent to ' + esc(t.emailTo) + '</b></div>' : '') + '</div>' +
      '<div class="ck_btns no_print"><button class="ck_btn" id="tx_print" type="button">Print</button><button class="ck_btn alt" id="tx_close" type="button">Close</button></div></div>';
    m.hidden = false;
    $('tx_close').focus();
    $('tx_close').addEventListener('click', close);
    $('tx_print').addEventListener('click', function () { window.print(); });
  }
  function close() { $('tx_modal').hidden = true; }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  $('tx_modal').addEventListener('click', function (e) { if (e.target === this) close(); });
  load();
})();
