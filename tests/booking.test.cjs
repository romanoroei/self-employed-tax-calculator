// functions/api/booking.js and shared/ics-busy.mjs: the free times from Roei's published Outlook calendar and the booking of a call on /meet.
// Runs in the build (scripts/build-cloudflare.mjs); a failure stops publication.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const load = () => import(pathToFileURL(path.join(root, 'functions/api/booking.js')).href);

const ENV = { CALENDAR_ICS_URL: 'https://outlook.office365.com/owa/calendar/x/y/calendar.ics', RESEND_API_KEY: 're_test' };
// Outlook's published feed and Resend, faked: busy is [[startISO, endISO]] in UTC; every call is kept
function services(busy = []) {
  const calls = [];
  const vevents = busy.map(([s, e], i) => ['BEGIN:VEVENT', `UID:b${i}`, `DTSTART:${s.replace(/[-:]/g, '').slice(0, 15)}Z`, `DTEND:${e.replace(/[-:]/g, '').slice(0, 15)}Z`, 'X-MICROSOFT-CDO-BUSYSTATUS:BUSY', 'END:VEVENT'].join('\r\n'));
  const f = async (url, init) => {
    url = String(url);
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ url, body, headers: (init && init.headers) || {} });
    if (url.endsWith('.ics')) return new Response(['BEGIN:VCALENDAR', ...vevents, 'END:VCALENDAR'].join('\r\n'));
    if (url === 'https://api.resend.com/emails') return new Response('{"id":"m1"}');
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

test('slots: Sunday to Thursday, every full hour 9:00-17:00 except 13:00-15:00, notice, and a gap around busy times', async () => {
  const m = await load();
  const now = Date.parse('2026-12-01T06:00:00Z'); // Tuesday 08:00 in Israel
  const slots = m.openSlots([{ start: Date.parse('2026-12-01T09:00:00Z'), end: Date.parse('2026-12-01T10:00:00Z') }], now);
  assert.equal(slots[0], '2026-12-01T13:00:00.000Z'); // 11:00 is the notice; 11:00 and 12:00 blocked by the meeting and its gap; 13-15 closed
  assert(!slots.some((s) => [5, 6].includes(new Date(Date.parse(s) + 2 * 3600000).getUTCDay())), 'no Friday or Saturday');
  assert(slots.every((s) => { const hh = new Date(Date.parse(s) + 2 * 3600000).getUTCHours(); return hh >= 9 && hh <= 17; }));
  assert(slots.includes('2026-12-01T15:00:00.000Z') && !slots.includes('2026-12-01T15:30:00.000Z'), 'the last call starts at 17:00');
  assert(slots.every((s) => Date.parse(s) % 3600000 === 0), 'on the full hour');
  assert(!slots.some((s) => { const hh = new Date(Date.parse(s) + 2 * 3600000).getUTCHours(); return hh === 13 || hh === 14; }), 'no calls 13:00-15:00');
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

test('busy times from an Outlook feed: time zones, weekly series, exceptions, moved and free events, all-day', async () => {
  const { busyFromIcs } = await import(pathToFileURL(path.join(root, 'shared/ics-busy.mjs')).href);
  const feed = ['BEGIN:VCALENDAR', 'BEGIN:VTIMEZONE', 'TZID:Israel Standard Time', 'BEGIN:STANDARD', 'DTSTART:16010101T020000', 'END:STANDARD', 'END:VTIMEZONE',
    'BEGIN:VEVENT', 'UID:one', 'DTSTART;TZID=Israel Standard Time:20261201T100000', 'DTEND;TZID=Israel Standard Time:20261201T110000', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'END:VALARM', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:week', 'DTSTART;TZID=Israel Standard Time:20260301T090000', 'DTEND;TZID=Israel Standard Time:20260301T093000',
    'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=SU,TU;WKST=SU', 'EXDATE;TZID=Israel Standard Time:20261208T090000', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:week', 'RECURRENCE-ID;TZID=Israel Standard Time:20261206T090000', 'DTSTART;TZID=Israel Standard Time:20261206T140000', 'DTEND;TZID=Israel Standard Time:20261206T143000', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:month', 'DTSTART;VALUE=DATE:20260115', 'DTEND;VALUE=DATE:20260116', 'RRULE:FREQ=MONTHLY;BYDAY=-1TH', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:free', 'DTSTART:20261202T080000Z', 'DURATION:PT1H', 'X-MICROSOFT-CDO-BUSYSTATUS:FREE', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:gone', 'DTSTART:20261203T080000Z', 'DTEND:20261203T090000Z', 'STATUS:CANCELLED', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:long', 'DTSTART;TZID=Asia/Jerusalem:20261210T13', 'END:VEVENT',
    'END:VCALENDAR'].join('\r\n');
  const iso = (x) => [new Date(x.start).toISOString(), new Date(x.end).toISOString()];
  const busy = busyFromIcs(feed, Date.parse('2026-11-30T00:00Z'), Date.parse('2026-12-31T00:00Z')).map(iso);
  assert.deepEqual(busy.slice(0, 3), [
    ['2026-12-01T07:00:00.000Z', '2026-12-01T07:30:00.000Z'], // Tuesday of the series, 9:00 Israel (winter, +2)
    ['2026-12-01T08:00:00.000Z', '2026-12-01T09:00:00.000Z'], // the single meeting, 10:00-11:00
    ['2026-12-06T12:00:00.000Z', '2026-12-06T12:30:00.000Z'], // Sunday's occurrence moved to 14:00
  ]);
  assert(!busy.some(([s]) => s === '2026-12-06T07:00:00.000Z'), 'the moved occurrence is not also at 9:00');
  assert(!busy.some(([s]) => s === '2026-12-08T07:00:00.000Z'), 'EXDATE removes an occurrence');
  assert(busy.some(([s]) => s === '2026-12-13T07:00:00.000Z'), 'the series goes on');
  assert(!busy.some(([s]) => s.startsWith('2026-12-02T08') || s.startsWith('2026-12-03T08')), 'free and cancelled do not block');
  assert(busy.some(([s, e]) => s === '2026-12-30T22:00:00.000Z' && e === '2026-12-31T22:00:00.000Z'), 'last Thursday of the month, the whole day in Israel');
  // summer time and a series that ended
  const summer = busyFromIcs('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;TZID="Israel Standard Time":20260701T090000\r\nDTEND;TZID="Israel Standard Time":20260701T100000\r\nRRULE:FREQ=DAILY;COUNT=2\r\nEND:VEVENT\r\nEND:VCALENDAR', Date.parse('2026-06-01T00:00Z'), Date.parse('2026-08-01T00:00Z')).map(iso);
  assert.deepEqual(summer.map((x) => x[0]), ['2026-07-01T06:00:00.000Z', '2026-07-02T06:00:00.000Z']);
});

test('GET without the calendar settings says "off"; with them it lists open slots from the feed', async () => {
  const m = await load();
  m._resetFeed();
  let r = await m.onRequestGet({ env: {} });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).reason, 'off');
  r = await m.onRequestGet({ env: ENV }, services());
  const j = await r.json();
  assert(j.ok && j.slots.length > 50);
  m._resetFeed();
  r = await m.onRequestGet({ env: ENV }, async () => new Response('nope', { status: 404 }));
  assert.equal(r.status, 502);
});

test('POST checks the slot, keeps it busy, sends the three e-mails, invites Roei and tells him; a taken slot is refused', async () => {
  const m = await load();
  m._resetMemory(); m._resetFeed();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}'); // Sheets
  try {
    const sun = nextSunday10();
    const slot = new Date(m.israelTime(sun.getUTCFullYear(), sun.getUTCMonth() + 1, sun.getUTCDate(), 10 * 60)).toISOString();
    const body = { slot, contact: { name: 'דנה כהן', phone: '050-7654321', email: 'dana@example.com' }, answers: { need: 'pension' }, consent: true, quiet: true };
    const g = services();
    let r = await m.onRequestPost({ request: req(body), env: ENV }, g);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.start, slot);
    assert.equal(j.mailed, true);
    const sent = g.calls.filter((c) => c.url === 'https://api.resend.com/emails');
    assert.equal(sent.length, 5, 'three to the client, the invite and Roei\'s own reminder');
    const toClient = sent.filter((c) => c.body.to[0] === 'dana@example.com');
    assert.equal(toClient.length, 3);
    assert(toClient[0].body.attachments[0].content_type.startsWith('text/calendar') && !toClient[0].body.scheduled_at);
    assert(toClient.slice(1).every((c) => c.body.scheduled_at), 'the reminders are scheduled sends');
    const toRoei = sent.find((c) => c.body.to[0] === 'roeir@ar-fo.co.il' && c.body.attachments);
    const remind = sent.find((c) => c.body.to[0] === 'roeir@ar-fo.co.il' && c.body.scheduled_at);
    assert(remind && Date.parse(remind.body.scheduled_at) === Date.parse(slot) - 3600000 && remind.body.html.includes('050-7654321'), 'Roei gets a reminder an hour before');
    assert(toRoei && toRoei.body.reply_to === 'dana@example.com');
    const inv = Buffer.from(toRoei.body.attachments[0].content, 'base64').toString('utf8').replace(/\r\n /g, '');
    assert(inv.includes('METHOD:REQUEST') && inv.includes('ATTENDEE') && inv.includes('דנה כהן'));
    assert(new Set(sent.map((c) => c.headers['Idempotency-Key'])).size === 5, 'each send has its own idempotency key');
    // the same phone again: no second booking
    r = await m.onRequestPost({ request: req(body), env: ENV }, services());
    assert((await r.json()).duplicate);
    // another person, the same slot: busy at once, before Outlook shows it
    r = await m.onRequestPost({ request: req({ ...body, contact: { ...body.contact, phone: '050-2222222' } }), env: ENV }, services());
    assert.equal(r.status, 409);
    r = await m.onRequestGet({ env: ENV }, services());
    assert(!(await r.json()).slots.includes(slot), 'GET no longer offers it');
    // another person, a slot Outlook shows busy
    m._resetMemory(); m._resetFeed();
    const busy = services([[slot, new Date(Date.parse(slot) + 1800000).toISOString()]]);
    r = await m.onRequestPost({ request: req({ ...body, contact: { ...body.contact, phone: '050-1111111' } }), env: ENV }, busy);
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error, 'taken');
    assert(!busy.calls.some((c) => c.url.includes('resend')));
    // another site may not post
    r = await m.onRequestPost({ request: req(body, 'https://evil.example'), env: ENV }, services());
    assert.equal(r.status, 403);
  } finally { globalThis.fetch = realFetch; }
});

test('the compass books into the same calendar: its topics and summary, ref=compass, personal wording, no quiet box needed', async () => {
  const m = await load();
  m._resetMemory(); m._resetFeed();
  const realFetch = globalThis.fetch;
  const posted = [];
  globalThis.fetch = async (url, init) => { posted.push({ url: String(url), body: init && init.body }); return new Response('{}'); };
  try {
    const now = Date.parse('2026-12-01T06:00:00Z');
    const base = { form: 'compass', slot: '2026-12-03T08:00:00.000Z', contact: { name: 'יוסי לוי', phone: '050-3333333', email: 'yossi@example.com' }, goals: ['פנסיה', 'משהו אחר', 'פנסיה', 'ביטוחים'], summary: 'סיכום המצפן\nעדיפות: פנסיה', sessionId: 'abc-123<x>', consent: true, ref: 'partner01', utm_source: 'instagram' };
    const b = m.buildBooking(base, now);
    assert.equal(b.form, 'compass');
    assert.deepEqual(b.source, { ref: 'compass', utm_source: 'instagram' }, 'the source is always the compass');
    assert.equal(b.answers[0].a, 'פנסיה, ביטוחים', 'only known topics, once each');
    assert.equal(b.sessionId, 'abc-123x');
    assert.equal(m.buildBooking({ ...base, consent: false }, now).error, 'consent');
    assert.equal(m.buildBooking({ ...base, contact: { ...base.contact, email: '' } }, now).error, 'contact');
    const mails = m.clientMails(b, now);
    assert.equal(mails.length, 3);
    assert(mails.every((x) => x.html.includes('אליך') && !/אליכם|שלכם|לכם|צריכים|רוצים/.test(x.html) && !x.html.includes('אלייך')), 'personal wording');
    const lead = m.buildMail(b, m.hebrewWhen(b.start));
    assert(lead.html.includes('המצפן') && lead.html.includes('עדיפות: פנסיה') && lead.html.includes('ref=compass'));
    const inv = m.invite(b, 'meet@romanoinvest.co.il', 'roeir@ar-fo.co.il');
    assert(inv.includes('מצפן') && !inv.includes('קהילה'));

    // through the endpoint, on a real open slot
    const sun = nextSunday10();
    const slot = new Date(m.israelTime(sun.getUTCFullYear(), sun.getUTCMonth() + 1, sun.getUTCDate(), 10 * 60)).toISOString();
    const g = services();
    const r = await m.onRequestPost({ request: req({ ...base, slot }), env: ENV }, g);
    assert.equal(r.status, 200);
    const sent = g.calls.filter((c) => c.url === 'https://api.resend.com/emails');
    assert.equal(sent.length, 5);
    const owner = sent.filter((c) => c.body.to[0] === 'roeir@ar-fo.co.il');
    assert(owner.length === 2 && owner.every((c) => c.body.html.includes('עדיפות: פנסיה')), 'the invite and the reminder carry the compass summary');
    const invIcs = Buffer.from(owner.find((c) => c.body.attachments).body.attachments[0].content, 'base64').toString('utf8').replace(/\r\n /g, '');
    assert(invIcs.includes('עדיפות: פנסיה'), 'the calendar event carries the summary');
    const sheets = posted.find((p) => p.url.includes('script.google.com'));
    assert(sheets && new URLSearchParams(sheets.body).get('מקור') === 'המצפן הפיננסי – שיחה נקבעה');
  } finally { globalThis.fetch = realFetch; }
});

test('the WhatsApp link page /book books as the home page with ref=wa, told apart in the e-mails, Sheets and the rebook link', async () => {
  const m = await load();
  const now = Date.parse('2026-12-01T06:00:00Z');
  const base = { form: 'home', ref: 'wa', slot: '2026-12-03T08:00:00.000Z', contact: { name: 'דנה כהן', phone: '050-4444444', email: 'dana@example.com' }, answers: { need: 'pension', focus: 'fees', status: 'self', when: 'now' }, consent: true, utm_source: 'whatsapp' };
  const b = m.buildBooking(base, now);
  assert.equal(b.form, 'home');
  assert.deepEqual(b.source, { ref: 'wa', utm_source: 'whatsapp' });
  assert.deepEqual(m.buildBooking({ ...base, ref: 'other' }, now).source, { ref: 'home', utm_source: 'whatsapp' }, 'any other ref is the home page');
  const lead = m.buildMail(b, m.hebrewWhen(b.start));
  assert(lead.html.includes('וואטסאפ') && lead.html.includes('ref=wa'));
  assert(m.invite(b, 'meet@romanoinvest.co.il', 'roeir@ar-fo.co.il').includes('וואטסאפ'));
  assert(m.clientMails(b, now).every((x) => x.html.includes('אליך') && !/אליכם|שלכם|לכם|צריכים|רוצים/.test(x.html)), 'personal wording');
  assert(m.rebookUrl(b).endsWith('/book'));
  const r = m.buildBooking({ ...base, request: true, callback: 'any', slot: undefined }, now);
  assert.equal(m.requestSource(r), 'קישור וואטסאפ /book – לא מצא שעה ביומן, לחזור לתיאום');
});

test('an existing client (/book?client=1, ref=client) books with no questions, told apart in the e-mails and the rebook link', async () => {
  const m = await load();
  const now = Date.parse('2026-12-01T06:00:00Z');
  const base = { form: 'home', ref: 'client', slot: '2026-12-03T08:00:00.000Z', contact: { name: 'דנה כהן', phone: '050-4444444', email: 'dana@example.com' }, answers: { need: 'cash' }, consent: true };
  const b = m.buildBooking(base, now);
  assert.equal(b.form, 'home');
  assert.deepEqual(b.source, { ref: 'client' });
  assert.deepEqual(b.answers, [], 'no questions for an existing client');
  assert.equal(m.buildBooking({ ...base, ref: 'wa', answers: {} }, now).error, 'answers', 'everyone else still picks a topic');
  const lead = m.buildMail(b, m.hebrewWhen(b.start));
  assert(lead.html.includes('לקוח קיים') && lead.html.includes('ref=client'));
  assert(m.invite(b, 'meet@romanoinvest.co.il', 'roeir@ar-fo.co.il').includes('לקוח קיים'));
  const confirm = m.clientMails(b, now)[0].html;
  assert(!confirm.includes('התשובות שלך') && !confirm.includes('מה כדאי להכין'), 'no talk of answers or preparation');
  assert(m.rebookUrl(b).endsWith('/book-a-meeting'));
  const r = m.buildBooking({ ...base, request: true, callback: 'any', slot: undefined, answers: {} }, now);
  assert.equal(m.requestSource(r), 'לקוח קיים, קישור /book-a-meeting – לא מצא שעה ביומן, לחזור לתיאום');
});

test('the home page books into the same calendar: its three questions, ref=home, personal wording, the newsletter consent', async () => {
  const m = await load();
  m._resetMemory(); m._resetFeed();
  const realFetch = globalThis.fetch;
  const posted = [];
  globalThis.fetch = async (url, init) => { posted.push({ url: String(url), body: init && init.body }); return new Response('{}'); };
  try {
    const now = Date.parse('2026-12-01T06:00:00Z');
    const base = { form: 'home', slot: '2026-12-03T08:00:00.000Z', contact: { name: 'דנה כהן', phone: '050-4444444', email: 'dana@example.com' }, answers: { need: 'cash', amount: '300to600', status: 'self', when: 'bogus' }, note: 'יש לי קופת גמל ישנה', consent: true, marketing: true, ref: 'partner01', utm_source: 'google' };
    const b = m.buildBooking(base, now);
    assert.equal(b.form, 'home');
    assert.deepEqual(b.source, { ref: 'home', utm_source: 'google' }, 'the source is always the home page');
    assert.deepEqual(b.answers.map((x) => x.a), ['כסף פנוי להשקעה', '300 עד 600 אלף ₪', 'עצמאי/ת'], 'only known answers, the follow-up after the topic');
    assert.equal(b.marketing, true);
    assert.equal(m.buildBooking({ ...base, consent: false }, now).error, 'consent');
    assert.equal(m.buildBooking({ ...base, answers: { status: 'self' } }, now).error, 'answers', 'the topic is needed');
    assert.equal(m.buildBooking({ ...base, contact: { ...base.contact, email: '' } }, now).error, 'contact');
    const mails = m.clientMails(b, now);
    assert.equal(mails.length, 3);
    assert(mails.every((x) => x.html.includes('אליך') && !/אליכם|שלכם|לכם|צריכים|רוצים/.test(x.html) && !x.html.includes('אלייך') && !x.html.includes('המצפן')), 'personal wording, not the compass');
    const lead = m.buildMail(b, m.hebrewWhen(b.start));
    assert(lead.html.includes('דף הבית') && lead.html.includes('ref=home') && lead.html.includes('הסכמה לדיוור') && lead.html.includes('קופת גמל ישנה'));
    const inv = m.invite(b, 'meet@romanoinvest.co.il', 'roeir@ar-fo.co.il');
    assert(inv.includes('אתר') && !inv.includes('קהילה') && !inv.includes('מצפן'));

    const sun = nextSunday10();
    const slot = new Date(m.israelTime(sun.getUTCFullYear(), sun.getUTCMonth() + 1, sun.getUTCDate(), 10 * 60)).toISOString();
    const g = services();
    const r = await m.onRequestPost({ request: req({ ...base, slot }), env: ENV }, g);
    assert.equal(r.status, 200);
    const sent = g.calls.filter((c) => c.url === 'https://api.resend.com/emails');
    assert.equal(sent.length, 5, 'three to the client, the invite and the reminder an hour before to Roei');
    const owner = sent.filter((c) => c.body.to[0] === 'roeir@ar-fo.co.il');
    assert(owner.length === 2 && owner.every((c) => c.body.html.includes('כסף פנוי להשקעה')));
    const sheets = posted.find((p) => p.url.includes('script.google.com'));
    assert(sheets && new URLSearchParams(sheets.body).get('מקור') === 'אתר עסקי, דף הבית – שיחה נקבעה');
  } finally { globalThis.fetch = realFetch; }
});

test('the site questionnaire (/check) books into the same calendar: its answers replayed, ref=check, the analysis to Roei only', async () => {
  const m = await load();
  m._resetMemory();
  m._resetFeed && m._resetFeed();
  const realFetch = globalThis.fetch;
  const posted = [];
  globalThis.fetch = async (url, init) => { posted.push({ url: String(url), body: init && init.body }); return new Response('{}'); };
  try {
    const now = Date.parse('2026-12-01T06:00:00Z');
    const answers = [
      { q: 'need_site', o: 'invest' }, { q: 's_amount', o: '300to600' }, { q: 'a_horizon', o: 'y5plus' },
      { q: 'a_priority', o: 'grow' }, { q: 'a_where', o: 'checking' }, { q: 'a_when', o: 'asap' },
    ];
    const base = { form: 'check', slot: '2026-12-03T08:00:00.000Z', sessionId: 'fabc12345', answers, contact: { name: 'דנה כהן', phone: '050-5555555', email: 'dana@example.com' }, note: '', consent: true, marketing: false, ref: 'partner01', utm_source: 'home_hero' };
    const b = m.buildBooking(base, now);
    assert.equal(b.form, 'check');
    assert.deepEqual(b.source, { ref: 'check', utm_source: 'home_hero' }, 'the source is always the questionnaire, with the link it came from');
    assert.equal(b.answers.length, 6, 'every question asked, in order');
    assert(b.answers.some((x) => x.a === '300,000–600,000 ₪'));
    assert(b.summary.includes('דירוג'), 'the internal analysis goes to Roei');
    assert.equal(m.buildBooking({ ...base, answers: answers.slice(0, 3) }, now).error, 'answers', 'only a finished questionnaire books');
    assert.equal(m.buildBooking({ ...base, answers: [...answers.slice(0, 5), { q: 'a_when', o: 'bogus' }] }, now).error, 'answers');
    assert.equal(m.buildBooking({ ...base, sessionId: 'x' }, now).error, 'answers');
    const mails = m.clientMails(b, now);
    assert(mails.every((x) => x.html.includes('אליך') && !/אליכם|שלכם|לכם|צריכים|רוצים/.test(x.html) && !x.html.includes('דירוג') && !x.html.includes('המצפן')), 'personal wording, no analysis to the client');
    const lead = m.buildMail(b, m.hebrewWhen(b.start));
    assert(lead.html.includes('/check') && lead.html.includes('ref=check') && lead.html.includes('ניתוח פנימי') && lead.html.includes('מה הסכום הפנוי') === false && lead.html.includes('סכום פנוי'));
    const inv = m.invite(b, 'meet@romanoinvest.co.il', 'roeir@ar-fo.co.il');
    assert(inv.includes('שאלון') && !inv.includes('מצפן'));

    const sun = nextSunday10();
    const slot = new Date(m.israelTime(sun.getUTCFullYear(), sun.getUTCMonth() + 1, sun.getUTCDate(), 10 * 60)).toISOString();
    const g = services();
    const r = await m.onRequestPost({ request: req({ ...base, slot }), env: ENV }, g);
    assert.equal(r.status, 200);
    const sent = g.calls.filter((c) => c.url === 'https://api.resend.com/emails');
    const owner = sent.filter((c) => c.body.to[0] === 'roeir@ar-fo.co.il');
    assert(owner.length === 2 && owner.every((c) => c.body.html.includes('300,000–600,000') && c.body.html.includes('ניתוח פנימי')));
    const sheets = posted.find((p) => p.url.includes('script.google.com'));
    assert(sheets && new URLSearchParams(sheets.body).get('מקור') === 'שאלון האתר /check – שיחה נקבעה');
  } finally { globalThis.fetch = realFetch; }
});

test('"no time fits" on all four pages: a request without a slot, Roei gets everything they answered and a clear line to call back', async () => {
  const m = await load();
  m._resetMemory();
  const realFetch = globalThis.fetch;
  const posted = [];
  globalThis.fetch = async (url, init) => { posted.push({ url: String(url), body: init && init.body }); return new Response('{}'); };
  try {
    const contact = { name: 'דנה כהן', phone: '050-6666666', email: '' };
    const home = { form: 'home', request: true, callback: 'evening', contact, answers: { need: 'pension', focus: 'fees', status: 'self', when: 'now' }, note: 'רק בימי שישי', consent: true };
    const b = m.buildBooking(home);
    assert.equal(b.request, true);
    assert.equal(b.start, null, 'no slot is needed');
    assert.equal(b.callback, 'בערב (אחרי 18:00)');
    assert.equal(m.buildBooking({ ...home, callback: 'bogus' }).error, 'callback');
    assert.equal(m.buildBooking({ ...home, consent: false }).error, 'consent');
    assert.equal(m.buildBooking({ ...home, contact: { ...contact, phone: '12' } }).error, 'contact');
    const mail = m.buildRequestMail(b);
    assert(mail.subject.includes('לחזור לתיאום') && mail.subject.includes('דנה כהן'));
    assert(mail.html.includes('הלקוח לא הצליח למצוא ביומן שלך מועד שמתאים לו. צריך לחזור אליו לתיאום שיחה אישי.'));
    assert(mail.html.includes('דמי ניהול ותשואות') && mail.html.includes('בערב') && mail.html.includes('רק בימי שישי') && mail.html.includes('ref=home'));
    // /meet speaks of a woman; the compass sends its summary
    const meet = m.buildBooking({ request: true, callback: 'morning', contact, answers: { need: 'cash', work: 'self' }, consent: true, ref: 'partner01' });
    assert(m.buildRequestMail(meet).html.includes('הלקוחה לא הצליחה למצוא'), 'feminine on /meet, no quiet box needed');
    // under 100,000 free on /meet: no booking, only details, and the e-mail says so
    const low = { contact: { ...contact, email: 'dana@example.com' }, answers: { need: 'cash', free: 'u100' }, note: 'לחסוך לדירה', consent: true, quiet: true, ref: 'partner01' };
    assert.equal(m.buildBooking({ ...low, slot: '2026-12-03T08:00:00.000Z' }, Date.parse('2026-12-01T08:00:00Z')).error, 'answers');
    const ok = m.buildBooking({ ...low, answers: { need: 'cash', free: 's2' }, slot: '2026-12-03T08:00:00.000Z' }, Date.parse('2026-12-01T08:00:00Z'));
    assert(!ok.error && ok.answers.some((x) => x.a === '100–300 אלף'));
    const small = m.buildBooking({ ...low, request: true, callback: 'any' });
    assert(!small.error);
    assert(m.REQUEST_LINE(small).includes('היומן לא הוצג לה') && m.requestSource(small).includes('פחות מ-100 אלף'));
    const lowMail = JSON.stringify(m.buildRequestMail(small));
    assert(lowMail.includes('השאירה פרטים') && lowMail.includes('לחסוך לדירה') && lowMail.includes('partner01'));
    assert(!lowMail.includes('לא נמצא מועד') && !lowMail.includes('מתי נוח שתחזור'));
    const compass = m.buildBooking({ form: 'compass', request: true, callback: 'any', contact, goals: ['פנסיה'], summary: 'סיכום המצפן לבדיקה', sessionId: 'abc', consent: true });
    assert(m.buildRequestMail(compass).html.includes('סיכום המצפן לבדיקה'));

    const g = services();
    const mailed = [];
    const env = { MAILER: { async fetch(url, init) { mailed.push(JSON.parse(init.body)); return new Response('{}'); } } };
    const r = await m.onRequestPost({ request: req(home), env }, g);
    assert.equal(r.status, 200, 'works without the calendar settings');
    assert.equal((await r.json()).requested, true);
    assert(mailed.length === 1 && mailed[0].text.includes('לחזור אליו לתיאום'), 'the lead e-mail goes out');
    const sheets = posted.find((p) => p.url.includes('script.google.com'));
    const row = new URLSearchParams(sheets.body);
    assert.equal(row.get('מקור'), 'אתר עסקי, דף הבית – לא מצא שעה ביומן, לחזור לתיאום');
    assert(row.get('מועד שיחה').includes('בערב'));
    assert(!g.calls.some((c) => c.url.endsWith('.ics')), 'the calendar is not touched');
    assert(!row.has('הערות נוספות') && !row.has('סכום פנוי להשקעה'), 'only /meet fills the two extra columns');
    // /meet: the free sum and the source reach columns the sheet keeps; the pilot tab looks for ref=partner01
    posted.length = 0;
    const lowReq = { request: true, callback: 'any', contact: { ...contact, phone: '050-7777777' }, answers: { need: 'cash', free: 'u100' }, consent: true, ref: 'partner01' };
    assert.equal((await m.onRequestPost({ request: req(lowReq), env }, g)).status, 200);
    const lowRow = new URLSearchParams(posted.find((p) => p.url.includes('script.google.com')).body);
    assert.equal(lowRow.get('סכום פנוי להשקעה'), 'פחות מ-100 אלף');
    assert.equal(lowRow.get('הערות נוספות'), 'השאירה פרטים, לא נקבעה שיחה | ref=partner01');
    posted.length = 0;
    const later = { ...lowReq, callback: 'morning', contact: { ...contact, phone: '050-8888888' }, answers: { need: 'insure', free: 's3' }, ref: undefined };
    assert.equal((await m.onRequestPost({ request: req(later), env }, g)).status, 200);
    const laterRow = new URLSearchParams(posted.find((p) => p.url.includes('script.google.com')).body);
    assert(laterRow.get('מטרה').includes('ביטוחים: כפל, כיסוי ועלויות'), 'the insurance answer reaches the sheet');
    assert(laterRow.get('הערות נוספות').startsWith('שיחה: לתאם אישית') && laterRow.get('הערות נוספות').endsWith('| ישיר'));
    const again = await m.onRequestPost({ request: req(home), env }, g);
    assert.equal((await again.json()).duplicate, true, 'a double click sends once');
  } finally { globalThis.fetch = realFetch; }
});

test('the client moves or cancels through the personal link: the slot frees, the reminders are cancelled, Outlook updates', async () => {
  const m = await load();
  m._resetMemory(); m._resetFeed();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}');
  try {
    const sun = nextSunday10();
    const at = (hh, plusDays = 0) => new Date(m.israelTime(sun.getUTCFullYear(), sun.getUTCMonth() + 1, sun.getUTCDate() + plusDays, hh * 60)).toISOString();
    const slot = at(10);
    const body = { form: 'home', slot, contact: { name: 'דנה כהן', phone: '050-8888888', email: 'dana@example.com' }, answers: { need: 'cash', amount: '300to600' }, consent: true };
    const g = services();
    let n = 0;
    const ids = async (url, init) => { const r = await g(url, init); return String(url) === 'https://api.resend.com/emails' ? new Response(JSON.stringify({ id: 'm' + (++n) })) : r; };
    ids.calls = g.calls;
    let r = await m.onRequestPost({ request: req(body), env: ENV }, ids);
    assert.equal(r.status, 200);
    const confirm = g.calls.find((c) => c.body && c.body.to && c.body.to[0] === 'dana@example.com' && !c.body.scheduled_at);
    const link = confirm.body.html.match(/href="(https:\/\/romanoinvest\.co\.il\/booking\?t=([A-Za-z0-9_-]+))&amp;do=move"/);
    assert(link, 'the confirmation carries the personal link to move');
    assert(confirm.body.html.includes('do=cancel') && confirm.body.html.includes('לבטל את השיחה'));
    const reminders = g.calls.filter((c) => c.body && c.body.scheduled_at);
    assert(reminders.every((c) => c.body.to[0] === 'roeir@ar-fo.co.il' || c.body.html.includes('/booking?t=')), 'the reminders carry it too');
    const token = link[2];

    // what the page sees
    r = await m.onRequestGet({ request: new Request('https://romanoinvest.co.il/api/booking?t=' + token), env: ENV }, services());
    let info = await r.json();
    assert(info.ok && info.start === slot && info.form === 'home' && info.plural && info.first === 'דנה' && info.open && !info.phone && !info.email);
    r = await m.onRequestGet({ request: new Request('https://romanoinvest.co.il/api/booking?t=AAAAAAAAAAAAAAAAAAAAAAAA'), env: ENV }, services());
    assert.equal(r.status, 404);

    // move to 11:00 the next day
    const next = at(11, 1);
    const mv = services();
    r = await m.onRequestPost({ request: req({ manage: token, action: 'move', slot: next }), env: ENV }, mv);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).start, next);
    const cancelled = mv.calls.filter((c) => /\/emails\/m\d+\/cancel$/.test(c.url)).map((c) => c.url.match(/m\d+/)[0]);
    assert.equal(cancelled.length, 3, 'the two client reminders and Roei\'s reminder of the old time are cancelled');
    const sent = mv.calls.filter((c) => c.url === 'https://api.resend.com/emails');
    const newConfirm = sent.find((c) => c.body.to[0] === 'dana@example.com' && !c.body.scheduled_at);
    assert(newConfirm.body.subject.includes('הוזזה') && newConfirm.body.html.includes('המועד הקודם בוטל'));
    const inv = sent.find((c) => c.body.to[0] === 'roeir@ar-fo.co.il' && c.body.attachments);
    const invIcs = Buffer.from(inv.body.attachments[0].content, 'base64').toString('utf8').replace(/\r\n /g, '');
    assert(invIcs.includes('METHOD:REQUEST') && invIcs.includes('SEQUENCE:1') && invIcs.includes('UID:meet-' + Date.parse(slot)), 'the same event, a higher sequence');
    assert(inv.body.subject.startsWith('הוזזה') && inv.body.html.includes('המועד הקודם'));
    assert(new Set(sent.map((c) => c.headers['Idempotency-Key'])).size === sent.length && !sent.some((c) => g.calls.some((o) => o.headers['Idempotency-Key'] === c.headers['Idempotency-Key'])), 'new idempotency keys');
    r = await m.onRequestGet({ env: ENV }, services());
    const open = (await r.json()).slots;
    assert(open.includes(slot) && !open.includes(next), 'the old time is free again, the new one taken');

    // a taken or a bad slot
    r = await m.onRequestPost({ request: req({ manage: token, action: 'move', slot: next }), env: ENV }, services());
    assert.equal((await r.json()).error, 'slot', 'the same time');
    m._resetFeed();
    r = await m.onRequestPost({ request: req({ manage: token, action: 'move', slot: at(12, 1) }), env: ENV }, services([[at(12, 1), at(13, 1)]]));
    assert.equal((await r.json()).error, 'taken');
    m._resetFeed();

    // cancel
    const cx = services();
    r = await m.onRequestPost({ request: req({ manage: token, action: 'cancel' }), env: ENV }, cx);
    assert.equal((await r.json()).status, 'cancelled');
    assert.equal(cx.calls.filter((c) => c.url.endsWith('/cancel')).length, 3, 'the reminders of the new time are cancelled');
    const toRoei = cx.calls.find((c) => c.body && c.body.to && c.body.to[0] === 'roeir@ar-fo.co.il');
    const cancelIcs = Buffer.from(toRoei.body.attachments[0].content, 'base64').toString('utf8').replace(/\r\n /g, '');
    assert(cancelIcs.includes('METHOD:CANCEL') && cancelIcs.includes('STATUS:CANCELLED') && cancelIcs.includes('SEQUENCE:2') && cancelIcs.includes('UID:meet-' + Date.parse(slot)));
    assert(toRoei.body.subject.startsWith('בוטלה'));
    const toClient = cx.calls.find((c) => c.body && c.body.to && c.body.to[0] === 'dana@example.com');
    assert(toClient.body.subject.includes('בוטלה') && toClient.body.html.includes('https://romanoinvest.co.il/#contact') && toClient.body.attachments[0].content_type.includes('method=CANCEL'));
    r = await m.onRequestGet({ env: ENV }, services());
    assert((await r.json()).slots.includes(next), 'the slot is free again');
    r = await m.onRequestGet({ request: new Request('https://romanoinvest.co.il/api/booking?t=' + token), env: ENV }, services());
    info = await r.json();
    assert(info.status === 'cancelled' && !info.open);
    r = await m.onRequestPost({ request: req({ manage: token, action: 'cancel' }), env: ENV }, services());
    assert.equal((await r.json()).error, 'cancelled', 'once');
    // the same phone may book again
    r = await m.onRequestPost({ request: req({ ...body, slot: at(15) }), env: ENV }, services());
    const again = await r.json();
    assert(again.ok && !again.duplicate);
    // another site may not use a link
    r = await m.onRequestPost({ request: req({ manage: token, action: 'cancel' }, 'https://evil.example'), env: ENV }, services());
    assert.equal(r.status, 403);
  } finally { globalThis.fetch = realFetch; }
});

test('/meet: the links and the cancellation speak to a woman and send her back to her page', async () => {
  const m = await load();
  const now = Date.parse('2026-12-01T06:00:00Z');
  const b = { start: '2026-12-03T08:00:00.000Z', token: 'abcdefghijklmnopqrstuvwx', source: { ref: 'partner01' }, contact: { name: 'דנה כהן', phone: '050-1234567', email: 'd@e.co' }, answers: [] };
  const mails = m.clientMails(b, now);
  assert(mails[0].html.includes('צריכה להזיז או לבטל?') && mails.every((x) => x.html.includes('booking?t=abcdefghijklmnopqrstuvwx')));
  const c = m.clientCancelMail(b);
  assert(c.html.includes('רוצה לקבוע') && c.html.includes('https://romanoinvest.co.il/meet?ref=partner01'));
  assert(!m.clientMails({ ...b, token: undefined }, now)[0].html.includes('booking?t='), 'a call booked before the links keeps the old line');
});
