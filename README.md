# FastLang
## О проекте

FastLang - это веб-сервис для изучения иностранных языков, который помогает сделать обучение более удобным и интересным.

Идея проекта заключается в том, чтобы объединить практику общения, интерактивные задания и учебные материалы на одной платформе. Мы считаем, что для изучения языка недостаточно только запоминать слова и учить грамматику - важно также регулярно использовать язык на практике.

## Основные возможности

- **Поиск языкового партнёра** - возможность найти человека для практики иностранного языка.
- **Интерактивные задания** - короткие упражнения для развития языковых навыков.
- **Обратная связь от ИИ** - помощь в обнаружении ошибок и улучшении знаний.
- **Курсы и учебные материалы** - дополнительные ресурсы для изучения языков.

## Используемые технологии

При разработке проекта использовались следующие технологии:

- HTML - структура страниц сайта.
- CSS и SCSS - оформление и стилизация интерфейса.
- JavaScript - интерактивность и функциональность сайта.
- Дополнительные плагины - расширение возможностей интерфейса.
- MongoDB - хранение данных.

Серверная часть отвечает за обработку запросов и взаимодействие с базой данных.

## Демо-версия

Проект размещён на платформе Railway и доступен по ссылке:
https://fastlang-production.up.railway.app/index.html

## Запуск проекта

Для запуска фронтенда локально:

1. Склонируйте репозиторий:
   ```bash
   git clone https://github.com/Narn1a/FastLang.git
   ```
2. Откройте папку проекта.
3. Откройте файл `index.html` в браузере.

Для запуска серверной части следуйте инструкциям в папке бэкенда. Перед запуском необходимо настроить переменные окружения и подключение к MongoDB.

## Команда проекта

FastLang - студенческий стартап, разработанный командой из четырёх человек.

- **Лаврушин Михаил** - [backend/frontend разработка].
- **Ерболат Молдир** - [разработка и оформление страниц сайта].
- **Базарбекова Аружан** - [роль и вклад в проект].
- **Арыстан** - [роль и вклад в проект].

## Наша цель

Мы хотим сделать изучение иностранных языков более доступным и практичным, объединив общение, упражнения и учебные материалы в одном сервисе.


## What's new in v4

- **AI tutor** - a chat bubble on every lesson and course page. Set `OPENAI_API_KEY` (and optionally `OPENAI_MODEL`, default `gpt-4o-mini`) before `node server.js` for full AI answers. Without a key a basic built-in tutor still explains the lesson, quizzes and gives memory tips. The tutor reads the real lesson page on the server, so it always knows what you are studying.
- **Progress path** - each course overview is now a winding Duolingo-style path with locked / current / done lessons, an animated trail, XP and a day streak.
- **Reward chest** - finishing every lesson unlocks the chest at the end of the path. Opening it grants coins (150 for the main courses, 250 for the advanced ones). A chest can only be opened once per course.
- **Shop** (`shop.html`) - spend coins on Streak Freezes, path themes, chest skins and badges.
- **Advanced courses** - Advanced English, Advanced Japanese and Advanced Italian (6 lessons each), linked from `courses.html`.

Logged-in users have progress, coins and purchases saved on the server (in `data/users.json` or MongoDB). Guests keep them in the browser. All game rules live in `public/js/fl_core.js`, shared by the browser and the server. Courses and shop items are defined in `public/data/catalog.json`.

```
npm start                              # basic tutor
OPENAI_API_KEY=sk-... npm start        # full AI tutor (OpenAI)
```


## What's new in v5

- **Tutor that never goes silent** - if the AI key is missing or invalid (or the AI call fails), the chat now answers from ~55 predetermined, keyword-matched answers (`public/js/fl_tutor.js`): study plans, memory tricks, pronunciation, how coins/chests/the shop work, and grammar topics for English, Japanese and Italian. It also explains any word or phrase from the lesson you are on, runs quizzes and checks your answers, and offers clickable follow-up questions. A rejected key is remembered for 10 minutes so the API is not hit on every message. If the server itself cannot be reached, the same tutor runs in the browser. To add answers, edit the `KB` list in `fl_tutor.js`.
- **New courses** - Intermediate English, Introduction to Kanji and Intermediate Italian (8 lessons each, 200 coin chests). Each language now runs Introductory (10) -> Intermediate (8) -> Advanced (6). Definitions live in `public/data/catalog.json`.
- **Courses landing page** - new hero banner, patterned section backgrounds and nine custom cover illustrations (`public/images/courses_hero.svg`, `courses_pattern.svg`, `images/courses/*.svg`), with real course descriptions and lesson counts. Styles are in `styles/courses_landing.css`.


## What's new in v6

- **~90 more instant tutor answers** (`public/js/fl_tutor.js`, now 144 entries). A built-in phrasebook for English, Japanese and Italian: greetings, introductions, thank you / sorry, restaurant, directions, shopping, hotel, emergencies, numbers, days, colours, family, weather, telling the time, small talk, hobbies, jobs, opinions, invitations, polite requests, toasts and celebrations. Plus many more grammar answers (English tenses, comparatives, passive, idioms; Japanese adjectives, negatives, past, たい, question words, あります/います, dakuten, typing Japanese; Italian present tense, possessives, prepositions, piacere, reflexive verbs, future, conditional, accents), study advice (speed, immersion, shadowing, review schedule, goals, exams), small talk and jokes. Entries can carry a weight `w` so a specific phrase request beats a generic keyword. To add more, append to `PH` (phrasebook topics) or `KB2`.
- **Partner chat** (`partner.html`, open to everyone) - live one-to-one chat between two users. Visitors who are not logged in chat as anonymous guests ("Guest 4821", marked with a *guest* tag, identified by a random `gid` cookie, 20 messages a minute); registered users keep their own name. The menu item is written into every page's HTML.
- **One page background**: `public/styles/site_bg.css` (loaded last on every page) gives all pages the Courses page look: soft grey with the faint letter pattern.
  - Pick the language you speak and the one you are learning; **Find me a partner** suggests an online user whose languages fit yours.
  - Live delivery, "is typing...", read receipts (✓ / ✓✓), unread badges, online/offline dots, and messages saved so a conversation can continue later (offline users see them on their next visit).
  - Technology: **Server-Sent Events** for the live stream (`GET /api/pchat/stream`) plus normal JSON POSTs for sending. No new dependencies, and it works behind proxies such as Railway. Server code is in `pchat.js`; the page is `public/partner.html` with `public/js/partner.js` and `public/styles/partner.css`.
  - Storage: messages go to MongoDB (`messages` collection) when `MONGODB_URI` is set, otherwise to `DATA_DIR/messages.json`. On Railway attach a volume and set `DATA_DIR` to its path, otherwise the JSON file is lost on redeploy.
  - Safety: only a public id and display name are shown to other users (never the email), 1000-character limit, rate limits, all text rendered as plain text (no HTML injection).
  - Runs as one server process (online users are tracked in memory). To run several instances you would need a shared pub/sub such as Redis.


## What's new in v7

- **AI tutor now runs on OpenAI.** The server calls the OpenAI Chat Completions API (`POST /v1/chat/completions`) with `OPENAI_API_KEY`. The system prompt, the lesson context the tutor reads from the page, the rate limits and the built-in fallback tutor are unchanged. The key stays on the server and is never sent to the browser.
  - `OPENAI_API_KEY` - your key (starts with `sk-`). Without it the built-in tutor answers.
  - `OPENAI_MODEL` - optional, default `gpt-4o-mini`. Any chat model your key can use works.
  - `OPENAI_BASE_URL` - optional, default `https://api.openai.com/v1` (for Azure, OpenRouter or a proxy).
  - You can put these in a file named `.env` next to `server.js` (see `.env.example`); real environment variables win over the file. On Railway add them under *Variables*.
  - A rejected key, or an account with no credit left (`insufficient_quota`), is remembered for 10 minutes and the built-in answers are used meanwhile.
- **Reviews** (`reviews.html`, menu item *Reviews* on every page, plus a "What learners say" strip on the home page once there are reviews).
  - Anyone can read reviews at any time, logged in or not. Filter by course, sort by newest or highest rated, see the average and a bar per star.
  - Logged-in users can write one review (1-5 stars, optional course, 5-1000 characters). Writing again edits it, and it can be deleted. Guests are asked to log in to write.
  - Only the display name is shown, never the email. Text is rendered as plain text, writes are rate limited (10 per hour per user).
  - Storage: MongoDB (`reviews` collection) when `MONGODB_URI` is set, otherwise `DATA_DIR/reviews.json` (attach a volume on Railway, as for messages). Server code is in `reviews.js`, the page is `public/reviews.html` with `public/js/reviews.js` and `public/styles/reviews.css`.
  - API: `GET /api/reviews?course=&sort=new|top&limit=&offset=`, `POST /api/reviews`, `DELETE /api/reviews`.


## Demo data (45 learners, streaks and chat logs)

`scripts/seed_demo.js` fills the site with 55 fake learners and partner-chat conversations between 50 of them, for demos and screenshots.

```
npm run seed:demo                           # add / refresh demo data (JSON files in DATA_DIR, or MongoDB if MONGODB_URI is set)
node scripts/seed_demo.js --launch-days 60  # how many days the site has been live (default 60)
node scripts/seed_demo.js --password Demo1  # same, but you can log in as any demo user, e.g. dmitry.sokolov@demo.fastlang.test
npm run seed:demo:remove                    # delete all demo users and messages again
```

- **Learners:** 11 English, 10 Japanese, 10 Italian, 12 Russian and 12 Kazakh speakers, each learning English, Japanese or Italian, with a profile (native language, learning language, bio). All e-mails end in `@demo.fastlang.test` (one exception: the hand-picked account `Андрей Олегович`, `andreio@gmail.com`, defined in `SPECIAL` at the top of the script; add more there if you need them) and every record carries `demo: true`, so they can be removed cleanly. By default nobody can log in as a demo user.
- **Streaks:** about 49 live streaks (from 1 to 57 days), 3 streaks that were lost a few days ago, and 5 brand-new accounts that have not chatted yet. The site is treated as 60 days old: no account is older than that, no streak is longer than the account's age, and no chat is dated before both people had joined. Change the age with `--launch-days N`. They are produced by replaying real lesson completions through `public/js/fl_core.js`, so XP, coins, chests, streak freezes and shop items follow the real game rules.
- **Reviews:** about 35-40 reviews (average around 4.1-4.4 stars, mostly 4-5 with a few 3s and the odd 2) from learners who have done at least 3 lessons. Each is dated after the author joined, uses the author's own course and, where it mentions a streak, their real streak length. A few are written in Russian, Japanese or Italian. They appear on `reviews.html` and in the home-page strip, and `--remove` deletes them with the rest.
- **Chats:** about 48 conversations, about 650 messages, in English, Japanese and Italian: learners practise, natives gently correct, and pairs that learn each other's language switch halfway. Some recent chats have unread messages. Chats are only visible to the two people in them (demo users are never "online").
- **Dates are relative to the day you run the script.** Streaks only stay alive while the last active day is today or yesterday, so run `npm run seed:demo` again shortly before a demo (it replaces the old demo data).
- **Readable exports** are written to `demo_data/`: `streaks_report.html` (open in a browser), `streaks.csv`, `chat_logs.txt`, `chat_logs.json`, `reviews.txt`, `users_demo.json`.


## Payments, paid courses and the transaction log

The three Advanced courses (English, Japanese, Italian) cost **$45** each. The checkout looks and behaves like a real one, but **no money moves**: there is no payment provider behind it.

- **Checkout** (`checkout.html?course=english_adv`): billing details, card form with live formatting, brand detection, Luhn / expiry / CVC checks, a promo code box (`WELCOME10` = 10% off, `STUDENT20` = 20% off), a short "processing" animation and a receipt. Test cards: any valid number works, a number ending `0002` is declined and one ending `9995` has insufficient funds. A small "demo checkout" note under the form can be hidden by setting `DEMO_NOTICE = false` at the top of `public/js/checkout.js`.
- **Card data never leaves the page.** The browser sends only the card brand, the last four digits and the cardholder name; the server rejects requests that contain a full number, expiry or CVC, and the price always comes from `public/data/catalog.json` (courses with a `price`), not from the browser.
- **Paywall.** Until a course is bought, its overview and lesson pages show an "Unlock for $45" box, and the server refuses to complete lessons or open the chest (`HTTP 402`). A successful payment unlocks it immediately.
- **My transactions** (`transactions.html`, also in the account menu): every attempt (paid, failed, refunded) with receipts you can print, and a **Refund** button. Refunds are allowed within 14 days if 2 lessons or fewer were completed (see `terms.html#refunds`); the course locks again afterwards.
- **Transaction log for admins** (`admin_transactions.html`): totals, a 30-day revenue chart, revenue by course, filters, search and a **CSV export** (`/api/payments/admin.csv`). Access is limited to the e-mail addresses in the `ADMIN_EMAILS` environment variable (comma separated), for example `ADMIN_EMAILS=andreio@gmail.com`. Everyone else gets "Admins only".
- **Storage:** MongoDB collection `transactions` when `MONGODB_URI` is set, otherwise `DATA_DIR/transactions.json`. Server code is in `payments.js`.
- **Demo data:** `npm run seed:demo` now also creates the matching transactions (everyone with progress in an Advanced course has paid for it; a few failed, refunded and not-yet-started purchases are added), and writes `demo_data/transactions.csv`.

## Site clean-up (v8)

- All Latin placeholder text is replaced by real copy; the three course-detail pages (`course.html`, `course_jp.html`, `course_Ital.html`) were rebuilt from the real lessons, tutors and live reviews.
- One consistent header, footer, menu highlight, page title and course naming on every page; contact details are the same everywhere (still placeholders: replace the phone number, address and e-mail with the real ones); dead links, fake languages, social icons and the old template credits were removed.
- New pages: `terms.html`, `privacy.html`. The header search sends visitors to `courses.html?q=...`, which filters the course list.


## Purchase confirmation e-mails

After a successful payment FastLang e-mails a receipt (plain text + HTML: course, price, promo, total, card brand and last four digits, transaction and receipt numbers, a "Start the course" button, the refund rule).

- **Who gets it:** always the buyer's **account e-mail from the users database**, never an address typed into the checkout form, so nobody can use the form to send mail to a stranger. (Accounts are not e-mail-verified, so for production add a verification step.)
- **How it is sent** (set one in `.env` / Railway Variables; see `.env.example`):
  - `RESEND_API_KEY` sends through the Resend HTTP API (best on Railway, which often blocks SMTP). Needs a verified sender domain for `MAIL_FROM`.
  - `SMTP_HOST` (+ `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, optional `SMTP_SECURE`) sends through any SMTP server. Works with TLS from the start (port 465), STARTTLS (587) and plain SMTP, and with AUTH PLAIN / LOGIN. No npm packages are needed.
  - With neither set, nothing is sent: the e-mail is saved as `data/outbox/<transaction id>.html` and the checkout page does not promise an e-mail.
  - `MAIL_FROM` is the sender, `SITE_URL` is used for the links in the e-mail (otherwise the address the visitor used).
- **It never blocks a purchase.** The e-mail is sent in the background; if the mail server is down the purchase still succeeds and the transaction records `emailStatus: failed` with the reason.
- **The database remembers the result** on each transaction: `emailStatus` (`pending`, `sent`, `logged`, `failed`), `emailTo`, `emailProvider`, `emailAt`, `emailError`, `emailCount`. The admin transaction log has an **E-mail** column with a *view e-mail* link (renders the receipt exactly as sent) and the CSV export has `email_status` / `email_to`.
- **Resending:** "Email me" next to a paid transaction on *My transactions* sends it again (at most 5 times per receipt and 10 per hour per user).
- The demo data marks the seeded purchases as e-mailed (provider `demo`); nothing is actually sent for them.


## Captcha (Cloudflare Turnstile)

Register, login and the checkout can be protected with Cloudflare Turnstile (the `turnstile.patch` you supplied, extended to the payment step).

1. In the Cloudflare dashboard open **Turnstile**, add a widget and put your site's domain (for example your Railway domain) in its hostnames.
2. Set **both** environment variables (Railway -> Variables, or `.env`): `TURNSTILE_SITE_KEY` (public key) and `TURNSTILE_SECRET_KEY` (secret key). Restart the server; the log says `Captcha: Cloudflare Turnstile is ON`.
3. That's all: no key goes into any HTML file. The browser gets the public key from `/api/config`, the widget appears above the Register / Log in buttons and inside the checkout form, and the server verifies the token with Cloudflare (`siteverify`) before it registers, logs in or records a payment attempt.

Notes:
- Without both keys the captcha is **off**: no widget, nothing is loaded from Cloudflare, nothing is checked. With only one key the server prints a warning and stays off, so a half-finished setup can never lock everybody out.
- If Cloudflare cannot be reached, verification **fails closed** (the request is refused) rather than letting everything through.
- The checkout verifies the captcha last, after the card, promo and "already owned" checks, so a token is only used up by an attempt that is really recorded. After any failed attempt the form gets a fresh widget.
- To try it locally without your own keys use Cloudflare's documented test keys: site key `1x00000000000000000000AA`, secret key `1x0000000000000000000000000000000AA` (always pass).
- `TURNSTILE_VERIFY_URL` exists only so the automated tests can point the server at a mock; leave it unset.
