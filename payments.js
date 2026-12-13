'use strict';
/*
 * FastLang payments (DEMO CHECKOUT). Zero dependencies.
 *
 * After a successful payment a confirmation e-mail is sent to the buyer's ACCOUNT address (read from the users database, never from
 * the checkout form) and the delivery result is saved on the transaction (emailStatus: pending | sent | logged | failed). See mailer.js.
 *
 * No money moves. The checkout page looks like a real one, the server records every attempt in a transaction
 * log and unlocks the paid course, but there is no payment provider behind it.
 *
 *  - The browser only ever sends the card brand, the last four digits and the cardholder name. Full card numbers,
 *    expiry dates and security codes are never sent, never stored and never logged (the server rejects them).
 *  - The price always comes from public/data/catalog.json (courses with a "price"), never from the browser.
 *  - Test cards: any valid number is accepted; a number ending 0002 is declined; one ending 9995 has insufficient funds.
 *  - Storage: MongoDB (collection "transactions") when MONGODB_URI is set, otherwise DATA_DIR/transactions.json.
 *
 * Endpoints
 *  GET  /api/payments/courses       paid courses and prices (public)
 *  POST /api/payments/promo         { code } -> { pct } (public)
 *  GET  /api/payments/mine          my transactions + the paid courses I own (login)
 *  POST /api/payments/checkout      { course, name, brand, last4, promo?, turnstile? }  (captcha token required when Turnstile is on)  -> records a payment attempt (login)
 *  POST /api/payments/refund        { id }  refund my own purchase (14 days, at most 2 lessons done) (login)
 *  POST /api/payments/resend        { id }  e-mail the receipt for one of my paid courses again (login)
 *  GET  /api/payments/admin/email?id=  the receipt e-mail as it was sent, rendered as HTML (admins only)
 *  GET  /api/payments/admin         full transaction log + totals (admins only: ADMIN_EMAILS)
 *  GET  /api/payments/admin.csv     the same log as a CSV download (admins only)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PROMOS = { WELCOME10: 10, STUDENT20: 20 };           // percent off
const REFUND_DAYS = 14, REFUND_MAX_LESSONS = 2;
const BRANDS = ['Visa', 'Mastercard', 'American Express', 'Mir', 'Card'];
const DECLINES = { '0002': 'Your card was declined.', '9995': 'Insufficient funds.' };
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const makeId = ts => 'FL-' + new Date(ts).toISOString().slice(0, 10).replace(/-/g, '') + '-' + Array.from(crypto.randomBytes(6), b => ALPHA[b % ALPHA.length]).join('');

/* ---------- storage ---------- */
function fileTx(dir) {
  const file = path.join(dir, 'transactions.json');
  fs.mkdirSync(dir, { recursive: true });
  let rows = [];
  try { rows = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* first start */ }
  let timer = null;
  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    try { fs.writeFileSync(file + '.tmp', JSON.stringify(rows)); fs.renameSync(file + '.tmp', file); }
    catch (e) { console.error('Could not save transactions:', e.message); }
  }
  const persist = () => { if (!timer) timer = setTimeout(flush, 300); };
  ['SIGTERM', 'SIGINT'].forEach(sig => process.once(sig, () => { flush(); process.exit(0); }));
  return {
    name: 'JSON file (' + file + ')',
    async all() { return rows.slice(); },
    async byUid(uid) { return rows.filter(r => r.uid === uid); },
    async get(id) { return rows.find(r => r.id === id) || null; },
    async insert(t) { t.no = rows.reduce((m, r) => Math.max(m, r.no || 0), 0) + 1; rows.push(t); persist(); return t; },
    async update(id, patch) { const r = rows.find(x => x.id === id); if (r) { Object.assign(r, patch); persist(); } return r || null; }
  };
}
function mongoTx(col) {
  let ready = null;
  const init = () => ready || (ready = col.createIndex({ id: 1 }, { unique: true }).then(() => col.createIndex({ uid: 1, createdAt: -1 })));
  const P = { projection: { _id: 0 } };
  return {
    name: 'MongoDB (transactions)',
    async all() { await init(); return col.find({}, P).sort({ createdAt: -1 }).toArray(); },
    async byUid(uid) { await init(); return col.find({ uid }, P).sort({ createdAt: -1 }).toArray(); },
    async get(id) { await init(); return col.findOne({ id }, P); },
    async insert(t) { await init(); t.no = (await col.countDocuments()) + 1; await col.insertOne({ ...t }); return t; },
    async update(id, patch) { await init(); await col.updateOne({ id }, { $set: patch }); return col.findOne({ id }, P); }
  };
}

/* ---------- the module ---------- */
module.exports = function create(opts) {
  const { store, sendJson, readJson, allow, dataDir, catalog, isAdmin } = opts;
  const verifyCaptcha = opts.verifyCaptcha || (() => Promise.resolve(true));
  const mailer = require('./mailer.js')({ dataDir });
  let db = null;
  const tx = () => db || (db = store.transactionsCollection ? mongoTx(store.transactionsCollection()) : fileTx(dataDir));
  const paid = () => Object.keys(catalog.courses).filter(id => catalog.courses[id].price > 0);
  const cname = id => (catalog.courses[id] ? catalog.courses[id].name : id);
  const owned = rows => [...new Set(rows.filter(r => r.status === 'paid').map(r => r.course))];

  function lessonsDone(user, course) { const c = user.state && user.state.courses && user.state.courses[course]; return c ? c.done.length : 0; }
  function refundCheck(t, user) {
    if (t.status !== 'paid') return 'Only completed payments can be refunded.';
    if (Date.now() - t.createdAt > REFUND_DAYS * 864e5) return 'The ' + REFUND_DAYS + '-day refund window has passed.';
    if (lessonsDone(user, t.course) > REFUND_MAX_LESSONS) return 'Refunds are only available if you have completed ' + REFUND_MAX_LESSONS + ' lessons or fewer.';
    return '';
  }
  const view = (t, user, admin) => {
    const v = {
      id: t.id, no: t.no, course: t.course, courseName: cname(t.course), amount: t.amount, list: t.list, discountPct: t.discountPct || 0, promo: t.promo || '',
      currency: t.currency, status: t.status, reason: t.reason || '', brand: t.brand, last4: t.last4, createdAt: t.createdAt, refundedAt: t.refundedAt || null,
      emailStatus: t.emailStatus || '', emailTo: t.emailTo || ''
    };
    if (user) v.canRefund = !refundCheck(t, user);
    if (admin) { v.name = t.name; v.email = t.email; v.cardholder = t.cardholder; v.emailProvider = t.emailProvider || ''; v.emailAt = t.emailAt || null; v.emailError = t.emailError || ''; v.emailCount = t.emailCount || 0; }
    return v;
  };

  function summary(rows) {
    const s = { gross: 0, refunded: 0, net: 0, paidCount: 0, failedCount: 0, refundedCount: 0, customers: new Set(), byCourse: {}, byDay: {} };
    rows.forEach(r => {
      if (r.status === 'paid') { s.net += r.amount; s.paidCount++; s.gross += r.amount; s.customers.add(r.uid); const c = s.byCourse[r.course] || (s.byCourse[r.course] = { name: cname(r.course), count: 0, revenue: 0 }); c.count++; c.revenue += r.amount; const d = new Date(r.createdAt).toISOString().slice(0, 10); s.byDay[d] = (s.byDay[d] || 0) + r.amount; }
      else if (r.status === 'refunded') { s.gross += r.amount; s.refunded += r.amount; s.refundedCount++; }
      else s.failedCount++;
    });
    s.customers = s.customers.size;
    s.avgOrder = s.paidCount ? Math.round(s.net / s.paidCount) : 0;
    return s;
  }

  // links inside the e-mail: SITE_URL if set, otherwise the address the visitor used
  function baseUrl(req) {
    const env = (process.env.SITE_URL || '').trim(); if (env) return env.replace(/\/+$/, '');
    const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
    return (proto === 'https' ? 'https' : 'http') + '://' + (/^[\w.:-]+$/.test(host) ? host : 'localhost');
  }
  const receiptData = (t, name, base) => ({ tx: t, courseName: cname(t.course), customerName: name, baseUrl: base, refundDays: REFUND_DAYS, refundMaxLessons: REFUND_MAX_LESSONS });
  // send (or re-send) the receipt to the account address and remember what happened on the transaction
  async function emailReceipt(t, user, base) {
    const m = mailer.buildReceipt(receiptData(t, user.name, base));
    const r = await mailer.send({ to: user.email, subject: m.subject, text: m.text, html: m.html }, t.id);
    return tx().update(t.id, { emailStatus: r.status, emailTo: user.email, emailProvider: r.provider, emailAt: Date.now(), emailError: r.error || '', emailCount: (t.emailCount || 0) + 1 });
  }

  const csvCell = v => { v = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  function toCsv(rows) {
    const head = ['transaction_id', 'receipt_no', 'date_utc', 'status', 'customer', 'email', 'course', 'list_price_usd', 'discount_pct', 'promo', 'amount_usd', 'card', 'failure_reason', 'refunded_at_utc', 'email_status', 'email_to'];
    const lines = [head.join(',')];
    rows.forEach(t => lines.push([t.id, 'R-' + String(t.no || 0).padStart(6, '0'), new Date(t.createdAt).toISOString(), t.status, t.name, t.email, cname(t.course), (t.list / 100).toFixed(2), t.discountPct || 0, t.promo || '', (t.amount / 100).toFixed(2), t.brand + ' ending ' + t.last4, t.reason || '', t.refundedAt ? new Date(t.refundedAt).toISOString() : '', t.emailStatus || '', t.emailTo || ''].map(csvCell).join(',')));
    return lines.join('\r\n') + '\r\n';
  }

  async function handle(req, res, pathname, user, ip) {
    const route = pathname.replace(/^\/api\/payments/, '') || '/';

    if (route === '/courses' && req.method === 'GET') {
      return sendJson(res, 200, { currency: 'USD', emailMode: mailer.mode(), promos: Object.keys(PROMOS).length > 0, courses: paid().map(id => ({ id, name: cname(id), price: catalog.courses[id].price * 100, lessons: catalog.courses[id].total, lang: catalog.courses[id].lang })) });
    }

    if (route === '/promo' && req.method === 'POST') {
      if (!allow('promo:' + ip, 30, 10 * 60 * 1000)) return sendJson(res, 429, { error: 'Too many tries. Please wait a moment.' });
      const b = await readJson(req);
      const code = typeof b.code === 'string' ? b.code.trim().toUpperCase().slice(0, 20) : '';
      return PROMOS[code] ? sendJson(res, 200, { code, pct: PROMOS[code] }) : sendJson(res, 404, { error: 'That promo code is not valid.' });
    }

    if (!user) return sendJson(res, 401, { error: 'Please log in first.' });

    if (route === '/mine' && req.method === 'GET') {
      const rows = (await tx().byUid(user.id)).sort((a, b) => b.createdAt - a.createdAt);
      return sendJson(res, 200, { transactions: rows.map(t => view(t, user)), owned: owned(rows), refundDays: REFUND_DAYS, refundMaxLessons: REFUND_MAX_LESSONS, emailMode: mailer.mode() });
    }

    if (route === '/checkout' && req.method === 'POST') {
      if (!allow('pay:' + user.id, 20, 60 * 60 * 1000)) return sendJson(res, 429, { error: 'Too many payment attempts. Try again later.' });
      const b = await readJson(req);
      // full card details must never reach the server
      if (['number', 'cardNumber', 'card_number', 'pan', 'cvc', 'cvv', 'cvc2', 'expiry', 'exp'].some(k => b[k] !== undefined)) return sendJson(res, 400, { error: 'Full card details are never sent to the server.' });
      const course = typeof b.course === 'string' ? b.course : '';
      if (!paid().includes(course)) return sendJson(res, 400, { error: 'This course is not for sale.' });
      const name = typeof b.name === 'string' ? b.name.trim().slice(0, 60) : '';
      const email = String(user.email || '');   // the receipt always goes to the account address stored in the users database
      const brand = BRANDS.includes(b.brand) ? b.brand : 'Card';
      const last4 = typeof b.last4 === 'string' && /^\d{4}$/.test(b.last4) ? b.last4 : '';
      if (name.length < 2) return sendJson(res, 400, { error: 'Please enter the name on the card.' });
      if (!mailer.emailOk(email)) return sendJson(res, 400, { error: 'Your account has no valid e-mail address for the receipt.' });
      if (!last4) return sendJson(res, 400, { error: 'Please enter a valid card number.' });
      const mine = await tx().byUid(user.id);
      if (owned(mine).includes(course)) return sendJson(res, 409, { error: 'You already own this course.', owned: true });
      let promo = '', pct = 0;
      if (typeof b.promo === 'string' && b.promo.trim()) {
        promo = b.promo.trim().toUpperCase().slice(0, 20);
        if (!PROMOS[promo]) return sendJson(res, 400, { error: 'That promo code is not valid.' });
        pct = PROMOS[promo];
      }
      // captcha last, so a token is only used up by an attempt that is really going to be recorded
      if (!(await verifyCaptcha(b.turnstile))) return sendJson(res, 400, { error: 'Captcha check failed. Please try again.', captcha: true });
      const list = catalog.courses[course].price * 100;
      const now = Date.now();
      const t = { id: makeId(now), uid: user.id, name: user.name, email, cardholder: name, course, list, amount: Math.round(list * (100 - pct) / 100), discountPct: pct, promo, currency: 'USD', method: 'card', brand, last4, status: 'paid', reason: '', createdAt: now, emailStatus: 'pending' };
      if (DECLINES[last4]) { t.status = 'failed'; t.reason = DECLINES[last4]; t.emailStatus = ''; }
      await tx().insert(t);
      if (t.status === 'failed') return sendJson(res, 402, { error: t.reason, transaction: view(t, user) });
      // the confirmation e-mail goes out in the background so the buyer never waits for the mail server
      const base = baseUrl(req);
      emailReceipt(t, user, base).catch(e => console.error('Receipt e-mail failed:', e.message));
      return sendJson(res, 201, { transaction: view(t, user), owned: owned(mine.concat([t])), emailMode: mailer.mode(), emailTo: user.email });
    }

    if (route === '/resend' && req.method === 'POST') {
      if (!allow('mail:' + user.id, 10, 60 * 60 * 1000)) return sendJson(res, 429, { error: 'Too many e-mails requested. Try again later.' });
      const b = await readJson(req);
      const t = typeof b.id === 'string' ? await tx().get(b.id) : null;
      if (!t || t.uid !== user.id || t.status !== 'paid') return sendJson(res, 404, { error: 'Transaction not found.' });
      if ((t.emailCount || 0) >= 5) return sendJson(res, 429, { error: 'This receipt has already been e-mailed several times.' });
      if (mailer.mode() === 'log') return sendJson(res, 503, { error: 'E-mail delivery is not set up on this server yet.' });
      const u = await emailReceipt(t, user, baseUrl(req));
      return u.emailStatus === 'sent' ? sendJson(res, 200, { transaction: view(u, user), emailTo: user.email }) : sendJson(res, 502, { error: 'The e-mail could not be sent. Please try again later.', transaction: view(u, user) });
    }

    if (route === '/refund' && req.method === 'POST') {
      const b = await readJson(req);
      const t = typeof b.id === 'string' ? await tx().get(b.id) : null;
      if (!t || t.uid !== user.id) return sendJson(res, 404, { error: 'Transaction not found.' });
      const why = refundCheck(t, user);
      if (why) return sendJson(res, 400, { error: why });
      const u = await tx().update(t.id, { status: 'refunded', refundedAt: Date.now() });
      return sendJson(res, 200, { transaction: view(u, user) });
    }

    if (route === '/admin/email' && req.method === 'GET') {
      if (!isAdmin(user)) return sendJson(res, 403, { error: 'Admins only.' });
      const t = await tx().get(new URL(req.url, 'http://x').searchParams.get('id') || '');
      if (!t) return sendJson(res, 404, { error: 'Transaction not found.' });
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" });
      return res.end(mailer.buildReceipt(receiptData(t, t.name, baseUrl(req))).html);
    }

    if (route === '/admin' || route === '/admin.csv') {
      if (!isAdmin(user)) return sendJson(res, 403, { error: 'Admins only. Set ADMIN_EMAILS on the server to give an account access.' });
      let rows = (await tx().all()).sort((a, b) => b.createdAt - a.createdAt);
      if (route === '/admin.csv') {
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="fastlang-transactions.csv"' });
        return res.end('\ufeff' + toCsv(rows));
      }
      return sendJson(res, 200, { summary: summary(rows), transactions: rows.slice(0, 2000).map(t => view(t, null, true)), total: rows.length, storage: tx().name });
    }

    return sendJson(res, 404, { error: 'Not found' });
  }

  return { handle, mailMode: mailer.mode, owns: async (uid, course) => owned(await tx().byUid(uid)).includes(course), ownedBy: async uid => owned(await tx().byUid(uid)), paidCourses: paid };
};
