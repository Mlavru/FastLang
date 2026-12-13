#!/usr/bin/env node
'use strict';
/*
 * FastLang demo data: 55 fake learners with daily streaks + chat logs between 50 of them.
 *
 *   node scripts/seed_demo.js                  add (or refresh) the demo data in DATA_DIR (default ./data) or in MongoDB if MONGODB_URI is set
 *   node scripts/seed_demo.js --remove         delete every demo user, message, review and transaction again
 *   node scripts/seed_demo.js --password XYZ   give the demo accounts a real password so you can log in as them (default: nobody can log in)
 *   node scripts/seed_demo.js --out folder     where to write the readable exports (default ./demo_data)
 *   node scripts/seed_demo.js --launch-days 60 how long the site has been live (default 60): no account is older than this and no streak is longer
 *
 * It also writes reviews (reviews.json / the "reviews" collection) from about three quarters of the learners who have done enough lessons.
 * It also writes a transaction log: a $45 purchase for every user who has progress in an Advanced (paid) course, plus a few failed,
 * refunded and not-yet-started purchases, so the demo data agrees with the checkout and the paywall.
 * Everything is marked demo:true, uses @demo.fastlang.test e-mail addresses, and re-running the script replaces the old demo data.
 * Streaks are computed by replaying real lesson completions through public/js/fl_core.js (the same rules the site uses),
 * so XP, coins, chests, freezes and streaks are consistent. Dates are relative to the day you run the script,
 * so run it again shortly before a demo to keep the streaks "alive".
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const core = require('../public/js/fl_core.js');
const catalog = require('../public/data/catalog.json');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const OUT_DIR = path.resolve(opt('--out') || path.join(ROOT, 'demo_data'));
const DEMO_PASSWORD = opt('--password');
const LAUNCH_DAYS = Math.max(7, parseInt(opt('--launch-days'), 10) || 60);   // the site has only been live this long
const DOMAIN = 'demo.fastlang.test';

/* ---------- storage adapters (JSON files or MongoDB), same layout as server.js and pchat.js ---------- */
const jsonStore = () => {
  const uf = path.join(DATA_DIR, 'users.json'), mf = path.join(DATA_DIR, 'messages.json'), rf = path.join(DATA_DIR, 'reviews.json'), tf = path.join(DATA_DIR, 'transactions.json');
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
  const write = (f, o) => { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 2)); fs.renameSync(f + '.tmp', f); };
  return {
    name: 'JSON files in ' + DATA_DIR,
    async replace(users, messages, reviews, txs) {
      const u = read(uf, {}); Object.keys(u).forEach(k => { if (u[k].demo) delete u[k]; });
      users.forEach(x => { u[x.email] = x; }); write(uf, u);
      const m = read(mf, []).filter(x => !x.demo); write(mf, m.concat(messages));
      const r = read(rf, []).filter(x => !x.demo); write(rf, r.concat(reviews));
      // real transactions keep their numbers; demo ones are numbered after them
      const t = read(tf, []).filter(x => !x.demo); let no = t.reduce((m, x) => Math.max(m, x.no || 0), 0);
      txs.forEach(x => { x.no = ++no; }); write(tf, t.concat(txs));
    },
    async remove() {
      const u = read(uf, {}); let n = 0; Object.keys(u).forEach(k => { if (u[k].demo) { delete u[k]; n++; } }); write(uf, u);
      const m = read(mf, []); const keep = m.filter(x => !x.demo); write(mf, keep);
      const r = read(rf, []); const keepR = r.filter(x => !x.demo); write(rf, keepR);
      const t = read(tf, []); const keepT = t.filter(x => !x.demo); write(tf, keepT);
      return { users: n, messages: m.length - keep.length, reviews: r.length - keepR.length, transactions: t.length - keepT.length };
    }
  };
};
const mongoStore = uri => {
  const { MongoClient } = require('mongodb');
  const run = async fn => {
    const c = new MongoClient(uri); await c.connect();
    try { return await fn(c.db(process.env.MONGODB_DB || 'fastlang')); } finally { await c.close(); }
  };
  return {
    name: 'MongoDB',
    replace: (users, messages, reviews, txs) => run(async db => {
      await db.collection('users').deleteMany({ demo: true }); await db.collection('messages').deleteMany({ demo: true }); await db.collection('reviews').deleteMany({ demo: true });
      if (reviews.length) await db.collection('reviews').insertMany(reviews.map(r => ({ ...r })));
      await db.collection('transactions').deleteMany({ demo: true });
      let no = await db.collection('transactions').countDocuments(); txs.forEach(x => { x.no = ++no; });
      if (txs.length) await db.collection('transactions').insertMany(txs.map(x => ({ ...x })));
      await db.collection('users').insertMany(users.map(u => ({ ...u })));
      await db.collection('messages').insertMany(messages.map(m => ({ ...m })));
    }),
    remove: () => run(async db => ({
      users: (await db.collection('users').deleteMany({ demo: true })).deletedCount,
      messages: (await db.collection('messages').deleteMany({ demo: true })).deletedCount,
      reviews: (await db.collection('reviews').deleteMany({ demo: true })).deletedCount,
      transactions: (await db.collection('transactions').deleteMany({ demo: true })).deletedCount
    }))
  };
};
const store = process.env.MONGODB_URI ? mongoStore(process.env.MONGODB_URI) : jsonStore();

/* ---------- deterministic randomness, so the data is the same every run (only dates move) ---------- */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
let R = rng(20261201);
const rint = (a, b) => a + Math.floor(R() * (b - a + 1));
const chance = p => R() < p;
const pick = arr => arr[Math.floor(R() * arr.length)];
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const hex = n => Array.from({ length: n }, () => Math.floor(R() * 16).toString(16)).join('');
const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(R() * 4)]}${hex(3)}-${hex(12)}`;

/* ---------- the 45 learners ---------- */
const PEOPLE = {
  English: ['Emily Carter', 'Jack Thompson', 'Olivia Bennett', "Liam O'Connor", 'Sophie Turner', 'Daniel Reed', 'Grace Hall', 'Noah Fisher', 'Chloe Adams', 'Harry Mitchell', 'Isla Cooper'],
  Japanese: ['Haruka Tanaka', 'Yuki Sato', 'Kenji Yamamoto', 'Aoi Nakamura', 'Ren Kobayashi', 'Sakura Ito', 'Takumi Watanabe', 'Mio Suzuki', 'Daiki Hayashi', 'Nanami Kimura'],
  Italian: ['Giulia Rossi', 'Marco Bianchi', 'Chiara Ferrari', 'Luca Romano', 'Sofia Conti', 'Matteo Greco', 'Elena Marino', 'Davide Ricci', 'Federico Gallo', 'Martina Costa'],
  Russian: ['Anna Volkova', 'Dmitry Sokolov', 'Maria Petrova', 'Ivan Morozov', 'Olga Smirnova', 'Artem Kuznetsov', 'Polina Lebedeva', 'Nikita Orlov', 'Daria Fedorova', 'Sergey Popov', 'Андрей Олегович', 'Ksenia Zaitseva'],
  Kazakh: ['Dana Nurlanova', 'Alikhan Serikov', 'Madina Abdrakhmanova', 'Timur Kassymov', 'Aigerim Sadykova', 'Yerlan Zhumabekov', 'Zarina Omarova', 'Bekzat Tulegenov', 'Aliya Mukhametova', 'Dias Karimov', 'Asel Ibragimova', 'Nurlan Bekov']
};
// what each group learns (counts match the people above): English natives -> JA/IT, Japanese/Italian natives -> EN and each other, Russian/Kazakh -> EN/JA/IT
const LEARN = {
  English: ['Japanese', 'Japanese', 'Japanese', 'Japanese', 'Japanese', 'Japanese', 'Italian', 'Italian', 'Italian', 'Italian', 'Italian'],
  Japanese: ['English', 'English', 'English', 'English', 'English', 'English', 'Italian', 'Italian', 'Italian', 'Italian'],
  Italian: ['English', 'English', 'English', 'English', 'English', 'English', 'Japanese', 'Japanese', 'Japanese', 'Japanese'],
  Russian: ['English', 'English', 'English', 'English', 'English', 'Japanese', 'Japanese', 'Japanese', 'Italian', 'Italian', 'English', 'Italian'],
  Kazakh: ['English', 'English', 'English', 'English', 'English', 'Japanese', 'Japanese', 'Japanese', 'Italian', 'Italian', 'English', 'Japanese']
};
const CITIES = {
  English: ['Manchester', 'Toronto', 'Melbourne', 'Dublin', 'Boston', 'Leeds', 'Sydney', 'Bristol', 'Austin', 'Cardiff', 'Vancouver'],
  Japanese: ['Osaka', 'Sapporo', 'Fukuoka', 'Nagoya', 'Kyoto', 'Sendai', 'Kobe', 'Yokohama', 'Hiroshima', 'Nara'],
  Italian: ['Milan', 'Naples', 'Turin', 'Bologna', 'Florence', 'Palermo', 'Verona', 'Genoa', 'Rome', 'Bari'],
  Russian: ['Almaty', 'Karaganda', 'Kazan', 'Omsk', 'Shymkent', 'Almaty', 'Novosibirsk', 'Almaty', 'Samara', 'Astana', 'Almaty', 'Pavlodar'],
  Kazakh: ['Almaty', 'Astana', 'Shymkent', 'Aktobe', 'Karaganda', 'Atyrau', 'Almaty', 'Almaty', 'Taraz', 'Almaty', 'Kostanay', 'Semey']
};
// accounts with a fixed e-mail / streak (still marked demo:true, removed by --remove)
const SPECIAL = { 'Андрей Олегович': { email: 'andreio@gmail.com', streak: 23 } };
const HOBBIES = ['coffee', 'hiking', 'football', 'piano', 'photography', 'anime', 'cooking', 'chess', 'travel', 'books', 'films', 'gaming', 'running', 'painting', 'guitar', 'cycling'];
const COURSE_PATH = { English: ['english', 'english_mid', 'english_adv'], Japanese: ['japanese', 'japanese_kanji', 'japanese_adv'], Italian: ['italian', 'italian_mid', 'italian_adv'] };
const ascii = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.');

// 45 live streak lengths (longest to newest), none longer than the site has existed; the 3 broken ones are handled separately below
const STREAKS = [57, 53, 49, 45, 41, 38, 34, 31, 28, 26, 24, 22, 20, 18, 17, 16, 15, 14, 13, 12, 12, 11, 10, 10, 9, 9, 8, 8, 7, 7, 6, 6, 5, 5, 5, 4, 4, 4, 3, 3, 3, 2, 2, 2, 1, 1, 1, 1, 0, 0, 0, 0].map(n => Math.min(n, LAUNCH_DAYS - 3));

/* ---------- dates ---------- */
const NOW = Date.now();
const dayStr = ms => new Date(ms).toISOString().slice(0, 10);
const TODAY = dayStr(NOW);
const LAUNCH_DAY_STR = () => addDays(TODAY, -LAUNCH_DAYS);
const addDays = (s, n) => dayStr(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) + n * 864e5);

/* ---------- replay real lesson completions through fl_core, so every number is one the game could produce ---------- */
function simulate(spec) {
  let s = core.newState();
  const path1 = COURSE_PATH[spec.learning];
  const other = chance(0.15) ? COURSE_PATH[pick(Object.keys(COURSE_PATH).filter(l => l !== spec.learning))] : null;
  const first = {};   // course id -> first day a lesson was completed
  const days = [];
  if (spec.streak > 0) {
    const first = addDays(spec.last, -(spec.streak - 1));
    for (let i = 0; i < spec.streak; i++) days.push(addDays(first, i));
    let cursor = first;
    const pre = chance(0.7) ? rint(0, Math.min(14, spec.streak)) : 0;
    for (let i = 0; i < pre; i++) { cursor = addDays(cursor, -rint(4, 7)); if (cursor < LAUNCH_DAY_STR()) break; days.push(cursor); }   // gaps of 4+ days, wider than any freeze, so the run starts at 1
  }
  days.sort();
  const doLesson = (day, courses) => {
    let c = courses.find(id => (s.courses[id] ? s.courses[id].done.length : 0) < catalog.courses[id].total);
    if (!c) { s = core.apply(s, catalog, { type: 'reset', course: courses[0] }).state; c = courses[0]; }
    if (!first[c]) first[c] = day;
    const total = catalog.courses[c].total, done = s.courses[c] ? s.courses[c].done : [];
    const r = core.apply(s, catalog, { type: 'complete', course: c, lesson: core.nextLesson(done, total), day });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    if (r.result.courseDone && chance(0.9)) { const k = core.apply(s, catalog, { type: 'claim', course: c }); if (k.ok) s = k.state; }
  };
  days.forEach(day => {
    const n = chance(0.25) ? 2 : 1;
    for (let i = 0; i < n; i++) doLesson(day, other && chance(0.2) ? other : path1);
    // sometimes spend coins
    if (chance(0.35)) {
      const wants = shuffle(catalog.shop).filter(it => it.id !== 'freeze' || spec.allowFreeze);
      for (const it of wants) {
        if (s.coins < it.price) continue;
        const b = core.apply(s, catalog, { type: 'buy', item: it.id });
        if (!b.ok) continue;
        s = b.state;
        if (it.type !== 'power' && chance(0.8)) { const e = core.apply(s, catalog, { type: 'equip', slot: it.type, item: it.id }); if (e.ok) s = e.state; }
        break;
      }
    }
  });
  return { state: s, firstDay: days[0] || null, first };
}

/* ---------- build the users ---------- */
function buildUsers() {
  const list = [];
  Object.keys(PEOPLE).forEach(native => PEOPLE[native].forEach((name, i) => {
    const u = { name, native, learning: LEARN[native][i], city: CITIES[native][i] };
    const sp = SPECIAL[name];
    if (sp) { u.keep = true; u.fixedEmail = sp.email; u.fixedStreak = Math.min(sp.streak, LAUNCH_DAYS - 3); }
    list.push(u);
  }));
  const order = shuffle(list.map((_, i) => i));
  const streaks = STREAKS.slice();
  // three accounts with a streak that was lost a few days ago
  const BROKEN = [{ count: 14, ago: 4 }, { count: 9, ago: 5 }, { count: 6, ago: 4 }];
  const broken = new Set(order.filter(i => !list[i].keep).slice(-3));
  while (streaks.length < list.length - 3) streaks.push(0);
  let si = 0;
  order.forEach(idx => {
    const u = list[idx];
    if (broken.has(idx)) { const b = BROKEN.shift(); u.streak = b.count; u.last = addDays(TODAY, -b.ago); u.broken = true; return; }
    u.streak = u.fixedStreak !== undefined ? u.fixedStreak : streaks[si++]; u.broken = false;
    u.last = u.streak ? addDays(TODAY, chance(0.6) ? 0 : -1) : null;
  });
  list.forEach(u => {
    u.allowFreeze = !u.broken && chance(0.5);
    const sim = simulate(u);
    u.state = sim.state; u.first = sim.first;
    if (u.broken && u.state.freezes) throw new Error('broken user kept a freeze');
    const live = core.liveStreak(u.state, TODAY);
    if (u.state.streak.count !== u.streak || (u.broken ? live !== 0 : live !== u.streak)) throw new Error('streak mismatch for ' + u.name + ': ' + JSON.stringify(u.state.streak) + ' live ' + live + ' wanted ' + u.streak);
    const hrs = () => rint(7, 22) * 3600e3 + rint(0, 59) * 60e3;
    const startDay = sim.firstDay || addDays(TODAY, -rint(0, 1));
    u.createdAt = new Date(Date.parse(startDay + 'T00:00:00Z') - rint(0, 5) * 864e5 + hrs() - 12 * 3600e3).toISOString();
    const launchMs = Date.parse(LAUNCH_DAY_STR() + 'T00:00:00Z') + rint(2, 20) * 36e5;
    if (Date.parse(u.createdAt) < launchMs) u.createdAt = new Date(launchMs).toISOString();
    if (Date.parse(u.createdAt) > NOW) u.createdAt = new Date(NOW - 36e5).toISOString();
    u.id = uuid();
    u.email = u.fixedEmail || (ascii(u.name) + '@' + DOMAIN);
    const h1 = pick(HOBBIES); let h2 = pick(HOBBIES); while (h2 === h1) h2 = pick(HOBBIES);
    u.bio = (cap(h1) + ' and ' + h2 + ' fan from ' + u.city + '. Learning ' + u.learning + '.').slice(0, 140);
  });
  // the five newest accounts have not chatted yet
  const lowest = list.filter(u => !u.keep).sort((a, b) => a.streak - b.streak || Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 5);
  lowest.filter(u => !u.keep).forEach(u => { u.noChat = true; });
  return list;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- chat scripts: L = learner, P = native speaker. {L} and {P} are first names ---------- */
const SCRIPTS = {
  English: [
    [['L', 'Hello {P}! Nice to meet you. My name is {L}. I am learning English since one year.'], ['P', 'Hi {L}! Great to meet you 😊 Small tip: we say "I\'ve been learning English for a year." Your English is already really good!'], ['L', 'Thank you! "I have been learning English for one year." Right?'], ['P', 'Perfect! What made you start learning?'], ['L', 'I want to travel and I want a job in international company.'], ['P', 'Nice goals! Just a tiny fix: "an international company". Where would you like to travel first?'], ['L', 'Maybe London. And you, what do you do?'], ['P', 'I work in a bookshop and I\'m studying in my free time too. We can help each other 😄'], ['L', 'Yes, that is great idea!'], ['P', '"That\'s a great idea!" — you\'re nearly there. Talk tomorrow?'], ['L', 'Yes, see you tomorrow!']],
    [['P', 'Hey {L}, how was your weekend?'], ['L', 'Hi {P}! It was good. On Saturday I go to the mountains with my friends.'], ['P', 'Sounds amazing! Quick note: "I went to the mountains" — "go" is irregular: go, went, gone.'], ['L', 'Ah, I went to the mountains. We were walking five hours!'], ['P', 'Five hours, wow! You could also say "we walked for five hours". Was the weather nice?'], ['L', 'Yes, sunny but very cold in the top.'], ['P', '"At the top" 🙂 Did you take photos?'], ['L', 'Of course! I will send you one later.'], ['P', 'Please do! I\'d love to see it.']],
    [['L', '{P}, can you recommend me a film in English for practice?'], ['P', 'Sure! Try watching something with English subtitles first. Do you like comedies or thrillers?'], ['L', 'I like comedy. But I don\'t understand when they speak fast.'], ['P', 'That\'s normal! Pause and repeat lines out loud — it\'s called shadowing, and it really helps.'], ['L', 'Shadowing, I will try. Which series is good?'], ['P', '"Friends" is a classic for learners, the language is everyday and clear.'], ['L', 'Thanks! Tonight I watch first episode.'], ['P', '"I\'ll watch the first episode tonight." Let me know how it goes!']],
    [['L', 'Yesterday I tried to cook pasta, but it was too salty 😅'], ['P', 'Haha, it happens to everyone! Did you taste it while cooking?'], ['L', 'No, I forgot. Next time I will taste before.'], ['P', '"I\'ll taste it first" or "before serving". Good plan!'], ['L', 'What is your favourite food?'], ['P', 'Probably homemade pizza. And you?'], ['L', 'I love plov. It\'s traditional dish from my country.'], ['P', 'Oh nice, I\'d love to try it. "A traditional dish" — don\'t forget the little "a" 😉'], ['L', 'Maybe I teach you to cook it one day!'], ['P', 'Deal! "Maybe I\'ll teach you" — it would be great.']],
    [['L', '{P}, I have an English exam next week and I am nervous.'], ['P', 'Don\'t worry, you\'ll do fine! What part worries you most?'], ['L', 'Speaking. I forget words when I speak.'], ['P', 'Totally normal. When that happens, explain it another way: "the thing you use to…" People do it all the time.'], ['L', 'This is good trick! Can we practice speaking now?'], ['P', 'Of course. Describe your morning routine in 3-4 sentences.'], ['L', 'I wake up at seven. I drink coffee and I read news. Then I go to university by bus. I am arrive at nine.'], ['P', 'Very clear! Only one fix: "I arrive at nine" — no "am". Great job!'], ['L', 'Thank you so much, {P}! 🙏'], ['P', 'Anytime. Good luck next week!']],
    [['L', 'Do you play any instrument, {P}?'], ['P', 'I play guitar, badly 😄 Do you?'], ['L', 'I play piano from childhood.'], ['P', '"Since childhood" — nice! Do you have a favourite composer?'], ['L', 'Chopin, I think. His music is very calm.'], ['P', 'Beautiful choice. Could you recommend a piece for me to listen to?'], ['L', 'Try Nocturne in E flat, it is my favourite.'], ['P', 'Adding it to my playlist right now 🎶'], ['L', 'I hope you like it!'], ['P', 'I\'m sure I will.']]
  ],
  Japanese: [
    [['L', 'はじめまして、{L}です。日本語を勉強しています。'], ['P', 'はじめまして！{P}です。よろしくお願いします😊'], ['L', 'よろしくお願いします。わたしは大学生です。'], ['P', 'そうなんですね！何を勉強していますか？'], ['L', 'コンピューターを勉強しています。{P}さんは？'], ['P', '私は会社員です。IT関係の仕事をしています。'], ['L', 'すごいですね！日本語はむずかしいですが、おもしろいです。'], ['P', 'とても上手ですよ！「難しいですが、面白いです」と漢字で書くこともできます。'], ['L', 'ありがとうございます。漢字をもっと勉強します。'], ['P', '頑張ってください！応援しています。']],
    [['P', '週末は何をしましたか？'], ['L', '土曜日に友だちと映画を見ます。'], ['P', 'いいですね！ちょっとだけ直しますね。過去のことは「見ました」と言います。'], ['L', 'あ、見ました！映画はおもしろかったです。'], ['P', '完璧です！どんな映画でしたか？'], ['L', 'アニメの映画です。とてもきれいでした。'], ['P', '日本のアニメですか？'], ['L', 'はい、そうです。日本のアニメがだいすきです。'], ['P', 'うれしいです😊 おすすめを教えましょうか？'], ['L', 'はい、おねがいします！']],
    [['L', '{P}さん、日本の食べ物で何がいちばん有名ですか？'], ['P', 'やっぱり寿司とラーメンだと思います。{L}さんは食べたことがありますか？'], ['L', 'すしはあります。ラーメンはまだです。'], ['P', 'ぜひ食べてみてください。味噌ラーメンがおすすめですよ。'], ['L', 'みそラーメン、メモします！'], ['P', '「味噌」の漢字、覚えていますか？'], ['L', 'いいえ、まだです。むずかしいですか？'], ['P', '少し難しいですが、毎日書けば大丈夫です。'], ['L', 'がんばります！']],
    [['L', 'おはようございます！'], ['P', 'おはようございます！今日は早いですね。'], ['L', 'はい、毎朝六時に起きます。そして、コーヒーを飲みます。'], ['P', '素晴らしいです！「六時に起きます」はとても自然ですよ。'], ['L', '仕事の前に、30分日本語を勉強します。'], ['P', 'すごい！毎日続けるのが大事ですよ。'], ['L', 'ありがとうございます。きょうもがんばります。'], ['P', '私もがんばります！']],
    [['L', '{P}さんの趣味は何ですか？'], ['P', '私の趣味は写真と散歩です。{L}さんは？'], ['L', 'わたしのしゅみは音楽をききます。'], ['P', '「音楽を聞くことです」と言うと、もっと自然ですよ。'], ['L', '音楽を聞くことです。ありがとうございます！'], ['P', 'どんな音楽が好きですか？'], ['L', 'ロックとジャズが好きです。'], ['P', 'いいですね！私もジャズが好きです。'], ['L', 'こんど、おすすめのバンドをおしえてください。'], ['P', 'もちろん！']],
    [['L', 'こんにちは！今日は日本語のテストがありました。'], ['P', 'お疲れさまでした！どうでしたか？'], ['L', 'ちょっとむずかしかったです。でも、たのしかったです。'], ['P', '結果が出たら教えてくださいね。'], ['L', 'はい、そうします。ありがとうございます、{P}さん。'], ['P', 'どういたしまして！またいつでも話しましょう。']]
  ],
  Italian: [
    [['L', 'Ciao {P}! Mi chiamo {L}. Studio italiano da sei mesi.'], ['P', 'Ciao {L}! Piacere di conoscerti 😊 Il tuo italiano è già molto buono!'], ['L', 'Grazie! Ma faccio ancora tanti errori.'], ['P', 'Sbagliando si impara! Perché hai deciso di studiare l\'italiano?'], ['L', 'Perché amo l\'Italia e vorrei visitare Roma.'], ['P', 'Bellissima idea! Ti consiglio anche Firenze e Bologna.'], ['L', 'Grazie per il consiglio. Tu sei di Roma?'], ['P', 'No, io sono di Milano, ma Roma è una città magnifica.'], ['L', 'Allora un giorno vengo a trovarti!'], ['P', 'Volentieri! Ti faccio assaggiare il risotto 🍚']],
    [['L', 'Ieri ho andato al cinema con un amico.'], ['P', 'Che bello! Piccola correzione: "Ieri sono andato al cinema". Con "andare" si usa "essere", non "avere".'], ['L', 'Ah, capito! Ieri sono andato al cinema.'], ['P', 'Perfetto! Che film avete visto?'], ['L', 'Un film italiano, ma non ho capito tutto.'], ['P', 'Succede, non preoccuparti. Con i sottotitoli aiuta molto!'], ['L', 'Sì, la prossima volta uso i sottotitoli.'], ['P', 'Ottima idea 👍']],
    [['L', 'Qual è il tuo piatto preferito, {P}?'], ['P', 'Sicuramente la lasagna della nonna! E il tuo?'], ['L', 'Mi piace molto la pizza margherita.'], ['P', 'Classica e sempre buona! Sai che in Italia non si mette l\'ananas? 😂'], ['L', 'Lo so, lo so! Non lo faccio mai.'], ['P', 'Bravo! Un\'altra regola: il cappuccino si beve solo la mattina.'], ['L', 'Davvero? Io lo bevo anche dopo cena!'], ['P', 'Allora al bar ti guarderebbero male 😄'], ['L', 'Ahah, imparo qualcosa di nuovo ogni giorno!']],
    [['P', 'Che programmi hai per il weekend, {L}?'], ['L', 'Sabato vado al mercato e domenica studio italiano.'], ['P', 'Molto bene! Al mercato puoi anche parlare con i venditori, è un ottimo esercizio.'], ['L', 'Hai ragione! Ma ho un po\' di paura di sbagliare.'], ['P', 'Nessun problema, gli italiani apprezzano chi prova a parlare la loro lingua.'], ['L', 'Grazie, mi dai coraggio!'], ['P', 'Poi raccontami com\'è andata!'], ['L', 'Certo, ti scrivo domenica sera.']],
    [['L', 'Che musica ti piace, {P}?'], ['P', 'Mi piace il pop italiano, ma anche un po\' di rock. E a te?'], ['L', 'A me piace la musica classica. Suono il pianoforte.'], ['P', 'Che bello! Da quanto tempo suoni?'], ['L', 'Suono da dieci anni.'], ['P', 'Complimenti! "Suono il pianoforte da dieci anni": usi già benissimo il presente con "da".'], ['L', 'Grazie mille, sei gentile!'], ['P', 'Figurati, è la verità 😊']],
    [['L', 'Buongiorno {P}! Oggi ho un esame di italiano.'], ['P', 'In bocca al lupo!'], ['L', 'Crepi! Ho letto che si risponde così.'], ['P', 'Esatto, bravissimo! Vedrai che andrà benissimo.'], ['L', 'Ti racconto tutto stasera.'], ['P', 'Aspetto notizie! Ciao ciao 👋']]
  ]
};
const SCRIPT_LANGS = Object.keys(SCRIPTS);
const THANKS = { Russian: 'Спасибо', Kazakh: 'Рахмет', Japanese: 'ありがとう', Italian: 'Grazie' };
const first = n => n.split(' ')[0];

/* ---------- who talks to whom ---------- */
function planPairs(chatters) {
  const fit = (x, y) => (x.learning === y.native && SCRIPT_LANGS.includes(y.native)) || (y.learning === x.native && SCRIPT_LANGS.includes(x.native));
  const mutual = (x, y) => x.learning === y.native && y.learning === x.native && SCRIPT_LANGS.includes(x.native) && SCRIPT_LANGS.includes(y.native);
  const count = new Map(chatters.map(u => [u.id, 0])), seen = new Set(), pairs = [];
  const key = (a, b) => [a.id, b.id].sort().join(':');
  const add = (a, b) => { if (seen.has(key(a, b)) || count.get(a.id) >= 3 || count.get(b.id) >= 3) return false; seen.add(key(a, b)); count.set(a.id, count.get(a.id) + 1); count.set(b.id, count.get(b.id) + 1); pairs.push([a, b]); return true; };
  const all = []; chatters.forEach((a, i) => chatters.slice(i + 1).forEach(b => { if (fit(a, b)) all.push([a, b]); }));
  shuffle(all).filter(p => mutual(p[0], p[1])).forEach(p => { if (count.get(p[0].id) === 0 && count.get(p[1].id) === 0) add(p[0], p[1]); });
  chatters.filter(u => count.get(u.id) === 0).forEach(u => {
    const cands = shuffle(all.filter(p => p.includes(u)).map(p => (p[0] === u ? p[1] : p[0])));
    cands.sort((a, b) => count.get(a.id) - count.get(b.id));
    for (const c of cands) if (add(u, c)) break;
  });
  shuffle(all).forEach(p => { if (pairs.length < Math.round(chatters.length * 0.95) && chance(0.55)) add(p[0], p[1]); });
  const missing = chatters.filter(u => count.get(u.id) === 0);
  if (missing.length) throw new Error('no chat partner for: ' + missing.map(u => u.name).join(', '));
  return pairs;
}

/* ---------- turn a pair into a dated conversation ---------- */
const scriptCursor = {}; // rotate through scripts so neighbouring chats do not repeat
function nextScript(lang) { scriptCursor[lang] = (scriptCursor[lang] === undefined ? rint(0, 5) : scriptCursor[lang] + 1) % SCRIPTS[lang].length; return SCRIPTS[lang][scriptCursor[lang]]; }
const convId = (a, b) => (a < b ? a + ':' + b : b + ':' + a);

function buildConversation(x, y) {
  const blocks = [];
  if (x.learning === y.native && SCRIPT_LANGS.includes(y.native)) blocks.push({ lang: y.native, learner: x, helper: y });
  if (y.learning === x.native && SCRIPT_LANGS.includes(x.native)) blocks.push({ lang: x.native, learner: y, helper: x });
  const order = shuffle(blocks);
  let t = 0;   // build with offsets first, then place the whole chat in time
  const msgs = [], conv = convId(x.id, y.id);
  const say = (from, to, text, gapMin) => { t += Math.round((gapMin !== undefined ? gapMin : 0.3 + R() * 5) * 6e4); msgs.push({ id: hex(18), conv, from: from.id, to: to.id, text, ts: t, read: true, demo: true }); };
  order.forEach((b, i) => {
    nextScript(b.lang).forEach(([role, text], j) => {
      const from = role === 'L' ? b.learner : b.helper, to = role === 'L' ? b.helper : b.learner;
      say(from, to, text.replace(/\{L\}/g, first(b.learner.name)).replace(/\{P\}/g, first(b.helper.name)), j === 0 && i === 0 ? 0 : undefined);
    });
    if (i < order.length - 1) {
      const nxt = order[i + 1];
      say(b.helper, b.learner, 'Shall we switch to ' + nxt.lang + ' now? Now it\'s my turn to practise 😄', rint(1, 6));
      say(b.learner, b.helper, 'Of course, let\'s do it!', rint(1, 4));
    }
  });
  if (order.length === 1) {
    const b = order[0], word = THANKS[b.learner.native];
    say(b.learner, b.helper, 'Thanks for the practice, ' + first(b.helper.name) + '!' + (word && b.learner.native !== b.lang ? ' In my language we say "' + word + '" 😊' : ' 😊'), rint(1, 8));
    say(b.helper, b.learner, 'Anytime, ' + first(b.learner.name) + '! Talk soon 👋', rint(1, 8));
  }
  // place it: not before both people had joined, and finished before now
  const D = msgs[msgs.length - 1].ts;
  const lo = Math.max(Date.parse(x.createdAt), Date.parse(y.createdAt)) + 2 * 36e5;
  const hi = NOW - D - 5 * 6e4;
  let start;
  if (hi < lo) { const f = Math.max(0.02, (NOW - 5 * 6e4 - lo) / D); msgs.forEach(m => { m.ts = Math.round(m.ts * f); }); start = lo; }
  else {
    const daysAgo = chance(0.2) ? rint(0, 1) : rint(2, Math.max(3, Math.min(34, LAUNCH_DAYS - 4)));
    const d0 = new Date(NOW - daysAgo * 864e5);
    start = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate(), rint(11, 17), rint(0, 59));
    start = Math.min(hi, Math.max(lo, start));
  }
  msgs.forEach(m => { m.ts += start; });
  // chats from the last two days still have unread messages
  if (NOW - msgs[0].ts < 2 * 864e5 && chance(0.7)) { const n = rint(1, 2); for (let k = 1; k <= n && msgs.length - k > 0; k++) msgs[msgs.length - k].read = false; }
  return { a: x, b: y, langs: order.map(b => b.lang), messages: msgs };
}

/* ---------- reviews ---------- */
const REV = {
  pos: [
    'Short lessons that fit around my day. I can do one on the bus and it still feels like real progress.',
    'The AI tutor explains grammar in simple words and gives examples. Great when I\'m stuck on a lesson late at night.',
    'Love the chests and coins after finishing a course. A small thing, but it keeps me motivated.',
    'Partner chat is my favourite part. I practised with a native speaker who corrected my mistakes kindly.',
    'Clear structure and just the right lesson length. I always know what to do next.',
    'Started from zero and I can already introduce myself and handle basic conversations. Very beginner friendly.',
    'Clean, simple design that works well on my phone. No clutter, easy to find the next lesson.',
    'I like seeing my progress after every lesson. The path view makes it easy to keep going.',
    'The streak counter is dangerously motivating. I almost missed a day and did a lesson at 11:55 pm just to keep it.',
    'Helpful for my studies. The lessons are short, so I do a bit every morning before classes.',
    'My friends and I compare streaks now. It makes studying a lot more fun.',
    'Everything is explained step by step, and the examples are easy to remember.',
    'Great mix of vocabulary and phrases you actually use. Nothing feels random.',
    'Honestly better than I expected. The lessons build on each other nicely.',
    'I recommend it to anyone who wants to learn a language without pressure. Five minutes a day is enough.',
    'The explanations are friendly and never make me feel silly when I make mistakes.',
    'Perfect for a busy schedule. I do a lesson during my lunch break.',
    'The shop and badges are a fun extra. I\'m saving up for the dragon badge 🐲',
    'I like that the lessons are short, but the tutor chat lets me go deeper whenever I want.',
    'Really enjoying it. Would love to see a leaderboard for streaks!'
  ],
  byLang: {
    English: ['Practical English phrases I actually use at work. The lesson on introductions was especially useful.', 'The English lessons cover everyday situations really well. Small talk finally feels doable.', 'Good progression from the basics to the mid-level course. My vocabulary has grown a lot.'],
    Japanese: ['The Japanese lessons are well paced. I could read hiragana after the first week.', 'Hiragana and basic phrases are explained clearly, and the dialogues are fun to repeat out loud.', 'Finally a Japanese course that doesn\'t throw everything at you at once.'],
    Italian: ['The Italian dialogues feel like real conversations, not textbook sentences. Mi piace!', 'The Italian lessons are friendly and practical. I can already handle simple conversations about food and travel.', 'Italian feels much less intimidating here. Small steps, clear examples.']
  },
  kanji: ['The kanji course is demanding but well organised. Learning them in small groups really helps.', 'Kanji used to scare me, but the lessons break them into manageable chunks.'],
  streak: ['{n} days in a row and counting. The daily streak is the reason I haven\'t quit like I did with other apps.', 'Day {n}! Short lessons plus the AI tutor make it easy to keep a routine.'],
  mid: [
    'Good overall. I\'d like more exercises per lesson and a way to review old words.',
    'Nice idea and easy to use. Some lessons are a bit short, and I\'d love more advanced content.',
    'The AI tutor is helpful but sometimes the answers are too short. Still a solid way to practise every day.',
    'Works well, but I\'d like an offline mode for when I\'m travelling.',
    'Solid for beginners, but after the first course I wanted harder exercises sooner.',
    'I enjoy the lessons. The tutor is useful, though I wish it could quiz me more often.',
    'Easy to use and the streaks keep me going. More lesson variety would make it a 5 for me.'
  ],
  neg: [
    'Great concept, but I hit a few bugs on my phone and the AI tutor didn\'t always understand my questions. Hoping for updates.',
    'Nice idea, but the site was slow to load on my phone and I\'d like more variety in the exercises.',
    'The lessons are fine, but I expected more exercises and the tutor sometimes repeated itself.'
  ],
  native: {
    Russian: { English: 'английский', Japanese: 'японский', Italian: 'итальянский' },
    ru: [
      'Очень удобные короткие уроки, а ИИ-репетитор хорошо объясняет грамматику. Рекомендую всем, кто учит {lang}.',
      'Мне нравится, что можно заниматься каждый день по чуть-чуть, а серия дней мотивирует не пропускать. Уже вижу прогресс!',
      'Чат с партнёрами для практики — отличная идея. Носители вежливо исправляют ошибки.'
    ],
    ja: [
      '短いレッスンで続けやすいです。AIチューターの説明もわかりやすくて、毎日勉強しています。',
      '連続記録があるので、毎日続けるやる気が出ます。デザインもシンプルで使いやすいです。',
      'パートナーとのチャットで実際に会話の練習ができて、とても勉強になります。'
    ],
    it: [
      'Lezioni brevi e chiare, perfette per studiare un po\' ogni giorno. La chat con i partner è molto utile!',
      'Mi piace il sistema delle serie giornaliere: mi motiva a non saltare nemmeno un giorno.',
      'Il tutor AI spiega le cose in modo semplice e con tanti esempi. Consigliato!'
    ]
  }
};

function buildReviews(users) {
  const lessons = u => Object.values(u.state.courses).reduce((n, c) => n + c.done.length, 0);
  const cands = users.filter(u => lessons(u) >= 3 && NOW - Date.parse(u.createdAt) > 2 * 864e5);
  const chosen = shuffle(cands).slice(0, Math.round(cands.length * 0.78));
  const used = new Set();
  const take = pool => { const fresh = shuffle(pool).find(t => !used.has(t)); const t = fresh || pick(pool); used.add(t); return t; };
  const out = [];
  chosen.forEach(u => {
    const live = core.liveStreak(u.state, TODAY);
    const r = R();
    const rating = u.keep ? (r < 0.6 ? 5 : 4) : r < 0.48 ? 5 : r < 0.82 ? 4 : r < 0.94 ? 3 : 2;   // hand-picked accounts always leave a positive review
    let text;
    if (rating === 3) text = take(REV.mid);
    else if (rating === 2) text = take(REV.neg);
    else if (u.native === 'Russian' && chance(0.3)) text = take(REV.native.ru).replace('{lang}', REV.native.Russian[u.learning]);
    else if (u.native === 'Japanese' && chance(0.3)) text = take(REV.native.ja);
    else if (u.native === 'Italian' && chance(0.3)) text = take(REV.native.it);
    else if (live >= 20 && chance(0.6)) text = take(REV.streak).replace('{n}', live);
    else if (u.state.courses.japanese_kanji && u.state.courses.japanese_kanji.done.length && chance(0.6)) text = take(REV.kanji);
    else if (chance(0.25)) text = take(REV.byLang[u.learning]);
    else text = take(REV.pos);
    const course = chance(0.8) ? (COURSE_PATH[u.learning].find(id => u.state.courses[id] && u.state.courses[id].done.length) || '') : '';
    const joined = Date.parse(u.createdAt);
    const ts = Math.min(NOW - 36e5, Math.round(joined + 2 * 864e5 + R() * Math.max(0, NOW - joined - 2 * 864e5 - 36e5) * 0.9));
    const rev = { id: crypto.randomBytes(18).toString('hex').slice(0, 36), uid: u.id, name: u.name, rating, text, course, ts, edited: false, demo: true };
    if (chance(0.08)) { rev.edited = true; rev.editedAt = Math.min(NOW - 6e4, ts + rint(1, 5) * 864e5); }
    out.push(rev);
  });
  return out.sort((a, b) => a.ts - b.ts);
}

/* ---------- transactions ---------- */
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function buildTransactions(users) {
  const paidIds = Object.keys(catalog.courses).filter(id => catalog.courses[id].price > 0);
  const advFor = u => paidIds.find(id => catalog.courses[id].lang === u.learning);
  const out = [];
  const brand = () => { const r = R(); return r < 0.5 ? 'Visa' : r < 0.85 ? 'Mastercard' : r < 0.95 ? 'Mir' : 'American Express'; };
  const last4 = () => { let n; do { n = String(rint(0, 9999)).padStart(4, '0'); } while (n === '0002' || n === '9995'); return n; };
  function make(u, course, ts, status, extra) {
    const list = catalog.courses[course].price * 100;
    const r = R(), promo = status === 'failed' ? '' : r < 0.2 ? 'WELCOME10' : r < 0.3 ? 'STUDENT20' : '';
    const pct = promo === 'WELCOME10' ? 10 : promo === 'STUDENT20' ? 20 : 0;
    const t = Object.assign({
      id: 'FL-' + dayStr(ts).replace(/-/g, '') + '-' + Array.from({ length: 6 }, () => ALPHA[Math.floor(R() * ALPHA.length)]).join(''),
      uid: u.id, name: u.name, email: u.email, cardholder: u.name, course, list, amount: Math.round(list * (100 - pct) / 100), discountPct: pct, promo,
      currency: 'USD', method: 'card', brand: brand(), last4: last4(), status, reason: '', createdAt: ts, demo: true
    }, extra || {});
    // demo purchases count as having been e-mailed (provider "demo": nothing was actually sent)
    if (t.status !== 'failed') Object.assign(t, { emailStatus: 'sent', emailTo: u.email, emailProvider: 'demo', emailAt: ts + rint(2, 20) * 1000, emailError: '', emailCount: 1 });
    out.push(t); return t;
  }
  const clampTs = (u, ts) => Math.min(NOW - 10 * 6e4, Math.max(ts, Date.parse(u.createdAt) + rint(10, 50) * 6e4));
  const bought = new Set();
  // 1. everyone with progress in a paid course has paid for it (about a quarter tried a card that failed first)
  users.forEach(u => paidIds.forEach(id => {
    if (!(u.state.courses[id] && u.state.courses[id].done.length)) return;
    const day = u.first[id];
    const ts = clampTs(u, Date.parse(day + 'T00:00:00Z') + rint(6, 14) * 36e5 + rint(0, 59) * 6e4);
    if (chance(0.25)) make(u, id, Math.max(Date.parse(u.createdAt) + 6e4, ts - rint(2, 25) * 6e4), 'failed', { reason: pick(['Your card was declined.', 'Insufficient funds.']) });
    make(u, id, ts, 'paid'); bought.add(u.id);
  }));
  // 2. a few people who have not started a paid course: two just bought one, two bought and refunded, two only had failed attempts
  const idle = shuffle(users.filter(u => !bought.has(u.id) && advFor(u) && !u.noChat && NOW - Date.parse(u.createdAt) > 6 * 864e5));
  idle.slice(0, 2).forEach(u => make(u, advFor(u), NOW - rint(2, 60) * 36e5, 'paid'));
  idle.slice(2, 4).forEach(u => { const ts = clampTs(u, NOW - rint(3, 12) * 864e5); make(u, advFor(u), ts, 'paid', { status: 'refunded', refundedAt: Math.min(NOW - 6e4, ts + rint(3, 40) * 36e5) }); });
  idle.slice(4, 6).forEach(u => make(u, advFor(u), clampTs(u, NOW - rint(1, 20) * 864e5), 'failed', { reason: pick(['Your card was declined.', 'Insufficient funds.']) }));
  out.sort((a, b) => a.createdAt - b.createdAt);
  out.forEach((t, i) => { t.no = i + 1; });
  return out;
}

/* ---------- exports ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = ms => new Date(ms).toISOString().replace('T', ' ').slice(0, 16);
function ago(day) { if (!day) return 'not started'; const d = core.dayNum(TODAY) - core.dayNum(day); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; }

function writeExports(users, convs, messages, reviews, txs) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const rows = users.map(u => ({ u, live: core.liveStreak(u.state, TODAY) })).sort((a, b) => b.live - a.live || b.u.state.xp - a.u.state.xp);
  const doneCount = u => Object.values(u.state.courses).reduce((n, c) => n + c.done.length, 0);
  // CSV
  const csv = ['rank,name,email,native,learning,current_streak,stored_streak,last_active,xp,coins,freezes,lessons_done,courses_done,joined'];
  rows.forEach((r, i) => { const u = r.u; csv.push([i + 1, '"' + u.name + '"', u.email, u.profile.native, u.profile.learning, r.live, u.state.streak.count, u.state.streak.last || '', u.state.xp, u.state.coins, u.state.freezes, doneCount(u), Object.values(u.state.courses).filter(c => c.claimed).length, u.createdAt.slice(0, 10)].join(',')); });
  fs.writeFileSync(path.join(OUT_DIR, 'streaks.csv'), csv.join('\n') + '\n');
  // chat logs
  const names = new Map(users.map(u => [u.id, u]));
  const txt = ['FastLang demo chat logs (' + convs.length + ' conversations, ' + messages.length + ' messages, generated ' + TODAY + ')', ''];
  convs.forEach((c, i) => {
    txt.push('=== Chat ' + (i + 1) + ': ' + c.a.name + ' (' + c.a.native + ', learning ' + c.a.learning + ')  <->  ' + c.b.name + ' (' + c.b.native + ', learning ' + c.b.learning + ')  [' + c.langs.join(' + ') + '] ===');
    c.messages.forEach(m => txt.push('[' + fmt(m.ts) + '] ' + names.get(m.from).name + ': ' + m.text + (m.read ? '' : '   (unread)')));
    txt.push('');
  });
  fs.writeFileSync(path.join(OUT_DIR, 'chat_logs.txt'), txt.join('\n'));
  fs.writeFileSync(path.join(OUT_DIR, 'chat_logs.json'), JSON.stringify(convs.map(c => ({ participants: [c.a, c.b].map(u => ({ id: u.id, name: u.name, native: u.native, learning: u.learning })), languages: c.langs, messages: c.messages.map(m => ({ from: names.get(m.from).name, to: names.get(m.to).name, text: m.text, time: new Date(m.ts).toISOString(), read: m.read })) })), null, 2));
  fs.writeFileSync(path.join(OUT_DIR, 'users_demo.json'), JSON.stringify(users.map(u => ({ id: u.id, name: u.name, email: u.email, createdAt: u.createdAt, profile: u.profile, state: u.state })), null, 2));
  fs.writeFileSync(path.join(OUT_DIR, 'reviews.txt'), ['FastLang demo reviews (' + reviews.length + ', generated ' + TODAY + ')', ''].concat(reviews.slice().sort((a, b) => b.ts - a.ts).map(r => '[' + fmt(r.ts) + '] ' + '\u2605'.repeat(r.rating) + '\u2606'.repeat(5 - r.rating) + '  ' + r.name + (r.course ? '  (' + r.course + ')' : '') + '\n  ' + r.text + '\n')).join('\n'));
  const cname = id => catalog.courses[id].name, uname = new Map(users.map(u => [u.id, u]));
  fs.writeFileSync(path.join(OUT_DIR, 'transactions.csv'), ['receipt_no,transaction_id,date_utc,status,customer,email,course,list_price_usd,discount_pct,promo,amount_usd,card,failure_reason,email_status'].concat(txs.map(t => ['R-' + String(t.no).padStart(6, '0'), t.id, new Date(t.createdAt).toISOString(), t.status, '"' + t.name + '"', t.email, cname(t.course), (t.list / 100).toFixed(2), t.discountPct, t.promo, (t.amount / 100).toFixed(2), t.brand + ' ending ' + t.last4, '"' + t.reason + '"', t.emailStatus || ''].join(','))).join('\n') + '\n');
  // standalone streak report
  const max = Math.max(1, ...rows.map(r => r.live)), active = rows.filter(r => r.live > 0);
  const avg = active.length ? (active.reduce((n, r) => n + r.live, 0) / active.length).toFixed(1) : '0';
  const tr = rows.map((r, i) => {
    const u = r.u, lost = r.live === 0 && u.state.streak.count > 0;
    return '<tr><td class="rk">' + (i + 1) + '</td><td><b>' + esc(u.name) + '</b><small>' + esc(u.profile.native) + ' &rarr; ' + esc(u.profile.learning) + '</small></td>' +
      '<td class="bar"><span style="width:' + Math.round(r.live / max * 100) + '%"></span></td>' +
      '<td class="n">' + (r.live ? '&#128293; ' + r.live : lost ? '<i>lost</i>' : '&ndash;') + '</td><td>' + esc(lost ? 'streak of ' + u.state.streak.count + ' lost, last seen ' + ago(u.state.streak.last) : ago(u.state.streak.last)) + '</td><td class="n">' + u.state.xp + '</td><td class="n">' + (u.state.freezes ? '&#10052;&#65039; ' + u.state.freezes : '') + '</td></tr>';
  }).join('\n');
  const html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FastLang demo streaks</title><style>' +
    'body{font-family:Poppins,system-ui,sans-serif;background:#f3f3fb;margin:0;padding:32px;color:#232323}h1{margin:0 0 4px}p.sub{margin:0 0 22px;color:#777}' +
    '.stats{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:22px}.stat{background:#fff;border-radius:14px;padding:14px 20px;box-shadow:0 2px 10px rgba(0,0,0,.06)}.stat b{display:block;font-size:28px;color:#2e21df}.stat span{font-size:12px;color:#777}' +
    'table{border-collapse:collapse;width:100%;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.06)}th{text-align:left;font-size:12px;color:#777;padding:12px 14px;background:#fafaff}td{padding:9px 14px;border-top:1px solid #f0f0f6;font-size:14px}' +
    'td small{display:block;color:#888;font-size:12px}.rk{color:#999;width:36px}.n{text-align:right;white-space:nowrap}.bar{width:30%}.bar span{display:block;height:10px;border-radius:5px;background:linear-gradient(90deg,#2e21df,#4a8dff)}i{color:#b3261e}' +
    '</style></head><body><h1>Daily streaks</h1><p class="sub">Demo data generated ' + TODAY + ' &middot; ' + users.length + ' learners</p>' +
    '<div class="stats"><div class="stat"><b>' + users.length + '</b><span>learners</span></div><div class="stat"><b>' + active.length + '</b><span>active streaks</span></div><div class="stat"><b>' + rows[0].live + '</b><span>longest streak (days)</span></div><div class="stat"><b>' + avg + '</b><span>average active streak</span></div><div class="stat"><b>' + convs.length + '</b><span>partner chats</span></div></div>' +
    '<table><thead><tr><th>#</th><th>Learner</th><th></th><th class="n">Streak</th><th>Last active</th><th class="n">XP</th><th class="n">Freezes</th></tr></thead><tbody>' + tr + '</tbody></table></body></html>';
  fs.writeFileSync(path.join(OUT_DIR, 'streaks_report.html'), html);
  return rows;
}

/* ---------- main ---------- */
(async () => {
  if (flag('--remove')) {
    const r = await store.remove();
    console.log('Removed ' + r.users + ' demo users, ' + r.messages + ' demo messages, ' + r.reviews + ' demo reviews and ' + r.transactions + ' demo transactions from ' + store.name + '.');
    return;
  }
  let users, convs, tries = 0;
  for (;;) { // a small number of seeds can leave someone without a partner; just draw again
    try {
      users = buildUsers();
      convs = planPairs(users.filter(u => !u.noChat)).map(p => buildConversation(p[0], p[1]));
      break;
    } catch (e) { if (!/no chat partner/.test(e.message) || ++tries > 50) throw e; }
  }
  const salt = () => crypto.randomBytes(16).toString('hex');
  const dbUsers = users.map(u => {
    const s = salt();
    const hash = DEMO_PASSWORD ? crypto.scryptSync(DEMO_PASSWORD, s, 64).toString('hex') : crypto.randomBytes(64).toString('hex'); // random hash = nobody can log in
    u.profile = { native: u.native, learning: u.learning, bio: u.bio };
    return { id: u.id, name: u.name, email: u.email, salt: s, hash, createdAt: u.createdAt, state: u.state, profile: u.profile, demo: true };
  });
  const messages = [].concat(...convs.map(c => c.messages)).sort((a, b) => a.ts - b.ts);
  const reviews = buildReviews(users);
  const txs = buildTransactions(users);
  await store.replace(dbUsers, messages, reviews, txs);
  const rows = writeExports(users, convs, messages, reviews, txs);
  const chatters = new Set(); convs.forEach(c => { chatters.add(c.a.id); chatters.add(c.b.id); });
  console.log('Saved to ' + store.name);
  console.log(users.length + ' users, ' + chatters.size + ' of them in ' + convs.length + ' chats (' + messages.length + ' messages)');
  const net = txs.filter(t => t.status === 'paid').reduce((n, t) => n + t.amount, 0);
  console.log(txs.length + ' transactions (' + txs.filter(t => t.status === 'paid').length + ' paid, ' + txs.filter(t => t.status === 'refunded').length + ' refunded, ' + txs.filter(t => t.status === 'failed').length + ' failed), net $' + (net / 100).toFixed(2));
  console.log(reviews.length + ' reviews, average ' + (reviews.reduce((n, r) => n + r.rating, 0) / reviews.length).toFixed(1) + ' stars');
  console.log('Active streaks: ' + rows.filter(r => r.live > 0).length + ', longest ' + rows[0].live + ' days (' + rows[0].u.name + ')');
  console.log(DEMO_PASSWORD ? 'Demo accounts can log in with the password you gave.' : 'Demo accounts cannot be logged into (re-run with --password to allow it).');
  console.log('Readable exports in ' + OUT_DIR);
})().catch(e => { console.error('Seeding failed:', e.message); process.exit(1); });
