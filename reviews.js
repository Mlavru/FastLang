'use strict';
/*
 * FastLang reviews. Zero dependencies.
 *
 *  - anyone (logged in or not) can READ reviews at any time
 *  - a logged-in user can write ONE review (writing again edits it) and delete it
 *  - stored in MongoDB (collection "reviews") when MONGODB_URI is set, otherwise in DATA_DIR/reviews.json
 *  - the public list shows only the display name, never the email or the internal user id
 *  - text is length-limited and always rendered as plain text by the page (no HTML injection)
 *
 * Endpoints
 *  GET    /api/reviews?course=&sort=new|top&limit=&offset=   list + summary (average, counts per star), public
 *  POST   /api/reviews   { rating: 1-5, text, course? }      create or update my review (login needed)
 *  DELETE /api/reviews                                       delete my review (login needed)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIN_TEXT = 5;
const MAX_TEXT = 1000;
const MAX_LIMIT = 50;
const cleanText = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/* ---------- storage ---------- */
function fileReviews(dir) {
  const file = path.join(dir, 'reviews.json');
  fs.mkdirSync(dir, { recursive: true });
  const byUid = new Map();
  try { JSON.parse(fs.readFileSync(file, 'utf8')).forEach(r => byUid.set(r.uid, r)); } catch (e) { /* first start */ }
  let timer = null;
  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    const tmp = file + '.tmp';
    try { fs.writeFileSync(tmp, JSON.stringify([...byUid.values()])); fs.renameSync(tmp, file); }
    catch (e) { console.error('Could not save reviews:', e.message); }
  }
  const persist = () => { if (!timer) timer = setTimeout(flush, 300); };
  ['SIGTERM', 'SIGINT'].forEach(sig => process.once(sig, () => { flush(); process.exit(0); }));
  const pick = course => [...byUid.values()].filter(r => !course || r.course === course);
  return {
    name: 'JSON file (' + file + ')',
    async get(uid) { return byUid.get(uid) || null; },
    async save(r) { byUid.set(r.uid, r); persist(); },
    async remove(uid) { const had = byUid.delete(uid); if (had) persist(); return had; },
    async list({ course, sort, limit, offset }) {
      const rows = pick(course);
      rows.sort(sort === 'top' ? (a, b) => b.rating - a.rating || b.ts - a.ts : (a, b) => b.ts - a.ts);
      return rows.slice(offset, offset + limit);
    },
    async summary(course) {
      const dist = [0, 0, 0, 0, 0]; let sum = 0, n = 0;
      pick(course).forEach(r => { dist[r.rating - 1]++; sum += r.rating; n++; });
      return { count: n, avg: n ? Math.round(sum / n * 10) / 10 : 0, dist };
    }
  };
}

function mongoReviews(col) {
  let ready = null;
  const init = () => ready || (ready = col.createIndex({ uid: 1 }, { unique: true }).then(() => col.createIndex({ ts: -1 })));
  const match = course => (course ? { course } : {});
  return {
    name: 'MongoDB (reviews)',
    async get(uid) { await init(); return col.findOne({ uid }, { projection: { _id: 0 } }); },
    async save(r) { await init(); await col.replaceOne({ uid: r.uid }, r, { upsert: true }); },
    async remove(uid) { await init(); return (await col.deleteOne({ uid })).deletedCount > 0; },
    async list({ course, sort, limit, offset }) {
      await init();
      const order = sort === 'top' ? { rating: -1, ts: -1 } : { ts: -1 };
      return col.find(match(course), { projection: { _id: 0 } }).sort(order).skip(offset).limit(limit).toArray();
    },
    async summary(course) {
      await init();
      const rows = await col.aggregate([{ $match: match(course) }, { $group: { _id: '$rating', n: { $sum: 1 } } }]).toArray();
      const dist = [0, 0, 0, 0, 0]; let sum = 0, n = 0;
      rows.forEach(g => { if (g._id >= 1 && g._id <= 5) { dist[g._id - 1] = g.n; sum += g._id * g.n; n += g.n; } });
      return { count: n, avg: n ? Math.round(sum / n * 10) / 10 : 0, dist };
    }
  };
}

/* ---------- the module ---------- */
module.exports = function create(opts) {
  const { store, sendJson, readJson, allow, dataDir, catalog } = opts;
  let db = null;
  const reviews = () => db || (db = store.reviewsCollection ? mongoReviews(store.reviewsCollection()) : fileReviews(dataDir));
  const courseOk = c => c === '' || Object.prototype.hasOwnProperty.call(catalog.courses, c);
  const courseName = c => (c && catalog.courses[c] ? catalog.courses[c].name : '');

  // what other people may see
  const view = (r, me) => ({
    id: r.id, name: r.name, rating: r.rating, text: r.text, course: r.course, courseName: courseName(r.course),
    ts: r.ts, edited: !!r.edited, mine: !!me && r.uid === me.id
  });

  async function handle(req, res, pathname, user, ip) {
    if (pathname !== '/api/reviews') return sendJson(res, 404, { error: 'Not found' });

    if (req.method === 'GET') {
      if (!allow('rv:read:' + ip, 120, 60 * 1000)) return sendJson(res, 429, { error: 'Too many requests. Try again in a moment.' });
      const q = new URL(req.url, 'http://localhost').searchParams;
      const course = q.get('course') || '';
      if (!courseOk(course)) return sendJson(res, 400, { error: 'Unknown course.' });
      const sort = q.get('sort') === 'top' ? 'top' : 'new';
      const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(q.get('limit'), 10) || 10));
      const offset = Math.max(0, parseInt(q.get('offset'), 10) || 0);
      const [rows, summary, mine] = await Promise.all([
        reviews().list({ course, sort, limit, offset }),
        reviews().summary(course),
        user ? reviews().get(user.id) : null
      ]);
      return sendJson(res, 200, {
        reviews: rows.map(r => view(r, user)),
        summary,
        hasMore: offset + rows.length < summary.count,
        loggedIn: !!user,
        mine: mine ? view(mine, user) : null
      });
    }

    // writing needs an account
    if (!user) return sendJson(res, 401, { error: 'Please log in to write a review.' });

    if (req.method === 'POST') {
      if (!allow('rv:write:' + user.id, 10, 60 * 60 * 1000)) return sendJson(res, 429, { error: 'You are saving reviews too fast. Try again later.' });
      const b = await readJson(req);
      const rating = Number(b.rating);
      const text = typeof b.text === 'string' ? cleanText(b.text) : '';
      const course = typeof b.course === 'string' ? b.course : '';
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return sendJson(res, 400, { error: 'Please choose 1 to 5 stars.' });
      if (text.length < MIN_TEXT) return sendJson(res, 400, { error: 'Please write at least ' + MIN_TEXT + ' characters.' });
      if (text.length > MAX_TEXT) return sendJson(res, 400, { error: 'Reviews can be up to ' + MAX_TEXT + ' characters.' });
      if (!courseOk(course)) return sendJson(res, 400, { error: 'Unknown course.' });
      const old = await reviews().get(user.id);
      const r = {
        id: old ? old.id : crypto.randomUUID(),
        uid: user.id,
        name: user.name,
        rating, text, course,
        ts: old ? old.ts : Date.now(),
        edited: !!old
      };
      if (old) r.editedAt = Date.now();
      await reviews().save(r);
      return sendJson(res, old ? 200 : 201, { review: view(r, user) });
    }

    if (req.method === 'DELETE') {
      const gone = await reviews().remove(user.id);
      return sendJson(res, 200, { ok: true, deleted: gone });
    }

    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  return { handle };
};
