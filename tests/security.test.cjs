// The protections added after the security review of 2026-12-15: limits by network, a site-wide cap on bookings, no
// booking that was not recorded, no formulas in Sheets, no links in the client's greeting, and a bounded click counter.
// Runs in the build (scripts/build-cloudflare.mjs); a failure stops publication.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const load = (f) => import(pathToFileURL(path.join(root, f)).href);

function kv(fails = () => false) {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { if (fails(k)) throw new Error('KV quota'); m.set(k, v); }, delete: async (k) => { m.delete(k); }, list: async () => ({ keys: [] }) };
}
async function booking(leads, extra = {}) {
  const m = await load('functions/api/booking.js');
  m._resetFeed();
  const mails = []; const sheets = [];
  const f = async (url, init) => {
    url = String(url);
    if (url.endsWith('.ics')) return new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR');
    if (url.endsWith('/emails')) mails.push(JSON.parse(init.body));
    if (url.includes('script.google.com')) sheets.push(new URLSearchParams(String(init.body)));
    return new Response('{"id":"m1"}');
  };
  const real = globalThis.fetch; globalThis.fetch = f;
  const env = { LEADS: leads, CALENDAR_ICS_URL: 'https://calendar.invalid/a.ics', RESEND_API_KEY: 're_test', MAILER: { fetch: async () => new Response('ok') }, ...extra };
  const send = (ip, body) => m.onRequestPost({ env, request: new Request('https://romanoinvest.co.il/api/booking', { method: 'POST', headers: { Origin: 'https://romanoinvest.co.il', 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }) }, f);
  const slots = async () => (await (await m.onRequestGet({ env, request: new Request('https://romanoinvest.co.il/api/booking') }, f)).json()).slots;
  return { send, slots, mails, sheets, done: () => { globalThis.fetch = real; } };
}
const call = (slot, i = 0, name = 'דנה כהן') => ({ form: 'home', ref: 'client', slot, consent: true, contact: { name, phone: '05' + (20000000 + i), email: `t${i}@example.com` } });
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { await fn(); } finally { console.error = e; } };

test('limits count IPv6 by network and IPv4 by address', async () => {
  const { netOf } = await load('shared/guard.mjs');
  assert.equal(netOf('203.0.113.5'), '203.0.113.5');
  assert.equal(netOf('::ffff:203.0.113.5'), '203.0.113.5');
  assert.equal(netOf('2001:db8:1:2:3:4:5:6'), netOf('2001:0DB8:0001:0002::9'));
  assert.notEqual(netOf('2001:db8:1:2::1'), netOf('2001:db8:1:3::1'));
  assert.equal(netOf('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(netOf(null), 'unknown');
});

test('many addresses of one IPv6 network book no more than one visitor may', async () => {
  const b = await booking(kv());
  try {
    const s = await b.slots(); let ok = 0;
    for (let i = 0; i < 20; i++) if ((await b.send('2001:db8::' + (i + 1), call(s[i], i))).status === 200) ok++;
    assert.equal(ok, 4);
  } finally { b.done(); }
});

test('a flood from many networks stops at the site-wide cap and leaves most of the calendar open', () => quiet(async () => {
  const b = await booking(kv());
  try {
    const s = await b.slots(); let ok = 0; let last;
    for (let i = 0; i < 40; i++) { last = await b.send('198.51.100.' + i, call(s[i], i)); if (last.status === 200) ok++; }
    assert.equal(ok, 15);
    assert.equal(last.status, 429);
    assert.equal((await b.slots()).length, s.length - 15);
  } finally { b.done(); }
}));

test('a booking that cannot be recorded is refused, sends nothing and frees the slot', () => quiet(async () => {
  for (const bad of [() => true, (k) => k.startsWith('mt:bk:')]) {
    const b = await booking(kv(bad));
    try {
      const s = await b.slots();
      const r = await b.send('203.0.113.5', call(s[0]));
      assert.equal(r.status, 503);
      assert.equal(b.mails.length, 0);
      assert.equal(b.sheets.length, 0);
      assert((await b.slots()).includes(s[0]));
    } finally { b.done(); }
  }
}));

test('text that looks like a formula reaches Sheets as text; names and phones are unchanged', async () => {
  const { sheetText } = await load('shared/guard.mjs');
  for (const x of ['=1+1', '+A1', '-A1', '@SUM(A1)', ' =1']) assert.equal(sheetText(x), "'" + x);
  for (const x of ['דנה כהן', '+972-50-1234567', '052-1234567', '']) assert.equal(sheetText(x), x);
  const b = await booking(kv());
  try {
    const s = await b.slots();
    assert.equal((await b.send('203.0.113.5', call(s[0], 1, '=IMPORTXML("https://x.example")'))).status, 200);
    assert.equal(b.sheets[0].get('שם מלא')[0], "'");
    assert.equal(b.sheets[0].get('טלפון'), '0520000001');
  } finally { b.done(); }
  for (const f of ['contact', 'lead']) assert.match(fs.readFileSync(path.join(root, `functions/api/${f}.js`), 'utf8'), /body\.set\(k, sheetText\(v\)\)/);
});

test('the e-mail to the typed address never carries a link from the name', async () => {
  const { greetingName } = await load('shared/guard.mjs');
  assert.equal(greetingName('דנה כהן'), 'דנה');
  assert.equal(greetingName("ג'ני לוי"), "ג'ני");
  assert.equal(greetingName('evil.example/win now'), 'evil');
  assert.equal(greetingName('123 ab'), '');
  const b = await booking(kv());
  try {
    const s = await b.slots();
    await b.send('203.0.113.5', call(s[0], 2, 'promo.example/win'));
    const mine = b.mails.filter((x) => x.to[0] === 't2@example.com');
    assert(mine.length && mine.every((x) => !(x.subject + x.html).includes('promo.example')));
  } finally { b.done(); }
});

test('the click counter takes only our own pages, and stops writing at its limits', async () => {
  const c = await load('functions/api/count.js');
  c._resetMemory();
  const st = kv(); let writes = 0; const put = st.put; st.put = (...a) => { writes++; return put(...a); };
  const hit = (ip, origin = 'https://romanoinvest.co.il', env = { STATS: st }) => c.onRequestPost({ env, request: new Request('https://romanoinvest.co.il/api/count', { method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': ip }, body: 'contact:phone' }) });
  assert.equal((await hit('203.0.113.1', 'https://evil.example')).status, 403);
  assert.equal(writes, 0);
  for (let i = 0; i < 250; i++) assert.equal((await hit('203.0.113.1')).status, 204);
  assert.equal(writes, 200, 'one network');
  for (let i = 0; i < 900; i++) await hit('198.51.100.' + (i % 200));
  assert.equal(writes, 600, 'all together');
});

test('the questionnaire shows typed answers as text', () => {
  const html = fs.readFileSync(path.join(root, 'business-site/questionnaire/index.html'), 'utf8');
  assert(html.includes('<span>${escapeHtml(answerText)}</span>'));
  assert(!html.includes('value="${value}"') && !html.includes(`value="\${answers[q.id] || ''}"`));
});

test('with the Turnstile secret set, a booking needs a valid token; "no time fits" and an outage do not block people', () => quiet(async () => {
  const { isHuman } = await load('functions/api/booking.js');
  const says = (j) => async () => new Response(JSON.stringify(j));
  const on = { TURNSTILE_SECRET: 's' };
  assert.equal(await isHuman({}, ''), true, 'off until the secret is set');
  assert.equal(await isHuman(on, '', says({ success: true, action: 'booking' })), false);
  assert.equal(await isHuman(on, 't', says({ success: true, action: 'booking' })), true);
  assert.equal(await isHuman(on, 't', says({ success: true, action: 'other' })), false);
  assert.equal(await isHuman(on, 't', says({ success: false, 'error-codes': ['invalid-input-response'] })), false);
  assert.equal(await isHuman(on, 't', says({ success: false, 'error-codes': ['invalid-input-secret'] })), true, 'a wrong secret must not stop real bookings');
  assert.equal(await isHuman(on, 't', async () => { throw new Error('down'); }), true);
  const b = await booking(kv(), on);
  try {
    const s = await b.slots();
    const r = await b.send('203.0.113.5', call(s[0]));
    assert.equal(r.status, 403);
    assert.equal(b.mails.length, 0);
    const q = await b.send('203.0.113.6', { form: 'home', request: true, callback: 'any', consent: true, answers: { need: 'cash' }, contact: { name: 'דנה כהן', phone: '0521234567', email: '' } });
    assert.equal(q.status, 200);
  } finally { b.done(); }
}));

test('the published site carries its security headers', () => {
  const h = fs.readFileSync(path.join(root, 'dist/_headers'), 'utf8');
  for (const x of ["frame-ancestors 'self'", "object-src 'none'", "script-src 'self'", 'X-Frame-Options: SAMEORIGIN', 'Strict-Transport-Security: max-age=']) assert(h.includes(x), x);
});
