// functions/api/booking.js: the free times from Roei's Outlook calendar and the booking of a call on /meet.
// Runs in the build (scripts/build-cloudflare.mjs); a failure stops publication.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const load = () => import(pathToFileURL(path.join(root, 'functions/api/booking.js')).href);

const ENV = { MS_TENANT_ID: 't', MS_CLIENT_ID: 'c', MS_CLIENT_SECRET: 's', MS_MAILBOX: 'roeir@ar-fo.co.il' };
// Microsoft Graph, faked: busy is what getSchedule answers; every call is kept
function graph(busy = []) {
  const calls = [];
  const f = async (url, init) => {
    url = String(url);
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    if (url.includes('login.microsoftonline.com')) return new Response(JSON.stringify({ access_token: 'x', expires_in: 3600 }));
    if (url.endsWith('/calendar/getSchedule')) return new Response(JSON.stringify({ value: [{ scheduleItems: busy.map(([s, e]) => ({ status: 'busy', start: { dateTime: s.replace('Z', '.0000000'), timeZone: 'UTC' }, end: { dateTime: e.replace('Z', '.0000000'), timeZone: 'UTC' } })) }] }));
    if (url.endsWith('/events')) return new Response('{"id":"e1"}', { status: 201 });
    if (url.endsWith('/sendMail')) return new Response(null, { status: 202 });
    return new Response('{}');
  };
  f.calls = calls;
  return f;
}
const req = (body, origin = 'https://romanoinvest.co.il') => new Request('https://romanoinvest.co.il/api/booking', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const nextSunday10 = () => { // a Sunday 10:00 Israel time, a week or two ahead
  const d = new Date(Date.now() + 7 * 86400000);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  return d;
};

test('Israel wall-clock times convert with daylight saving', async () => {
  const m = await load();
  assert.equal(new Date(m.israelTime(2026, 12, 6, 9 * 60)).toISOString(), '2026-12-06T07:00:00.000Z'); // winter, +2
  assert.equal(new Date(m.israelTime(2026, 7, 5, 9 * 60)).toISOString(), '2026-07-05T06:00:00.000Z'); // summer, +3
});

test('slots: Sunday to Thursday 9:00-18:00, notice, and a gap around busy times', async () => {
  const m = await load();
  const now = Date.parse('2026-12-01T06:00:00Z'); // Tuesday 08:00 in Israel
  const slots = m.openSlots([{ start: Date.parse('2026-12-01T09:00:00Z'), end: Date.parse('2026-12-01T10:00:00Z') }], now);
  assert.equal(slots[0], '2026-12-01T10:30:00.000Z'); // 11:00 is the notice; 11:00-12:15 blocked by the meeting and its gap
  assert(!slots.some((s) => [5, 6].includes(new Date(Date.parse(s) + 2 * 3600000).getUTCDay())), 'no Friday or Saturday');
  assert(slots.every((s) => { const hh = new Date(Date.parse(s) + 2 * 3600000).getUTCHours(); return hh >= 9 && hh <= 17; }));
  assert(slots.includes('2026-12-01T15:30:00.000Z') && !slots.includes('2026-12-01T16:00:00.000Z'), 'the last call starts at 17:30');
});

test('a booking needs a valid slot, contact with e-mail, consent, the quiet half hour and the first answer', async () => {
  const m = await load();
  const now = Date.parse('2026-12-01T06:00:00Z');
  const ok = { slot: '2026-12-03T08:00:00.000Z', contact: { name: 'דנה כהן', phone: '050-1234567', email: 'dana@example.com' }, answers: { need: 'cash', work: 'self', when: 'xx' }, consent: true, quiet: true, ref: 'partner01<script>' };
  const b = m.buildBooking(ok, now);
  assert.equal(b.start, '2026-12-03T08:00:00.000Z');
  assert.deepEqual(b.answers.map((x) => x.key), ['need', 'work'], 'an unknown answer is dropped');
  assert.equal(b.source.ref, 'partner01script');
  assert.equal(m.buildBooking({ ...ok, quiet: false }, now).error, 'quiet');
  assert.equal(m.buildBooking({ ...ok, consent: false }, now).error, 'consent');
  assert.equal(m.buildBooking({ ...ok, contact: { ...ok.contact, email: '' } }, now).error, 'contact');
  assert.equal(m.buildBooking({ ...ok, slot: '2026-12-03T08:10:00Z' }, now).error, 'slot');
  assert.equal(m.buildBooking({ ...ok, slot: '2026-11-03T08:00:00Z' }, now).error, 'slot');
  assert.equal(m.buildBooking({ ...ok, answers: { work: 'self' } }, now).error, 'answers');
});

test('the client gets a confirmation, the quiet-time message the evening before and a reminder two hours before', async () => {
  const m = await load();
  const now = Date.parse('2026-12-01T06:00:00Z');
  const b = { start: '2026-12-03T08:00:00.000Z', contact: { name: 'דנה <b>כהן', phone: '050-1234567', email: 'd@e.co' } };
  const mails = m.clientMails(b, now);
  assert.equal(mails.length, 3);
  assert(mails[0].ics && !mails[0].at && mails[0].subject.includes('10:00'));
  assert.equal(new Date(mails[1].at).toISOString(), '2026-12-02T16:00:00.000Z'); // 18:00 the day before
  assert(mails[1].html.includes('לא מהאוטו'));
  assert.equal(new Date(mails[2].at).toISOString(), '2026-12-03T06:00:00.000Z');
  assert(!mails.some((x) => x.html.includes('<b>כהן')), 'the name is escaped');
  // booked for this afternoon: no evening-before message
  assert.equal(m.clientMails({ ...b, start: '2026-12-01T13:00:00.000Z' }, now).length, 2);
});

test('GET without the Microsoft settings says "off"; with them it lists open slots', async () => {
  const m = await load();
  let r = await m.onRequestGet({ env: {} });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).reason, 'off');
  r = await m.onRequestGet({ env: ENV }, graph());
  const j = await r.json();
  assert(j.ok && j.slots.length > 50);
});

test('POST books the slot in Outlook, sends the three e-mails and tells Roei; a taken slot is refused', async () => {
  const m = await load();
  m._resetMemory();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}'); // Formspree / Sheets
  try {
    const sun = nextSunday10();
    const slot = new Date(m.israelTime(sun.getUTCFullYear(), sun.getUTCMonth() + 1, sun.getUTCDate(), 10 * 60)).toISOString();
    const body = { slot, contact: { name: 'דנה כהן', phone: '050-7654321', email: 'dana@example.com' }, answers: { need: 'pension' }, consent: true, quiet: true };
    const g = graph();
    let r = await m.onRequestPost({ request: req(body), env: ENV }, g);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).start, slot);
    const ev = g.calls.find((c) => c.url.endsWith('/events'));
    assert(ev && ev.body.subject.includes('דנה כהן') && ev.body.start.dateTime === slot.slice(0, 19));
    const sent = g.calls.filter((c) => c.url.endsWith('/sendMail'));
    assert.equal(sent.length, 3);
    assert.equal(sent[0].body.message.attachments[0].contentType, 'text/calendar');
    assert(sent.slice(1).every((c) => c.body.message.singleValueExtendedProperties[0].id === 'SystemTime 0x3FEF'));
    // the same phone again: no second event
    r = await m.onRequestPost({ request: req(body), env: ENV }, graph());
    assert((await r.json()).duplicate);
    // another person, a slot Outlook now shows busy
    m._resetMemory();
    const busy = graph([[slot, new Date(Date.parse(slot) + 1800000).toISOString()]]);
    r = await m.onRequestPost({ request: req({ ...body, contact: { ...body.contact, phone: '050-1111111' } }), env: ENV }, busy);
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error, 'taken');
    assert(!busy.calls.some((c) => c.url.endsWith('/events')));
    // another site may not post
    r = await m.onRequestPost({ request: req(body, 'https://evil.example'), env: ENV }, graph());
    assert.equal(r.status, 403);
  } finally { globalThis.fetch = realFetch; }
});
