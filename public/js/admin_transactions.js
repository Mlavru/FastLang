/* Admin transaction log: every payment attempt, totals, filters and a CSV export. Only accounts listed in ADMIN_EMAILS can load it. */
(function () {
  var root = document.getElementById('ad_app');
  if (!root) return;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(c) { return '$' + (c / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function $(id) { return document.getElementById(id); }
  var PAGE = 20, all = [], sum = null, page = 0, f = { status: '', course: '', q: '' };

  function load() {
    fetch('/api/payments/admin', { credentials: 'same-origin' }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, d: d }; }); }).then(function (x) {
      if (x.status === 401) { root.innerHTML = '<div class="tx_wrap"><div class="tx_empty"><h3>Log in to continue</h3><p>This page is for FastLang admins.</p><a class="ck_btn" href="login.html?next=' + encodeURIComponent('/admin_transactions.html') + '">Log in</a></div></div>'; return; }
      if (!x.ok) { root.innerHTML = '<div class="tx_wrap"><div class="tx_empty"><h3>Admins only</h3><p>' + esc(x.d.error || 'You do not have access to this page.') + '</p></div></div>'; return; }
      all = x.d.transactions; sum = x.d; build();
    }).catch(function () { root.innerHTML = '<div class="tx_wrap"><div class="tx_empty"><h3>Could not reach the server</h3></div></div>'; });
  }

  function build() {
    var s = sum.summary, days = [], i, d = new Date();
    for (i = 29; i >= 0; i--) { var k = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); days.push({ k: k, v: s.byDay[k] || 0 }); }
    var max = Math.max.apply(null, days.map(function (x) { return x.v; }).concat([1]));
    var courses = Object.keys(s.byCourse);
    root.innerHTML =
      '<div class="tx_stats">' +
      '<div class="tx_stat"><b>' + money(s.net) + '</b><span>net revenue</span></div>' +
      '<div class="tx_stat"><b>' + s.paidCount + '</b><span>successful payments</span></div>' +
      '<div class="tx_stat"><b>' + money(s.avgOrder) + '</b><span>average order</span></div>' +
      '<div class="tx_stat"><b>' + s.customers + '</b><span>paying customers</span></div>' +
      '<div class="tx_stat"><b>' + s.failedCount + '</b><span>failed attempts</span></div>' +
      '<div class="tx_stat"><b>' + s.refundedCount + '</b><span>refunds (' + money(s.refunded) + ')</span></div></div>' +
      '<div class="tx_two"><div class="tx_card"><h3>Revenue, last 30 days</h3><div class="tx_bars">' + days.map(function (x) { return '<span title="' + esc(x.k) + ': ' + money(x.v) + '" style="height:' + Math.max(2, Math.round(x.v / max * 100)) + '%"></span>'; }).join('') + '</div><div class="tx_axis"><span>' + esc(days[0].k) + '</span><span>' + esc(days[29].k) + '</span></div></div>' +
      '<div class="tx_card"><h3>By course</h3><table class="tx_bycourse">' + (courses.length ? courses.map(function (c) { var b = s.byCourse[c]; return '<tr><td>' + esc(b.name) + '</td><td class="n" style="text-align:right">' + b.count + ' &times;</td><td style="text-align:right"><b>' + money(b.revenue) + '</b></td></tr>'; }).join('') : '<tr><td>No sales yet</td></tr>') + '</table></div></div>' +
      '<div class="tx_filters"><label>Status<select id="ad_status"><option value="">All</option><option value="paid">Paid</option><option value="failed">Failed</option><option value="refunded">Refunded</option></select></label>' +
      '<label>Course<select id="ad_course"><option value="">All courses</option>' + Object.keys(all.reduce(function (m, t) { m[t.course] = t.courseName; return m; }, {})).map(function (c) { var nm = (all.filter(function (t) { return t.course === c; })[0] || {}).courseName; return '<option value="' + esc(c) + '">' + esc(nm) + '</option>'; }).join('') + '</select></label>' +
      '<label class="grow">Search<input id="ad_q" placeholder="Name, e-mail or transaction ID"></label>' +
      '<a class="ck_btn alt" href="/api/payments/admin.csv" download>Export CSV</a></div>' +
      '<div class="tx_wrap"><table class="tx_table"><thead><tr><th>Date</th><th>Transaction</th><th>Customer</th><th>Course</th><th>Card</th><th class="n">Amount</th><th>Status</th><th>E-mail</th></tr></thead><tbody id="ad_rows"></tbody></table><div class="tx_pager"><span id="ad_info"></span><span><button class="tx_act" id="ad_prev">&larr; Newer</button><button class="tx_act" id="ad_next">Older &rarr;</button></span></div></div>' +
      '<p style="font-size:12px;color:#999;margin-top:12px">Stored in ' + esc(sum.storage) + '. Showing up to 2,000 of ' + sum.total + ' records. Card numbers are never stored, only the brand and last four digits.</p>';
    $('ad_status').addEventListener('change', function () { f.status = this.value; page = 0; rows(); });
    $('ad_course').addEventListener('change', function () { f.course = this.value; page = 0; rows(); });
    $('ad_q').addEventListener('input', function () { f.q = this.value.trim().toLowerCase(); page = 0; rows(); });
    $('ad_prev').addEventListener('click', function () { if (page > 0) { page--; rows(); } });
    $('ad_next').addEventListener('click', function () { page++; rows(); });
    rows();
  }

  function rows() {
    var list = all.filter(function (t) {
      return (!f.status || t.status === f.status) && (!f.course || t.course === f.course) &&
        (!f.q || (t.name + ' ' + t.email + ' ' + t.id).toLowerCase().indexOf(f.q) !== -1);
    });
    var pages = Math.max(1, Math.ceil(list.length / PAGE)); if (page >= pages) page = pages - 1;
    var slice = list.slice(page * PAGE, page * PAGE + PAGE);
    $('ad_rows').innerHTML = slice.length ? slice.map(function (t) {
      return '<tr><td>' + esc(new Date(t.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })) + '</td><td class="mono">' + esc(t.id) + '</td><td>' + esc(t.name) + '<small>' + esc(t.email) + '</small></td>' +
        '<td>' + esc(t.courseName) + (t.promo ? '<small>Promo ' + esc(t.promo) + ' (-' + t.discountPct + '%)</small>' : '') + '</td><td>' + esc(t.brand) + ' &bull;&bull;&bull;&bull; ' + esc(t.last4) + '</td>' +
        '<td class="n">' + money(t.amount) + '</td><td><span class="tx_pill ' + esc(t.status) + '">' + esc(t.status) + '</span>' + (t.reason ? '<small>' + esc(t.reason) + '</small>' : '') + '</td>' +
        '<td>' + (t.emailStatus ? '<span class="tx_pill ' + (t.emailStatus === 'sent' ? 'paid' : t.emailStatus === 'failed' ? 'failed' : 'refunded') + '" title="' + esc((t.emailTo || '') + (t.emailError ? ' - ' + t.emailError : '')) + '">' + esc(t.emailStatus) + '</span>' + (t.status !== 'failed' ? '<small><a href="/api/payments/admin/email?id=' + encodeURIComponent(t.id) + '" target="_blank" rel="noopener">view e-mail</a></small>' : '') : '') + '</td></tr>';
    }).join('') : '<tr><td colspan="8"><div class="tx_empty">No transactions match.</div></td></tr>';
    $('ad_info').textContent = list.length ? (page * PAGE + 1) + '-' + (page * PAGE + slice.length) + ' of ' + list.length : '0 results';
    $('ad_prev').disabled = page === 0; $('ad_next').disabled = page >= pages - 1;
  }
  load();
})();
