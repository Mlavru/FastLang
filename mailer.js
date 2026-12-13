'use strict';
/*
 * FastLang mailer. Zero dependencies.
 *
 * Sends the purchase confirmation ("receipt") e-mail. Delivery mode is picked from environment variables:
 *
 *   RESEND_API_KEY=re_...        send through the Resend HTTP API (https://resend.com). Recommended on hosts that block SMTP (e.g. Railway).
 *   SMTP_HOST=smtp.example.com   send through any SMTP server. Also: SMTP_PORT (587 default; 465 = TLS from the start), SMTP_USER, SMTP_PASS,
 *                                SMTP_SECURE=true|false (TLS from the start; default true only for port 465), SMTP_REJECT_UNAUTHORIZED=0 (accept self-signed certs; testing only)
 *   (neither set)                "outbox" mode: nothing leaves the server, the e-mail is written to DATA_DIR/outbox/<transaction>.html so you can open it.
 *
 *   MAIL_FROM="FastLang <no-reply@yourdomain.com>"   the sender (must be a domain you are allowed to send from)
 *   SITE_URL=https://your-site.example               used for the links inside the e-mail (otherwise taken from the request)
 *
 * send() never throws: it resolves to { status: 'sent' | 'logged' | 'failed', provider, error? }.
 */
const fs = require('fs');
const path = require('path');
const net = require('net');
const tls = require('tls');
const os = require('os');
const https = require('https');
const http = require('http');
const crypto = require('crypto');

const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = c => '$' + (c / 100).toFixed(2);
const noCrlf = s => String(s).replace(/[\r\n]+/g, ' ').trim();
const EMAIL_RE = /^[^@\s<>,;"']+@[^@\s<>,;"']+\.[^@\s<>,;"']+$/;
const address = s => { const m = String(s).match(/<([^>]+)>/); return (m ? m[1] : String(s)).trim(); };

module.exports = function create(opts) {
  const dataDir = opts.dataDir;
  const env = () => process.env;

  function mode() {
    if ((env().RESEND_API_KEY || '').trim()) return 'resend';
    if ((env().SMTP_HOST || '').trim()) return 'smtp';
    return 'log';
  }
  const from = () => noCrlf(env().MAIL_FROM || 'FastLang <no-reply@fastlang.example>');

  /* ---------- the receipt e-mail (plain text + HTML) ---------- */
  function buildReceipt(d) {
    // d: { tx, courseName, customerName, baseUrl, refundDays, refundMaxLessons }
    const t = d.tx, no = 'R-' + String(t.no || 0).padStart(6, '0'), base = String(d.baseUrl || '').replace(/\/+$/, '');
    const when = new Date(t.createdAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    const courseUrl = base + '/learn_' + t.course + '.html', txUrl = base + '/transactions.html';
    const lines = [
      ['Receipt', no], ['Transaction', t.id], ['Date', when], ['Course', d.courseName], ['Price', money(t.list)],
      ...(t.discountPct ? [['Promo ' + t.promo, '-' + money(t.list - t.amount)]] : []),
      ['Total paid', money(t.amount)], ['Paid with', t.brand + ' ending ' + t.last4]
    ];
    const subject = 'Your FastLang receipt ' + no + ': ' + d.courseName;
    const text = [
      'Hi ' + d.customerName + ',', '',
      'Thank you! Your payment was successful and ' + d.courseName + ' is now unlocked on your account.', '',
      ...lines.map(l => l[0].padEnd(14) + l[1]), '',
      'Start the course: ' + courseUrl, 'All your receipts: ' + txUrl, '',
      'Changed your mind? You can refund this course yourself within ' + d.refundDays + ' days if you have completed ' + d.refundMaxLessons + ' lessons or fewer.', '',
      'Happy learning,', 'The FastLang team'
    ].join('\n');
    const row = (k, v, bold) => '<tr><td style="padding:7px 0;color:#777;font-size:14px;' + (bold ? 'border-top:1px solid #e6e6f0' : '') + '">' + esc(k) + '</td><td style="padding:7px 0;text-align:right;font-size:14px;color:#232323;' + (bold ? 'font-weight:700;font-size:16px;border-top:1px solid #e6e6f0' : '') + '">' + esc(v) + '</td></tr>';
    const html = '<!DOCTYPE html><html><body style="margin:0;background:#f3f3fb;font-family:Arial,Helvetica,sans-serif">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">' +
      '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden">' +
      '<tr><td style="background:#2e21df;padding:22px 28px;color:#ffffff;font-size:22px;font-weight:700">FastLang</td></tr>' +
      '<tr><td style="padding:28px">' +
      '<h1 style="margin:0 0 10px;font-size:22px;color:#232323">Payment successful</h1>' +
      '<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#444">Hi ' + esc(d.customerName) + ', thank you! <b>' + esc(d.courseName) + '</b> is now unlocked on your account.</p>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fafaff;border-radius:10px;padding:8px 18px">' +
      lines.slice(0, -2).map(l => row(l[0], l[1])).join('') + row('Total paid', money(t.amount), true) + row('Paid with', t.brand + ' ending ' + t.last4) +
      '</table>' +
      '<p style="text-align:center;margin:26px 0"><a href="' + esc(courseUrl) + '" style="background:#2e21df;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:10px;display:inline-block">Start the course</a></p>' +
      '<p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#777">You can refund this course yourself within ' + d.refundDays + ' days if you have completed ' + d.refundMaxLessons + ' lessons or fewer. Find all your receipts under <a href="' + esc(txUrl) + '" style="color:#2e21df">My transactions</a>.</p>' +
      '</td></tr><tr><td style="padding:16px 28px;background:#fafaff;color:#999;font-size:12px">Transaction ' + esc(t.id) + ' &middot; This is an automatic message about your FastLang purchase.</td></tr>' +
      '</table></td></tr></table></body></html>';
    return { subject, text, html };
  }

  /* ---------- delivery: Resend HTTP API ---------- */
  function viaResend(msg) {
    const url = new URL(env().RESEND_API_URL || 'https://api.resend.com/emails');
    const body = JSON.stringify({ from: from(), to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text });
    const lib = url.protocol === 'http:' ? http : https;
    return new Promise((resolve, reject) => {
      const r = lib.request({ hostname: url.hostname, port: url.port || undefined, path: url.pathname + url.search, method: 'POST', timeout: 15000,
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env().RESEND_API_KEY.trim(), 'content-length': Buffer.byteLength(body) } }, resp => {
        const ch = []; resp.on('data', c => ch.push(c));
        resp.on('end', () => {
          let j = {}; try { j = JSON.parse(Buffer.concat(ch).toString('utf8')); } catch (e) { /* not json */ }
          resp.statusCode >= 200 && resp.statusCode < 300 ? resolve(j.id || '') : reject(new Error('Resend ' + resp.statusCode + ' ' + (j.message || j.error || '')));
        });
      });
      r.on('timeout', () => r.destroy(new Error('Resend timed out')));
      r.on('error', reject);
      r.end(body);
    });
  }

  /* ---------- delivery: SMTP (a small client: TLS or STARTTLS, AUTH PLAIN / LOGIN) ---------- */
  function b64lines(s) { return Buffer.from(s, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n'); }
  function mime(msg) {
    const boundary = '=_fl_' + crypto.randomBytes(12).toString('hex');
    const sender = from(), domain = (address(sender).split('@')[1] || 'fastlang.example');
    const head = [
      'From: ' + sender, 'To: ' + msg.to, 'Subject: =?UTF-8?B?' + Buffer.from(msg.subject, 'utf8').toString('base64') + '?=',
      'Date: ' + new Date().toUTCString().replace('GMT', '+0000'), 'Message-ID: <' + crypto.randomBytes(12).toString('hex') + '@' + domain + '>',
      'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="' + boundary + '"'
    ].join('\r\n');
    const part = (type, body) => '--' + boundary + '\r\nContent-Type: ' + type + '; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + b64lines(body) + '\r\n';
    return head + '\r\n\r\n' + part('text/plain', msg.text) + part('text/html', msg.html) + '--' + boundary + '--\r\n';
  }

  function viaSmtp(msg) {
    const cfg = env(), host = cfg.SMTP_HOST.trim(), port = parseInt(cfg.SMTP_PORT, 10) || 587;
    const secure = cfg.SMTP_SECURE ? /^(1|true|yes)$/i.test(cfg.SMTP_SECURE) : port === 465;
    const reject = cfg.SMTP_REJECT_UNAUTHORIZED === '0' ? false : true;
    return new Promise((resolve, reject2) => {
      let sock, buf = '', waiter = null, done = false;
      const fail = e => { if (!done) { done = true; try { sock.destroy(); } catch (x) { /* already closed */ } reject2(e instanceof Error ? e : new Error(String(e))); } };
      const timer = setTimeout(() => fail(new Error('SMTP timed out')), 25000);
      function onData(chunk) { buf += chunk.toString('utf8'); pump(); }
      function pump() {
        if (!waiter) return;
        const lines = buf.split('\r\n'); // a reply is complete when its last line is "NNN text" (no dash)
        for (let i = 0; i < lines.length - 1; i++) {
          if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) {
            const reply = lines.slice(0, i + 1); buf = lines.slice(i + 1).join('\r\n');
            const w = waiter; waiter = null; w({ code: parseInt(reply[0].slice(0, 3), 10), text: reply.map(l => l.slice(4)).join('\n') }); return;
          }
        }
      }
      const reply = () => new Promise(res => { waiter = res; pump(); });
      const cmd = async (line, ok) => {
        sock.write(line + '\r\n');
        const r = await reply();
        if (!ok.includes(r.code)) throw new Error('SMTP ' + r.code + ' ' + r.text.split('\n')[0] + ' (after ' + line.split(' ')[0] + ')');
        return r;
      };
      const wire = s => { sock = s; s.on('data', onData);   // no setEncoding: a plain socket that is later upgraded to TLS must stay in binary mode
         s.on('error', fail); s.on('close', () => { if (!done) fail(new Error('SMTP connection closed')); }); };
      const ehlo = async () => cmd('EHLO ' + (os.hostname().replace(/[^\w.-]/g, '') || 'fastlang'), [250]);

      (async () => {
        wire(secure ? tls.connect({ host, port, servername: host, rejectUnauthorized: reject }) : net.connect({ host, port }));
        const g = await reply(); if (g.code !== 220) throw new Error('SMTP greeting ' + g.code);
        let ext = (await ehlo()).text;
        if (!secure && /STARTTLS/i.test(ext)) {
          await cmd('STARTTLS', [220]);
          sock.removeAllListeners('data'); sock.removeAllListeners('close'); sock.removeAllListeners('error'); buf = '';
          const plain = sock; const up = tls.connect({ socket: plain, servername: host, rejectUnauthorized: reject });
          await new Promise((res, rej) => { up.once('secureConnect', res); up.once('error', rej); });
          wire(up); ext = (await ehlo()).text;
        }
        if (cfg.SMTP_USER) {
          const user = cfg.SMTP_USER, pass = cfg.SMTP_PASS || '';
          if (/AUTH[^\n]*PLAIN/i.test(ext) || !/AUTH[^\n]*LOGIN/i.test(ext)) await cmd('AUTH PLAIN ' + Buffer.from('\0' + user + '\0' + pass).toString('base64'), [235]);
          else { await cmd('AUTH LOGIN', [334]); await cmd(Buffer.from(user).toString('base64'), [334]); await cmd(Buffer.from(pass).toString('base64'), [235]); }
        }
        await cmd('MAIL FROM:<' + address(from()) + '>', [250]);
        await cmd('RCPT TO:<' + msg.to + '>', [250, 251]);
        await cmd('DATA', [354]);
        sock.write(mime(msg).replace(/\r\n\./g, '\r\n..') + '\r\n.\r\n');
        await (async () => { const r = await reply(); if (r.code !== 250) throw new Error('SMTP rejected the message: ' + r.code + ' ' + r.text.split('\n')[0]); })();
        try { sock.write('QUIT\r\n'); } catch (e) { /* ignore */ }
        done = true; clearTimeout(timer); sock.end(); resolve();
      })().catch(e => { clearTimeout(timer); fail(e); });
    });
  }

  /* ---------- delivery: outbox (nothing leaves the server) ---------- */
  function toOutbox(msg, key) {
    const dir = path.join(dataDir, 'outbox'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, String(key).replace(/[^\w.-]/g, '_') + '.html');
    fs.writeFileSync(file, '<!-- To: ' + esc(msg.to) + ' | Subject: ' + esc(msg.subject) + ' -->\n' + msg.html);
    return file;
  }

  async function send(msg, key) {
    const provider = mode();
    try {
      if (!EMAIL_RE.test(msg.to || '')) throw new Error('Invalid recipient address');
      msg = Object.assign({}, msg, { subject: noCrlf(msg.subject) });
      if (provider === 'resend') await viaResend(msg);
      else if (provider === 'smtp') await viaSmtp(msg);
      else { toOutbox(msg, key); return { status: 'logged', provider: 'outbox' }; }
      return { status: 'sent', provider };
    } catch (e) {
      return { status: 'failed', provider, error: String(e.message || e).slice(0, 300) };
    }
  }

  return { mode, buildReceipt, send, from, emailOk: s => EMAIL_RE.test(s || '') };
};
