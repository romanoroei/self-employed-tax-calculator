// Cloudflare Pages Function: the free times and the booking of a 30-minute phone call on /meet.
// Roei's Outlook calendar (Microsoft 365) is the source of truth, reached through Microsoft Graph with an app
// registered in the Arbitrage tenant (client credentials; secrets of the Pages project, see README "Booking"):
// - GET  /api/booking  -> the open slots: working hours (HOURS below) minus everything Outlook shows as not free,
//   at most a minute old;
// - POST /api/booking  -> checks the request (origin, JSON, size, hidden bot field, rate, the fields against fixed
//   lists), checks the slot again in Outlook, creates the event in Roei's calendar, and sends from Roei's mailbox:
//   the confirmation now (with an .ics file), the "quiet half hour" reminder the evening before, and a short
//   reminder two hours before (both scheduled in Exchange with a deferred send time). Roei also gets the same
//   designed lead e-mail as the other forms (shared/lead-mail.mjs) plus a row to Sheets.
// Without the secrets GET answers 503 {reason:"off"} and the page offers WhatsApp and the phone instead.
// Nothing personal is logged or kept here; KV holds hashes for the rate and duplicate checks only.

import { renderLead, deliver } from '../../shared/lead-mail.mjs';
import { checkFields } from './contact.js';

const SHEETS = 'https://script.google.com/macros/s/AKfycbwt-mMdDo6fA___Mh57M8085t2bFPiiVpoKhq3j22hNyhqUybEKMp2t9X5RFm6PwlXa3g/exec';
const ORIGINS = ['https://romanoinvest.co.il', 'https://www.romanoinvest.co.il'];
const MAX_BODY = 8192;
const RATE_MAX = 4;
const HOUR = 3600;

// the qualifying questions: the page sends a key, the e-mail shows the Hebrew
export const QUESTIONS = {
  need: {
    q: 'מה הכי חשוב לבדוק',
    a: {
      cash: 'כסף שיושב בעו"ש ובפיקדונות',
      pension: 'פנסיה, דמי ניהול וכיסויים',
      study: 'קרן השתלמות והטבות מס',
      change: 'לפני שינוי: עבודה, עצמאות, חופשת לידה',
      all: 'תמונה מלאה של הכול',
    },
  },
  work: {
    q: 'מצב תעסוקתי',
    a: { employee: 'שכירה', self: 'עצמאית', both: 'שכירה וגם עצמאית', break: 'לא עובדת כרגע' },
  },
  when: {
    q: 'מתי רוצה לטפל',
    a: { now: 'בחודש הקרוב', soon: 'בשלושת החודשים הקרובים', look: 'בודקת כיוון' },
  },
  sum: {
    q: 'סדר גודל החסכונות',
    a: { s1: 'עד 100 אלף', s2: '100–300 אלף', s3: '300 אלף – מיליון', s4: 'מעל מיליון', s0: 'מעדיפה לא לציין' },
  },
};

const memory = new Map();
export function _resetMemory() { memory.clear(); }

const json = (status, body, extra) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(extra || {}) } });
const line = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

async function sha(s) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

function store(env) {
  const kv = env.LEADS;
  return {
    async get(key) {
      if (kv) { try { return await kv.get(key); } catch (e) { return null; } }
      const hit = memory.get(key);
      return hit && hit.until > Date.now() ? hit.value : null;
    },
    async put(key, value, ttl) {
      if (kv) { try { await kv.put(key, value, { expirationTtl: Math.max(60, ttl) }); } catch (e) { /* the checks are best effort */ } return; }
      memory.set(key, { value, until: Date.now() + ttl * 1000 });
    },
  };
}

// a slot as the page sends it: an ISO time on a round half hour, in the coming weeks
export function cleanSlot(v, now = Date.now()) {
  const s = line(v, 40);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::00(?:\.000)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)) return null;
  const t = Date.parse(s);
  if (!Number.isFinite(t) || t % (30 * 60000) !== 0 || t < now || t > now + 45 * 86400000) return null;
  return new Date(t).toISOString();
}

export function buildBooking(body, now = Date.now()) {
  const check = checkFields(body.contact);
  const errors = check.ok ? [] : Object.keys(check.errors);
  if (!check.clean.email) errors.push('email'); // the confirmation and the reminders go by e-mail
  if (errors.length) return { error: 'contact', fields: [...new Set(errors)] };
  if (body.consent !== true) return { error: 'consent' };
  if (body.quiet !== true) return { error: 'quiet' };
  const start = cleanSlot(body.slot, now);
  if (!start) return { error: 'slot' };
  const answers = [];
  const given = body.answers && typeof body.answers === 'object' ? body.answers : {};
  for (const [key, def] of Object.entries(QUESTIONS)) {
    const v = line(given[key], 20);
    if (Object.hasOwn(def.a, v)) answers.push({ key, value: v, q: def.q, a: def.a[v] });
  }
  if (!answers.some((x) => x.key === 'need')) return { error: 'answers' };
  const note = line(body.note, 400);
  const source = {};
  for (const k of ['ref', 'utm_source', 'utm_medium', 'utm_campaign']) {
    const v = line(body[k], 60).replace(/[^A-Za-z0-9_.\-]/g, '');
    if (v) source[k] = v;
  }
  return { start, contact: check.clean, answers, note, source };
}

export function buildMail(b, when) {
  const rows = [{ q: 'השיחה', a: when + ' · שיחת טלפון של 30 דקות' }];
  for (const x of b.answers) rows.push({ q: x.q, a: x.a });
  if (b.note) rows.push({ q: 'מה כדאי לדעת לפני השיחה', a: b.note });
  const src = Object.entries(b.source).map(([k, v]) => `${k}=${v}`).join(' · ');
  rows.push({ q: 'מקור הגעה', a: src || 'ישיר' });
  rows.push({ q: 'התחייבה לחצי שעה שקטה', a: 'כן' });
  return renderLead({
    subject: `שיחה נקבעה ביומן – ${b.contact.name}`,
    kicker: 'שיחה שנקבעה מדף הקהילה (/meet)',
    name: b.contact.name, phone: b.contact.phone, email: b.contact.email,
    sections: [{ title: 'פרטי השיחה', rows }],
  });
}

export function hebrewWhen(iso) {
  const d = new Date(iso);
  const f = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  return f.format(d);
}

async function sendSheets(env, b, when) {
  try {
    const body = new URLSearchParams();
    body.set('שם מלא', b.contact.name);
    body.set('טלפון', b.contact.phone);
    body.set('אימייל', b.contact.email);
    body.set('מקור', 'דף הקהילה /meet – שיחה נקבעה');
    body.set('מטרה', b.answers.map((x) => x.a).join(', '));
    body.set('מועד שיחה', when);
    body.set('מקור הגעה', Object.entries(b.source).map(([k, v]) => `${k}=${v}`).join(' '));
    await fetch(env.MEET_SHEETS_URL || SHEETS, { method: 'POST', body, signal: AbortSignal.timeout(8000) });
  } catch (e) { console.error('booking: sheets unreachable'); }
}

// ---------------------------------------------------------------- hours and slots (Israel time)
export const HOURS = {
  days: [0, 1, 2, 3, 4],        // Sunday to Thursday
  from: 9 * 60, to: 18 * 60,    // first call at 9:00, the last one ends at 18:00
  slot: 30,                     // minutes per call
  gap: 15,                      // free minutes kept before and after anything already in the calendar
  noticeHours: 3,               // the earliest slot is at least this far from now
  horizonDays: 14,              // how far ahead slots are offered
};
const TZ = 'Asia/Jerusalem';

function zoneParts(t) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t))) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}
// a wall-clock time in Israel -> the moment (ms), daylight saving included
export function israelTime(y, m, d, minutes) {
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const p = zoneParts(t);
    t += guess - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  }
  return t;
}

// busy: [{start, end}] in ms. Returns ISO starts of the slots that are open.
export function openSlots(busy, now = Date.now(), H = HOURS) {
  const out = [];
  const step = H.slot * 60000;
  const gap = H.gap * 60000;
  const earliest = now + H.noticeHours * 3600000;
  const today = zoneParts(now);
  for (let i = 0; i <= H.horizonDays; i++) {
    const noon = Date.UTC(today.y, today.m - 1, today.d + i, 12);
    const day = new Date(noon);
    if (!H.days.includes(day.getUTCDay())) continue;
    const [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
    for (let min = H.from; min + H.slot <= H.to; min += H.slot) {
      const s = israelTime(y, m, d, min);
      const e = s + step;
      if (s < earliest) continue;
      if (busy.some((b) => s < b.end + gap && e > b.start - gap)) continue;
      out.push(new Date(s).toISOString());
    }
  }
  return out;
}

// ---------------------------------------------------------------- Microsoft Graph
let token = null;
async function graphToken(env, fetcher) {
  if (token && token.until > Date.now() + 60000) return token.value;
  const body = new URLSearchParams({ client_id: env.MS_CLIENT_ID, client_secret: env.MS_CLIENT_SECRET, grant_type: 'client_credentials', scope: 'https://graph.microsoft.com/.default' });
  const r = await fetcher(`https://login.microsoftonline.com/${encodeURIComponent(env.MS_TENANT_ID)}/oauth2/v2.0/token`, { method: 'POST', body, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('token ' + r.status);
  const j = await r.json();
  token = { value: j.access_token, until: Date.now() + (j.expires_in || 3000) * 1000 };
  return token.value;
}
async function graph(env, path, body, fetcher = fetch) {
  const r = await fetcher('https://graph.microsoft.com/v1.0/users/' + encodeURIComponent(env.MS_MAILBOX) + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + await graphToken(env, fetcher), 'Content-Type': 'application/json', Prefer: 'outlook.timezone="UTC"' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error('graph ' + path + ' ' + r.status);
  return r.status === 202 || r.status === 204 ? null : r.json();
}
const utc = (t) => ({ dateTime: new Date(t).toISOString().slice(0, 19), timeZone: 'UTC' });
const fromUtc = (x) => Date.parse(x.dateTime.slice(0, 19) + 'Z');

export async function busyTimes(env, from, to, fetcher = fetch) {
  const j = await graph(env, '/calendar/getSchedule', { schedules: [env.MS_MAILBOX], startTime: utc(from), endTime: utc(to), availabilityViewInterval: 30 }, fetcher);
  const items = (j && j.value && j.value[0] && j.value[0].scheduleItems) || [];
  return items.filter((x) => x.status !== 'free').map((x) => ({ start: fromUtc(x.start), end: fromUtc(x.end) }));
}

export const configured = (env) => !!(env.MS_TENANT_ID && env.MS_CLIENT_ID && env.MS_CLIENT_SECRET && env.MS_MAILBOX);

// ---------------------------------------------------------------- the client's e-mails
const PHONE = '052-8089808';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function whenParts(iso) {
  const d = new Date(iso);
  const f = (o) => new Intl.DateTimeFormat('he-IL', { timeZone: TZ, ...o }).format(d);
  return { weekday: f({ weekday: 'long' }), date: f({ day: 'numeric', month: 'numeric' }), time: f({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) };
}
function mailHtml(title, paras) {
  const p = (t) => `<p dir="rtl" style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#0C2134;">${t}</p>`;
  return `<!doctype html><html lang="he" dir="rtl"><body style="margin:0;padding:0;background:#F1F1EE;">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F1F1EE;"><tr><td align="center" style="padding:24px 12px;">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;" dir="rtl">`
    + `<tr><td dir="rtl" align="right" style="background:#0C2134;padding:22px 26px;font-family:Arial,Helvetica,sans-serif;"><div style="font-size:13px;font-weight:bold;color:#C9B772;">רועי רומנו · מתכנן פיננסי</div><div style="font-size:22px;font-weight:bold;color:#F1F1EE;margin-top:6px;">${esc(title)}</div></td></tr>`
    + `<tr><td dir="rtl" align="right" style="padding:24px 26px 10px;font-family:Arial,Helvetica,sans-serif;">${paras.map(p).join('')}</td></tr>`
    + `<tr><td dir="rtl" align="right" style="padding:14px 26px 22px;border-top:2px solid #C9B772;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:#2B3947;">רועי רומנו, מתכנן פיננסי · ${PHONE}<br>שותף בארביטראז' · רישיון סוכן פנסיוני 00117164</td></tr>`
    + `</table></td></tr></table></body></html>`;
}
const box = (w) => `<span style="display:block;padding:14px 16px;background:#F1F1EE;border-right:4px solid #C9B772;font-size:18px;font-weight:bold;">${esc(w.weekday)} ${esc(w.date)} · ${esc(w.time)}<br><span style="font-size:14px;font-weight:normal;">שיחת טלפון, 30 דקות</span></span>`;

export function clientMails(b, now = Date.now()) {
  const w = whenParts(b.start);
  const first = esc(b.contact.name.split(' ')[0]);
  const phone = esc(b.contact.phone);
  const start = Date.parse(b.start);
  const mails = [{
    subject: `השיחה עם רועי רומנו נקבעה: ${w.weekday} ${w.date} ב-${w.time}`,
    html: mailHtml('השיחה שלנו נקבעה', [
      `היי ${first},`,
      box(w),
      `אני מתקשר אלייך למספר <b dir="ltr">${phone}</b>, מהמספר <b dir="ltr">${PHONE}</b>.`,
      `<b>חצי שעה שקטה.</b> השיחה הזו שווה הרבה יותר כשאת לא נוהגת ולא באמצע סידורים. שרייני לעצמך את חצי השעה, במקום שקט, עם דף ועט.`,
      `מה כדאי להכין: הדוח השנתי האחרון מהפנסיה ומקרן ההשתלמות, אם הוא זמין. אם לא, מספיק לדעת איפה יש לך חסכונות.`,
      `צריכה להזיז? השיבי למייל הזה או כתבי לי בוואטסאפ, ונקבע מועד אחר.`,
    ]),
    ics: true,
  }];
  // the evening before at 18:00 Israel time: the "quiet half hour" message
  const p = zoneParts(start);
  const eve = israelTime(p.y, p.m, p.d - 1, 18 * 60);
  if (eve > now + 3600000) {
    mails.push({
      at: eve,
      subject: `מחר ב-${w.time}: חצי שעה שקטה בשבילך`,
      html: mailHtml('מחר מדברים', [
        `היי ${first},`,
        `מחר, ${esc(w.weekday)} ${esc(w.date)}, ב-${esc(w.time)} אני מתקשר אלייך.`,
        `בקשה אחת: פני לעצמך את חצי השעה הזו. לא מהאוטו, לא בין סידורים ולא תוך כדי משהו אחר. שיחה ממוקדת של חצי שעה עושה יותר מכל שיחה חטופה.`,
        `אם משהו השתנה, השיבי למייל הזה ונקבע מועד אחר.`,
      ]),
    });
  }
  const soon = start - 2 * 3600000;
  if (soon > now + 1800000) {
    mails.push({
      at: soon,
      subject: `היום ב-${w.time}: השיחה עם רועי`,
      html: mailHtml('בעוד שעתיים מדברים', [
        `היי ${first},`,
        `היום ב-${esc(w.time)} אני מתקשר אלייך מהמספר <b dir="ltr">${PHONE}</b>.`,
        `חצי שעה שקטה, ואפשר להתחיל.`,
      ]),
    });
  }
  return mails;
}

export function ics(b, now = Date.now()) {
  const f = (t) => new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const s = Date.parse(b.start);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//meet//HE', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:meet-${s}-${b.contact.phone.replace(/\D/g, '')}@romanoinvest.co.il`, `DTSTAMP:${f(now)}`, `DTSTART:${f(s)}`, `DTEND:${f(s + 30 * 60000)}`,
    'SUMMARY:שיחה עם רועי רומנו, מתכנן פיננסי', `DESCRIPTION:רועי מתקשר אלייך מהמספר ${PHONE}. חצי שעה שקטה.`,
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:שיחה עם רועי', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
const b64 = (s) => { let bin = ''; for (const x of new TextEncoder().encode(s)) bin += String.fromCharCode(x); return btoa(bin); };

function eventBody(b) {
  const rows = b.answers.map((x) => `<p><b>${esc(x.q)}:</b> ${esc(x.a)}</p>`).join('');
  const src = Object.entries(b.source).map(([k, v]) => `${k}=${v}`).join(' · ') || 'ישיר';
  return `<div dir="rtl"><p><b>טלפון:</b> ${esc(b.contact.phone)}<br><b>אימייל:</b> ${esc(b.contact.email)}</p>${rows}${b.note ? `<p><b>מה כדאי לדעת:</b> ${esc(b.note)}</p>` : ''}<p><b>מקור:</b> ${esc(src)}</p><p>נקבע מדף הקהילה romanoinvest.co.il/meet</p></div>`;
}

async function sendClient(env, b, m, fetcher) {
  const message = { subject: m.subject, body: { contentType: 'HTML', content: m.html }, toRecipients: [{ emailAddress: { address: b.contact.email, name: b.contact.name } }] };
  if (m.ics) message.attachments = [{ '@odata.type': '#microsoft.graph.fileAttachment', name: 'שיחה-עם-רועי.ics', contentType: 'text/calendar', contentBytes: b64(ics(b)) }];
  // Exchange holds the message until this time (PidTagDeferredSendTime)
  if (m.at) message.singleValueExtendedProperties = [{ id: 'SystemTime 0x3FEF', value: new Date(m.at).toISOString() }];
  await graph(env, '/sendMail', { message, saveToSentItems: true }, fetcher);
}

// ---------------------------------------------------------------- handlers
export async function onRequestGet({ env }, fetcher = fetch) {
  if (!configured(env)) return json(503, { ok: false, reason: 'off' });
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request('https://booking.cache/slots');
  if (cache) { const hit = await cache.match(cacheKey); if (hit) return hit; }
  try {
    const now = Date.now();
    const busy = await busyTimes(env, now, now + (HOURS.horizonDays + 1) * 86400000, fetcher);
    const slots = openSlots(busy, now);
    const res = json(200, { ok: true, slots }, { 'Cache-Control': 'public, max-age=60' });
    if (cache) await cache.put(cacheKey, res.clone());
    return res;
  } catch (e) {
    console.error('booking: calendar unavailable');
    return json(502, { ok: false, reason: 'calendar' });
  }
}

export async function onRequestPost({ request, env }, fetcher = fetch) {
  const allowed = env.MEET_ALLOWED_ORIGINS ? env.MEET_ALLOWED_ORIGINS.split(',').map((s) => s.trim()) : ORIGINS;
  if (!allowed.includes(request.headers.get('Origin') || '')) return json(403, { ok: false, error: 'origin' });
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) return json(415, { ok: false, error: 'type' });
  if (!configured(env)) return json(503, { ok: false, error: 'off' });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { ok: false, error: 'size' });
  let body;
  try { body = JSON.parse(raw); } catch (e) { return json(400, { ok: false, error: 'json' }); }
  if (!body || typeof body !== 'object') return json(400, { ok: false, error: 'json' });
  if (body.website) return json(200, { ok: true });

  const db = store(env);
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rateKey = 'mt:rl:' + await sha(ip + '|' + new Date().toISOString().slice(0, 13));
  const tries = parseInt((await db.get(rateKey)) || '0', 10);
  if (tries >= RATE_MAX) return json(429, { ok: false, error: 'rate' });
  await db.put(rateKey, String(tries + 1), HOUR);

  const b = buildBooking(body);
  if (b.error) return json(400, { ok: false, error: b.error, ...(b.fields ? { fields: b.fields } : {}) });
  // one booking per phone a day: a double click or a second tab does not book twice
  const dupKey = 'mt:dd:' + await sha(b.contact.phone.replace(/\D/g, ''));
  const prev = await db.get(dupKey);
  if (prev) return json(200, { ok: true, duplicate: true, start: prev });

  const s = Date.parse(b.start);
  try {
    // the slot must still be open: working hours, notice, and nothing in Outlook around it
    const busy = await busyTimes(env, s - 86400000, s + 86400000, fetcher);
    if (!openSlots(busy).includes(b.start)) return json(409, { ok: false, error: 'taken' });
    const name = b.contact.name;
    await graph(env, '/events', {
      subject: `שיחת היכרות (קהילה) – ${name} ${b.contact.phone}`,
      body: { contentType: 'HTML', content: eventBody(b) },
      start: utc(s), end: utc(s + HOURS.slot * 60000),
      showAs: 'busy', isReminderOn: true, reminderMinutesBeforeStart: 10,
      categories: ['שיחת קהילה'],
    }, fetcher);
    await db.put(dupKey, b.start, 86400);
  } catch (e) {
    console.error('booking: calendar error');
    return json(502, { ok: false, error: 'calendar' });
  }
  if (typeof caches !== 'undefined') { try { await caches.default.delete(new Request('https://booking.cache/slots')); } catch (e) { /* the cache expires in a minute anyway */ } }

  const when = hebrewWhen(b.start);
  const mails = clientMails(b);
  const results = await Promise.allSettled([
    ...mails.map((m) => sendClient(env, b, m, fetcher)),
    deliver(env, buildMail(b, when), '/meet'),
    sendSheets(env, b, when),
  ]);
  const confirmed = results[0].status === 'fulfilled';
  if (!confirmed) console.error('booking: confirmation not sent');
  return json(200, { ok: true, start: b.start, mailed: confirmed });
}
