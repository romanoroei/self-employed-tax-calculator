// Cloudflare Pages Function: the free times and the booking of a 30-minute phone call on /meet.
// Busy times come from Roei's Outlook calendar, published as free/busy only ("can view when I'm busy"), read as an
// .ics feed (secret CALENDAR_ICS_URL; parsing in shared/ics-busy.mjs). Nothing is written to the agency's Microsoft 365.
// - GET  /api/booking  -> the open slots: working hours (HOURS below) minus busy times in Outlook and the calls already
//   booked here, at most a minute old;
// - POST /api/booking  -> checks the request (origin, JSON, size, hidden bot field, rate, the fields against fixed
//   lists), checks the slot again, records it (KV, so it is busy at once although Outlook refreshes its feed later),
//   and sends through Resend (secret RESEND_API_KEY, domain romanoinvest.co.il): to the client the confirmation now
//   (with an .ics file), the "quiet half hour" message the evening before and a reminder two hours before (both as
//   scheduled sends); to Roei a meeting request ("Accept" puts it in Outlook). Roei also gets the same designed lead
//   e-mail as the other forms (shared/lead-mail.mjs) plus a row to Sheets.
// Without the secrets GET answers 503 {reason:"off"} and the page offers WhatsApp and the phone instead.
// The compass (/compass) books into the same calendar with form:'compass': instead of the questions below it sends
// its topics and the summary of the answers, the source is always ref=compass, and the e-mails speak to one person, in wording that fits a man and a woman.
// The home page (/) books into the same calendar with form:'home': its own three short questions (HOME_QUESTIONS), the
// source is always ref=home, the e-mails speak to one person (man or woman), and the newsletter consent of the old form is kept.
// The site questionnaire (/check) books into the same calendar with form:'check': it sends the answer ids of the
// questionnaire, which are replayed here with the questionnaire's own engine (business-site/js/fcheck/engine.mjs), so
// the e-mail, the invite and the reminder carry the questions and answers as the visitor saw them, plus the internal
// analysis (track, grade, points to clarify). The source is always ref=check, with the UTM tags of the link it came from.
// "No time fits" (Roei, 5.12, the same on all four pages): POST with request:true and no slot. The visitor leaves a name,
// a phone and when it suits them to be called back; Roei gets the designed lead e-mail with everything they already
// answered and a clear line that no time in his calendar suited them and he should call back to set one personally,
// plus a row to Sheets. Nothing is booked and the client gets no e-mail.
// The client moves or cancels on their own (Roei, 6.12, all four pages): the confirmation and the reminders carry a
// personal link, /booking?t=<random token> (business-site/booking.html). GET ?t= says what the page shows; POST
// {manage, action:'move', slot} frees the old slot, books the new one, cancels the scheduled reminders and sends them
// again for the new time, and sends Roei the updated invite (same UID, a higher SEQUENCE, so Outlook moves the event);
// {manage, action:'cancel'} frees the slot, cancels the reminders (theirs and Roei's), sends the client a cancellation
// (with a calendar CANCEL) and Roei a METHOD:CANCEL for Outlook. Both counted (booking:move-<form>, booking:cancel-<form>).
// Nothing personal is logged. KV holds the booked start times, hashes for the rate and duplicate checks, and each call
// (what the e-mails and the invite need, under the hash of its token) until two days after its time.

import { renderLead, deliver } from '../../shared/lead-mail.mjs';
import { checkFields } from './contact.js';
import { busyFromIcs } from '../../shared/ics-busy.mjs';
import { clientNet, sheetText, greetingName } from '../../shared/guard.mjs';
import { fromAnswers, result as fcResult, answersList as fcAnswers } from '../../business-site/js/fcheck/engine.mjs';

const SHEETS = 'https://script.google.com/macros/s/AKfycbwt-mMdDo6fA___Mh57M8085t2bFPiiVpoKhq3j22hNyhqUybEKMp2t9X5RFm6PwlXa3g/exec';
const ORIGINS = ['https://romanoinvest.co.il', 'https://www.romanoinvest.co.il'];
const MAX_BODY = 16384; // the compass summary is up to 6000 characters
const RATE_MAX = 4;
// the whole site together: a flood from many addresses cannot fill the calendar at once (env can change both)
const ALL_HOUR = 15;
const ALL_DAY = 30;
const HOUR = 3600;

// the qualifying questions: the page sends a key, the e-mail shows the Hebrew
export const QUESTIONS = {
  need: {
    q: 'מה הכי חשוב לבדוק',
    a: {
      cash: 'כסף שיושב בעו"ש ובפיקדונות',
      pension: 'פנסיה, קרן השתלמות, מסלולים ודמי ניהול',
      insure: 'ביטוחים: כפל, כיסוי ועלויות',
      study: 'קרן השתלמות והטבות מס', // no longer offered (25.12), kept for tabs opened before
      change: 'לפני שינוי: עבודה, עצמאות, חופשת לידה',
      all: 'תמונה מלאה של הכול',
      // the top bar button opens the calendar with no questions (Roei, 1.1.2027)
      open: 'לא נבחר נושא (קבע ישר ביומן מהכפתור העליון)',
    },
  },
  work: {
    q: 'מצב תעסוקתי',
    a: { employee: 'שכירה', self: 'עצמאית', both: 'שכירה וגם עצמאית', break: 'לא עובדת כרגע' },
  },
  when: {
    q: 'מתי רוצה לטפל',
    a: { now: 'כמה שיותר מוקדם', soon: 'בשלושת החודשים הקרובים', look: 'בודקת כיוון' },
  },
  sum: {
    q: 'סדר גודל החסכונות',
    a: { s1: 'עד 100 אלף', s2: '100–300 אלף', s3: '300 אלף – מיליון', s4: 'מעל מיליון', s0: 'מעדיפה לא לציין' },
  },
  // free money only, since 21.12 (Roei); sum stays for tabs opened before that
  free: {
    q: 'כסף פנוי להשקעה',
    a: { u100: 'פחות מ-100 אלף', s2: '100–300 אלף', s3: '300 אלף – מיליון', s4: 'מעל מיליון' },
  },
};

// the sums: the same brackets as the site questionnaire /check (Roei, 5.12: one scale across the site)
const AMOUNTS = { '50to150': '50 עד 150 אלף ₪', '150to300': '150 עד 300 אלף ₪', '300to600': '300 עד 600 אלף ₪', '600to1200': '600 אלף עד 1.2 מיליון ₪', over1200: 'מעל 1.2 מיליון ₪' };
// the home page: short questions before the calendar (Roei, 5.12): the topic, its follow-up, the status, when
export const HOME_QUESTIONS = {
  need: {
    q: 'על מה נדבר',
    a: {
      cash: 'כסף פנוי להשקעה',
      pension: 'פנסיה וביטוחים',
      study: 'קרן השתלמות והטבות מס',
      employer: 'הסדר פנסיוני לעובדים',
      retire: 'לקראת פרישה וגיל שלישי',
      all: 'תמונה מלאה של הכול',
    },
  },
  // the follow-up of each topic (Roei, 5.12: the questions follow the topic chosen)
  amount: { q: 'סכום להשקעה', a: AMOUNTS },
  focus: { q: 'בפנסיה, חשוב לבדוק', a: { fees: 'דמי ניהול ותשואות', cover: 'הכיסויים הביטוחיים', monthly: 'כמה פנסיה אקבל', unknown: 'לא בטוחים מה יש לנו' } },
  study: { q: 'קרן השתלמות', a: { check: 'יש קרן, רוצים לבדוק אותה', liquid: 'הקרן נזילה, מה עושים איתה', none: 'עצמאי/ת בלי קרן', track: 'לבחור מסלול השקעה' } },
  staff: { q: 'עובדים בעסק', a: { s1: 'עד 5', s2: '6 עד 20', s3: '21 עד 50', s4: 'מעל 50' } },
  retire: { q: 'מועד הפרישה', a: { done: 'כבר פרשתי', y1: 'בשנה הקרובה', y1to3: 'בעוד שנה עד שלוש שנים', y3plus: 'בעוד יותר משלוש שנים', unknown: 'עדיין לא החלטתי' } },
  total: { q: 'סדר גודל החסכונות', a: AMOUNTS },
  status: {
    q: 'המצב היום',
    a: { employee: 'שכיר/ה', self: 'עצמאי/ת', both: 'שכיר/ה וגם עצמאי/ת', employer: 'מעסיק/ה עובדים', retired: 'פנסיונר/ית' },
  },
  when: {
    q: 'מתי רוצים לטפל בזה',
    a: { now: 'כמה שיותר מוקדם', soon: 'בחודשים הקרובים', look: 'בודקים כיוון' },
  },
};

// the compass: its topics (the same list as the compass contact form in contact.js) and its wording
export const COMPASS_GOALS = ['פנסיה', 'ביטוחים', 'הטבות מס', 'חובת הפקדה', 'פתרון לכסף פנוי', 'תמונה מלאה של הכול'];
const KIND = {
  meet: { page: '/meet', kicker: 'שיחה שנקבעה מדף הקהילה (/meet)', sheets: 'דף הקהילה /meet – שיחה נקבעה', title: 'שיחת התאמה (קהילה)', short: 'שיחת קהילה', organizer: 'דף הקהילה', from: 'נקבע מדף הקהילה romanoinvest.co.il/meet', you: 'אלייך' },
  home: { page: '/', kicker: 'שיחה שנקבעה מדף הבית', sheets: 'אתר עסקי, דף הבית – שיחה נקבעה', title: 'שיחת התאמה (אתר)', short: 'שיחה מהאתר', organizer: 'האתר', from: 'נקבע מדף הבית romanoinvest.co.il', you: 'אליך' },
  check: { page: '/check', kicker: 'שיחה שנקבעה מהשאלון באתר (/check)', sheets: 'שאלון האתר /check – שיחה נקבעה', title: 'שיחת התאמה (שאלון)', short: 'שיחה מהשאלון', organizer: 'שאלון האתר', from: 'נקבע מהשאלון romanoinvest.co.il/check', you: 'אליך', summary: 'ניתוח פנימי (לא הוצג ללקוח)' },
  // the link Roei sends a client on WhatsApp (/book, 6.12): the home booking with ref=wa, told apart in the e-mails and Sheets
  wa: { page: '/book', kicker: 'שיחה שנקבעה מהקישור בוואטסאפ (/book)', sheets: 'קישור וואטסאפ /book – שיחה נקבעה', title: 'שיחת התאמה (וואטסאפ)', short: 'שיחה מקישור וואטסאפ', organizer: 'קישור הוואטסאפ', from: 'נקבע מהקישור romanoinvest.co.il/book', you: 'אליך' },
  // the link Roei sends an existing client (/book-a-meeting since 9.12; /book?client=1 from 6.12 still works): no questions, only the calendar and the contact details
  client: { page: '/book-a-meeting', kicker: 'שיחה שקבע לקוח קיים (קישור ללקוחות)', sheets: 'לקוח קיים, קישור /book-a-meeting – שיחה נקבעה', title: 'שיחה עם לקוח קיים', short: 'שיחה עם לקוח קיים', organizer: 'קישור ללקוחות', from: 'נקבע מהקישור ללקוחות קיימים romanoinvest.co.il/book-a-meeting', you: 'אליך' },
  compass: { page: '/compass', kicker: 'שיחה שנקבעה מהמצפן הפיננסי (/compass)', sheets: 'המצפן הפיננסי – שיחה נקבעה', title: 'שיחת התאמה (מצפן)', short: 'שיחה מהמצפן', organizer: 'המצפן הפיננסי', from: 'נקבע מהמצפן romanoinvest.co.il/compass', you: 'אליך', summary: 'סיכום המצפן (דיווח עצמי)' },
};
// when it suits the visitor to be called back, for "no time fits"
export const CALLBACK = { morning: 'בבוקר (9:00 עד 12:00)', noon: 'בצהריים (12:00 עד 15:00)', afternoon: 'אחר הצהריים (15:00 עד 18:00)', evening: 'בערב (אחרי 18:00)', any: 'לא משנה, כל שעה' };
const viaWa = (b) => b.form === 'home' && !!b.source && b.source.ref === 'wa';
const forClient = (b) => b.form === 'home' && !!b.source && b.source.ref === 'client';
const kind = (b) => KIND[forClient(b) ? 'client' : viaWa(b) ? 'wa' : ['compass', 'home', 'check'].includes(b.form) ? b.form : 'meet'];
const plural = (b) => ['compass', 'home', 'check'].includes(b.form);
const summaryTitle = (b) => kind(b).summary || 'סיכום';

const memory = new Map();
export function _resetMemory() { memory.clear(); }

const json = (status, body, extra) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(extra || {}) } });
const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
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
      if (kv) { try { await kv.put(key, value, { expirationTtl: Math.max(60, ttl) }); return true; } catch (e) { return false; } }
      memory.set(key, { value, until: Date.now() + ttl * 1000 });
      return true;
    },
    async del(key) {
      if (kv) { try { await kv.delete(key); } catch (e) { /* expires anyway */ } return; }
      memory.delete(key);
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

// a booking, or with request:true a "no time fits" request (no slot, no e-mail needed, when to call back)
export function buildBooking(body, now = Date.now()) {
  const request = body && body.request === true;
  const b = buildCore(body, now, request);
  if (b.error || !request) return b;
  const callback = line(body.callback, 20);
  if (!Object.hasOwn(CALLBACK, callback)) return { error: 'callback' };
  return { ...b, start: null, request: true, callback: CALLBACK[callback] };
}

function buildCore(body, now, request) {
  const check = checkFields(body.contact);
  const errors = check.ok ? [] : Object.keys(check.errors);
  if (!request && !check.clean.email) errors.push('email'); // the confirmation and the reminders go by e-mail
  if (errors.length) return { error: 'contact', fields: [...new Set(errors)] };
  if (body.consent !== true) return { error: 'consent' };
  const compass = body.form === 'compass';
  const home = body.form === 'home';
  const checkForm = body.form === 'check';
  if (!request && !compass && !home && !checkForm && body.quiet !== true) return { error: 'quiet' };
  const start = request ? null : cleanSlot(body.slot, now);
  if (!request && !start) return { error: 'slot' };
  if (checkForm) {
    // the questionnaire's answers, replayed with its own engine: only a finished questionnaire books
    const state = fromAnswers(line(body.sessionId, 40), body.answers, { flow: 'site' });
    const res = state && fcResult(state, { now: new Date(now) });
    if (!res) return { error: 'answers' };
    const source = { ref: 'check' };
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) {
      const v = line(body[k], 60).replace(/[^A-Za-z0-9_.\-]/g, '');
      if (v) source[k] = v;
    }
    const summary = [
      `מסלול: ${res.title}`,
      `דירוג: ${res.grade} (${res.gradeLabel}), ${res.score} נקודות`,
      res.reasons.length ? `סיבת הדירוג: ${res.reasons.map((r) => r.why).join('; ')}` : '',
      res.talking.length ? 'נקודות לבירור בשיחה:\n' + res.talking.map((t) => `- ${t}`).join('\n') : '',
    ].filter(Boolean).join('\n');
    return {
      form: 'check', start, contact: check.clean, source, note: line(body.note, 400), marketing: body.marketing === true,
      topic: res.title, answers: fcAnswers(state).map((a) => ({ key: a.q, q: a.label, a: a.answer })), summary, sessionId: state.sessionId,
    };
  }
  if (compass) {
    const goals = (Array.isArray(body.goals) ? body.goals : []).map((g) => line(g, 40)).filter((g, i, a) => COMPASS_GOALS.includes(g) && a.indexOf(g) === i);
    const source = { ref: 'compass' };
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) {
      const v = line(body[k], 60).replace(/[^A-Za-z0-9_.\-]/g, '');
      if (v) source[k] = v;
    }
    return {
      form: 'compass', start, contact: check.clean, source, note: line(body.note, 400),
      answers: goals.length ? [{ key: 'goals', q: 'נושאים מהמצפן', a: goals.join(', ') }] : [],
      summary: text(body.summary, 6000), sessionId: line(body.sessionId, 64).replace(/[^A-Za-z0-9_\-]/g, ''),
    };
  }
  const answers = [];
  const given = body.answers && typeof body.answers === 'object' ? body.answers : {};
  for (const [key, def] of Object.entries(home ? HOME_QUESTIONS : QUESTIONS)) {
    const v = line(given[key], 20);
    if (Object.hasOwn(def.a, v)) answers.push({ key, value: v, q: def.q, a: def.a[v] });
  }
  // an existing client (ref=client) answers no questions; everyone else picks a topic
  const existing = home && body.ref === 'client';
  if (existing) answers.length = 0;
  else if (!answers.some((x) => x.key === 'need')) return { error: 'answers' };
  // /meet: under 100,000 free does not book a call, only leaves details (Roei, 21.12)
  if (!home && !request && answers.some((x) => x.key === 'free' && x.value === 'u100')) return { error: 'answers' };
  const note = line(body.note, 400);
  // the home booking is always ref=home, or ref=wa / ref=client from the links Roei sends (/book, /book?client=1)
  const source = home ? { ref: existing ? 'client' : body.ref === 'wa' ? 'wa' : 'home' } : {};
  // from: the page and button that led to the home booking (site.js contact-link), e.g. self-employed-bar
  for (const k of [...(home ? ['from'] : ['ref']), 'utm_source', 'utm_medium', 'utm_campaign']) {
    const v = line(body[k], 60).replace(/[^A-Za-z0-9_.\-]/g, '');
    if (v) source[k] = v;
  }
  if (home) return { form: 'home', start, contact: check.clean, answers, note, source, marketing: body.marketing === true };
  return { start, contact: check.clean, answers, note, source, marketing: body.marketing === true };
}

export function buildMail(b, when) {
  const rows = [{ q: 'השיחה', a: when + ' · שיחת טלפון של 30 דקות' }];
  for (const x of b.answers) rows.push({ q: x.q, a: x.a });
  if (b.note) rows.push({ q: 'מה כדאי לדעת לפני השיחה', a: b.note });
  const src = Object.entries(b.source).map(([k, v]) => `${k}=${v}`).join(' · ');
  rows.push({ q: 'מקור הגעה', a: src || 'ישיר' });
  if (!plural(b)) rows.push({ q: 'התחייבה לחצי שעה שקטה', a: 'כן' });
  if (b.form === 'home' || b.form === 'check' || typeof b.marketing === 'boolean') rows.push({ q: 'הסכמה לדיוור', a: b.marketing ? 'כן' : 'לא' });
  if (b.sessionId) rows.push({ q: 'מזהה שאלון', a: b.sessionId });
  const sections = [{ title: 'פרטי השיחה', rows }];
  if (b.summary) sections.push({ title: summaryTitle(b), rows: [{ q: '', a: b.summary }] });
  return renderLead({
    subject: `שיחה נקבעה ביומן – ${b.contact.name}`,
    kicker: kind(b).kicker,
    name: b.contact.name, phone: b.contact.phone, email: b.contact.email,
    sections,
  });
}

// "no time fits": Roei's e-mail says it first, then when to call back and everything the visitor already answered
const WHO = { meet: { who: 'הלקוחה', did: 'לא הצליחה למצוא', her: 'לה', to: 'אליה', filled: 'מה שמילאה' }, other: { who: 'הלקוח', did: 'לא הצליח למצוא', her: 'לו', to: 'אליו', filled: 'מה שמילא' } };
const who = (b) => WHO[plural(b) ? 'other' : 'meet'];
// /meet, under 100,000 free: she never saw the calendar, and Roei decides whether to call
const small = (b) => kind(b) === KIND.meet && b.answers.some((x) => x.key === 'free' && x.value === 'u100');
export const REQUEST_LINE = (b) => { if (small(b)) return 'יש לה פחות מ-100 אלף ₪ פנויים, ולכן היומן לא הוצג לה. נכתב לה שתחזור אליה אם תוכל לעזור.'; const w = who(b); return `${w.who} ${w.did} ביומן שלך מועד שמתאים ${w.her}. צריך לחזור ${w.to} לתיאום שיחה אישי.`; };
export function buildRequestMail(b) {
  const w = who(b);
  const low = small(b);
  const todo = [{ q: '', a: REQUEST_LINE(b) }];
  if (!low) todo.push({ q: 'מתי נוח שתחזור', a: b.callback });
  if (b.note) todo.push({ q: low ? 'מה הכי חשוב לה' : 'הערה', a: b.note });
  const rows = b.answers.map((x) => ({ q: x.q, a: x.a }));
  const src = Object.entries(b.source).map(([k, v]) => `${k}=${v}`).join(' · ');
  rows.push({ q: 'מקור הגעה', a: src || 'ישיר' });
  if (b.sessionId) rows.push({ q: 'מזהה שאלון', a: b.sessionId });
  const sections = [{ title: low ? 'להחליט אם לחזור' : 'לחזור לתיאום אישי', rows: todo }, { title: `${w.filled} באתר`, rows }];
  if (b.summary) sections.push({ title: summaryTitle(b), rows: [{ q: '', a: b.summary }] });
  return renderLead({
    subject: low ? `השאירה פרטים – ${b.contact.name} (פחות מ-100 אלף פנויים)` : `לחזור לתיאום שיחה – ${b.contact.name} (לא נמצא מועד ביומן)`,
    kicker: low ? 'פרטים מדף הקהילה (/meet), פחות מ-100 אלף פנויים' : kind(b).kicker.replace('שיחה שנקבעה', 'לא נמצא מועד ביומן, בקשה לתיאום אישי'),
    name: b.contact.name, phone: b.contact.phone, email: b.contact.email,
    sections,
  });
}
export const requestSource = (b) => kind(b).sheets.replace('שיחה נקבעה', small(b) ? 'פחות מ-100 אלף פנויים, השאירה פרטים' : 'לא מצא שעה ביומן, לחזור לתיאום');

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
    body.set('מקור', b.request ? requestSource(b) : kind(b).sheets);
    body.set('מטרה', b.topic || b.answers.map((x) => x.a).join(', '));
    body.set('מועד שיחה', when);
    body.set('מקור הגעה', Object.entries(b.source).map(([k, v]) => `${k}=${v}`).join(' '));
    if (b.summary) body.set(b.form === 'check' ? 'ניתוח השאלון' : 'סיכום המצפן', b.summary);
    if (b.form === 'check') body.set('תשובות השאלון', b.answers.map((x) => `${x.q}: ${x.a}`).join('\n'));
    if (b.form === 'home' || b.form === 'check' || typeof b.marketing === 'boolean') body.set('הסכמה לדיוור', b.marketing ? 'כן' : 'לא');
    if (b.sessionId) body.set('מזהה שאלון', b.sessionId);
    // The sheet's own script keeps only eight fixed fields and drops the source and the time, so /meet repeats them in two
    // columns it does keep. The pilot tab in the sheet picks its leads by the ref= here (Roei, 21.12).
    if (kind(b) === KIND.meet) {
      const free = b.answers.find((x) => x.key === 'free');
      if (free) body.set('סכום פנוי להשקעה', free.a);
      const src = Object.entries(b.source).map(([k, v]) => `${k}=${v}`).join(' ');
      body.set('הערות נוספות', `${small(b) ? 'השאירה פרטים, לא נקבעה שיחה' : 'שיחה: ' + when} | ${src || 'ישיר'}`);
    }
    for (const [k, v] of [...body]) body.set(k, sheetText(v));
    await fetch(env.MEET_SHEETS_URL || SHEETS, { method: 'POST', body, signal: AbortSignal.timeout(8000) });
  } catch (e) { console.error('booking: sheets unreachable'); }
}

// ---------------------------------------------------------------- hours and slots (Israel time)
export const HOURS = {
  days: [0, 1, 2, 3, 4],        // Sunday to Thursday
  from: 9 * 60, to: 18 * 60,    // calls between 9:00 and 18:00 (the last starts at 17:00)
  slot: 30,                     // minutes per call
  step: 60,                     // a call can start every full hour (Roei, 1.12: hourly intervals)
  breaks: [[13 * 60, 15 * 60]], // no calls between 13:00 and 15:00 (Roei, 1.12)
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
    for (let min = H.from; min + H.slot <= H.to; min += H.step || H.slot) {
      if ((H.breaks || []).some(([a, z]) => min < z && min + H.slot > a)) continue;
      const s = israelTime(y, m, d, min);
      const e = s + step;
      if (s < earliest) continue;
      if (busy.some((b) => s < b.end + gap && e > b.start - gap)) continue;
      out.push(new Date(s).toISOString());
    }
  }
  return out;
}

// ---------------------------------------------------------------- the calendar
// Outlook publishes free/busy only ("can view when I'm busy"); Outlook refreshes that file with a delay, so the
// bookings made here are also kept in KV (mt:booked) and count as busy until their time has passed.
const BOOKED = 'mt:booked';
let feed = null; // { at, text } for a minute, per isolate

async function readFeed(env, fetcher) {
  if (feed && feed.at > Date.now() - 60000 && feed.url === env.CALENDAR_ICS_URL) return feed.text;
  const r = await fetcher(env.CALENDAR_ICS_URL, { headers: { Accept: 'text/calendar' }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('ics ' + r.status);
  const text = await r.text();
  if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('ics format');
  feed = { at: Date.now(), url: env.CALENDAR_ICS_URL, text };
  return text;
}
export function _resetFeed() { feed = null; }

async function bookedStarts(db, now = Date.now()) {
  try {
    const list = JSON.parse((await db.get(BOOKED)) || '[]');
    return Array.isArray(list) ? list.filter((s) => typeof s === 'string' && Date.parse(s) > now - 86400000) : [];
  } catch (e) { return []; }
}

export async function busyTimes(env, from, to, fetcher = fetch) {
  const text = await readFeed(env, fetcher);
  const busy = busyFromIcs(text, from, to);
  for (const s of await bookedStarts(store(env))) busy.push({ start: Date.parse(s), end: Date.parse(s) + HOURS.slot * 60000 });
  return busy;
}

// the calendar feed and the sender of the client's e-mails
export const configured = (env) => !!(env.CALENDAR_ICS_URL && env.RESEND_API_KEY);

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

// the client's own link to move or cancel the call (Roei, 6.12): /booking?t=<token>, the token is kept only as a hash
const SITE = 'https://romanoinvest.co.il';
export const manageUrl = (b, act) => `${b.site || SITE}/booking?t=${encodeURIComponent(b.token)}${act ? '&do=' + act : ''}`;
const btn = (href, label, solid) => `<a href="${esc(href)}" style="display:inline-block;margin:6px 0 0 8px;padding:11px 20px;font-size:15px;font-weight:bold;text-decoration:none;${solid ? 'background:#0C2134;color:#F1F1EE;border:2px solid #0C2134;' : 'background:#ffffff;color:#0C2134;border:2px solid #0C2134;'}">${label}</a>`;
export const manageLinks = (b, lead) => (b.token ? `${lead}<br>${btn(manageUrl(b, 'move'), 'לשנות מועד', true)}${btn(manageUrl(b, 'cancel'), 'לבטל את השיחה')}` : null);

// every form but /meet: the same three e-mails, to one person, in wording that fits a man and a woman (Roei, 26.12)
function compassMails(b, w, first, phone, moved) {
  return {
    confirm: {
      subject: `השיחה עם רועי רומנו נקבעה: ${w.weekday} ${w.date} ב-${w.time}`,
      html: mailHtml(moved ? 'השיחה שלנו הוזזה' : 'השיחה שלנו נקבעה', [
        `שלום${first ? ' ' + first : ''},`,
        box(w),
        moved ? `המועד הקודם בוטל. זה המועד החדש, והוא כבר ביומן שלי.` : null,
        `אני מתקשר אליך למספר <b dir="ltr">${phone}</b>, מהמספר <b dir="ltr">${PHONE}</b>.`,
        forClient(b) ? null : b.form === 'home' || b.form === 'check' ? `התשובות שלך כבר אצלי, כך שנתחיל ישר מהנושא שבחרת.` : `סיכום התשובות שלך במצפן כבר אצלי, כך שנתחיל ישר מהנושאים שעלו.`,
        `<b>חצי שעה שקטה.</b> השיחה שווה הרבה יותר כשלא נוהגים ולא באמצע סידורים. כדאי לשריין את חצי השעה, במקום שקט.`,
        forClient(b) ? null : `מה כדאי להכין: הדוח השנתי האחרון מהפנסיה ומקרן ההשתלמות, אם הוא זמין. אם לא, מספיק לדעת איפה יש לך חסכונות.`,
        manageLinks(b, 'רוצה להזיז או לבטל?') || `רוצה להזיז? אפשר להשיב למייל הזה או לכתוב לי בוואטסאפ, ונקבע מועד אחר.`,
      ].filter(Boolean)),
    },
    eve: {
      subject: `מחר ב-${w.time}: השיחה עם רועי`,
      html: mailHtml('מחר מדברים', [
        `שלום${first ? ' ' + first : ''},`,
        `מחר, ${esc(w.weekday)} ${esc(w.date)}, ב-${esc(w.time)} אני מתקשר אליך.`,
        `בקשה אחת: לפנות את חצי השעה הזו לשיחה. לא מהאוטו ולא בין סידורים. שיחה ממוקדת של חצי שעה עושה יותר מכל שיחה חטופה.`,
        manageLinks(b, 'משהו השתנה?') || `אם משהו השתנה, אפשר להשיב למייל הזה ונקבע מועד אחר.`,
      ]),
    },
    soon: {
      subject: `היום ב-${w.time}: השיחה עם רועי`,
      html: mailHtml('בעוד שעתיים מדברים', [
        `שלום${first ? ' ' + first : ''},`,
        `היום ב-${esc(w.time)} אני מתקשר אליך מהמספר <b dir="ltr">${PHONE}</b>.`,
        `חצי שעה שקטה, ומתחילים.`,
        manageLinks(b, 'לא מסתדר?'),
      ].filter(Boolean)),
    },
  };
}

export function clientMails(b, now = Date.now(), moved = false) {
  const w = whenParts(b.start);
  if (plural(b)) {
    const c = compassMails(b, w, esc(greetingName(b.contact.name)), esc(b.contact.phone), moved);
    if (moved) c.confirm.subject = c.confirm.subject.replace('נקבעה', 'הוזזה');
    const start = Date.parse(b.start);
    const p = zoneParts(start);
    const eve = israelTime(p.y, p.m, p.d - 1, 18 * 60);
    const soon = start - 2 * 3600000;
    return [{ ...c.confirm, ics: true },
      ...(eve > now + 3600000 ? [{ ...c.eve, at: eve }] : []),
      ...(soon > now + 1800000 ? [{ ...c.soon, at: soon }] : [])];
  }
  const first = esc(greetingName(b.contact.name));
  const phone = esc(b.contact.phone);
  const start = Date.parse(b.start);
  const mails = [{
    subject: `השיחה עם רועי רומנו ${moved ? 'הוזזה' : 'נקבעה'}: ${w.weekday} ${w.date} ב-${w.time}`,
    html: mailHtml(moved ? 'השיחה שלנו הוזזה' : 'השיחה שלנו נקבעה', [
      `היי${first ? ' ' + first : ''},`,
      box(w),
      moved ? `המועד הקודם בוטל. זה המועד החדש, והוא כבר ביומן שלי.` : null,
      `השיחה תגיע מהמספר <b dir="ltr">${PHONE}</b> למספר שלך, <b dir="ltr">${phone}</b>.`,
      `<b>חצי שעה שקטה.</b> השיחה הזו שווה הרבה יותר כשאת לא נוהגת ולא באמצע סידורים. שרייני לעצמך את חצי השעה, במקום שקט, עם דף ועט.`,
      `מה כדאי להכין: הדוח השנתי האחרון מהפנסיה ומקרן ההשתלמות, אם הוא זמין. אם לא, מספיק לדעת איפה יש לך חסכונות.`,
      manageLinks(b, 'צריכה להזיז או לבטל?') || `צריכה להזיז? השיבי למייל הזה או כתבי לי בוואטסאפ, ונקבע מועד אחר.`,
    ].filter(Boolean)),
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
        `היי${first ? ' ' + first : ''},`,
        `מחר, ${esc(w.weekday)} ${esc(w.date)}, ב-${esc(w.time)} מדברים בטלפון.`,
        `בקשה אחת: פני לעצמך את חצי השעה הזו. לא מהאוטו, לא בין סידורים ולא תוך כדי משהו אחר. שיחה ממוקדת של חצי שעה עושה יותר מכל שיחה חטופה.`,
        manageLinks(b, 'משהו השתנה?') || `אם משהו השתנה, השיבי למייל הזה ונקבע מועד אחר.`,
      ]),
    });
  }
  const soon = start - 2 * 3600000;
  if (soon > now + 1800000) {
    mails.push({
      at: soon,
      subject: `היום ב-${w.time}: השיחה עם רועי`,
      html: mailHtml('בעוד שעתיים מדברים', [
        `היי${first ? ' ' + first : ''},`,
        `היום ב-${esc(w.time)} מדברים בטלפון. השיחה תגיע מהמספר <b dir="ltr">${PHONE}</b>.`,
        `חצי שעה שקטה, ואפשר להתחיל.`,
        manageLinks(b, 'לא מסתדר?'),
      ].filter(Boolean)),
    });
  }
  return mails;
}

const stamp = (t) => new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// RFC 5545 folding: lines of at most 75 bytes, continued with a space (long Hebrew summaries in the invite)
export function fold(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const uid = (b) => b.uid || `meet-${Date.parse(b.start)}-${b.contact.phone.replace(/\D/g, '')}@romanoinvest.co.il`;
// the idempotency keys of one version of the call: a moved call sends its e-mails again under new keys
const sendKey = (b) => (b.seq ? `${uid(b)}-s${b.seq}` : uid(b));

// the client's calendar file (added to her calendar as is)
export function ics(b, now = Date.now()) {
  const s = Date.parse(b.start);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//meet//HE', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${uid(b)}`, `SEQUENCE:${b.seq || 0}`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(s)}`, `DTEND:${stamp(s + HOURS.slot * 60000)}`,
    'SUMMARY:שיחה עם רועי רומנו\\, מתכנן פיננסי', `DESCRIPTION:רועי מתקשר ${kind(b).you} מהמספר ${PHONE}. חצי שעה שקטה.`,
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:שיחה עם רועי', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

// Roei's meeting request: Outlook shows it with "Accept", and accepting puts the call in his calendar
export function invite(b, from, owner, now = Date.now()) {
  const s = Date.parse(b.start);
  const desc = [`טלפון: ${b.contact.phone}`, `אימייל: ${b.contact.email}`, ...b.answers.map((x) => `${x.q}: ${x.a}`), b.note ? `מה כדאי לדעת: ${b.note}` : '', kind(b).from, b.summary ? '\n' + b.summary : ''].filter(Boolean).join('\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//meet//HE', 'METHOD:REQUEST', 'BEGIN:VEVENT',
    `UID:${uid(b)}`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(s)}`, `DTEND:${stamp(s + HOURS.slot * 60000)}`,
    `SUMMARY:${icsText(`${kind(b).title} – ${b.contact.name} ${b.contact.phone}`)}`, `DESCRIPTION:${icsText(desc)}`,
    `ORGANIZER;CN=${icsText(kind(b).organizer)}:mailto:${from}`, `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${owner}`,
    'STATUS:CONFIRMED', 'TRANSP:OPAQUE', `SEQUENCE:${b.seq || 0}`,
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(kind(b).short)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n');
}
// the same call as a link that opens a new Outlook event, filled in (when the invite is not opened)
export function outlookLink(b) {
  const s = Date.parse(b.start);
  const q = new URLSearchParams({
    subject: `${kind(b).title} – ${b.contact.name} ${b.contact.phone}`,
    startdt: new Date(s).toISOString(), enddt: new Date(s + HOURS.slot * 60000).toISOString(),
    body: `טלפון: ${b.contact.phone} · ${b.contact.email}`,
  });
  return 'https://outlook.office.com/calendar/0/deeplink/compose?' + q.toString();
}
const b64 = (s) => { let bin = ''; for (const x of new TextEncoder().encode(s)) bin += String.fromCharCode(x); return btoa(bin); };

// a cancelled call: the client's calendar file and Roei's Outlook drop the event with the same UID
export function clientCancelIcs(b, now = Date.now()) {
  const s = Date.parse(b.start);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//meet//HE', 'METHOD:CANCEL', 'BEGIN:VEVENT',
    `UID:${uid(b)}`, `SEQUENCE:${b.seq || 0}`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(s)}`, `DTEND:${stamp(s + HOURS.slot * 60000)}`,
    'SUMMARY:שיחה עם רועי רומנו\\, מתכנן פיננסי (בוטלה)', 'STATUS:CANCELLED', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
export function cancelInvite(b, from, owner, now = Date.now()) {
  const s = Date.parse(b.start);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//meet//HE', 'METHOD:CANCEL', 'BEGIN:VEVENT',
    `UID:${uid(b)}`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(s)}`, `DTEND:${stamp(s + HOURS.slot * 60000)}`,
    `SUMMARY:${icsText(`בוטלה: ${kind(b).title} – ${b.contact.name} ${b.contact.phone}`)}`,
    `ORGANIZER;CN=${icsText(kind(b).organizer)}:mailto:${from}`, `ATTENDEE;ROLE=REQ-PARTICIPANT:mailto:${owner}`,
    'STATUS:CANCELLED', `SEQUENCE:${b.seq || 0}`, 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n');
}
// where a cancelled client books again: the page they came from
const REBOOK = { meet: '/meet', home: '/#contact', check: '/check', compass: '/compass' };
export function rebookUrl(b) {
  const f = b.form || 'meet';
  if (forClient(b)) return (b.site || SITE) + '/book-a-meeting';
  if (viaWa(b)) return (b.site || SITE) + '/book';
  if (f === 'meet' && b.source && b.source.ref) return `${b.site || SITE}/meet?ref=${encodeURIComponent(b.source.ref)}`;
  return (b.site || SITE) + REBOOK[f];
}
export function clientCancelMail(b) {
  const w = whenParts(b.start);
  const first = esc(greetingName(b.contact.name));
  const fem = !plural(b);
  return {
    subject: `השיחה עם רועי רומנו בוטלה: ${w.weekday} ${w.date} ב-${w.time}`,
    html: mailHtml('השיחה בוטלה', [
      `${fem ? 'היי' : 'שלום'}${first ? ' ' + first : ''},`,
      `השיחה שקבענו ל${esc(w.weekday)} ${esc(w.date)} ב-${esc(w.time)} בוטלה, והתזכורות לא יישלחו.`,
      `רוצה לקבוע מועד אחר? ${btn(rebookUrl(b), 'לבחירת מועד חדש', true)}`,
      `אפשר גם לכתוב לי בוואטסאפ או להתקשר: <b dir="ltr">${PHONE}</b>.`,
    ]),
    ics: 'cancel',
  };
}
// Roei: the call was cancelled by the client, with the Outlook cancellation attached
function ownerCancelMail(b) {
  const w = whenParts(b.start);
  return {
    subject: `בוטלה: ${kind(b).short} עם ${b.contact.name}, ${w.weekday} ${w.date} ${w.time}`,
    html: mailHtml(plural(b) ? 'הלקוח ביטל את השיחה' : 'הלקוחה ביטלה את השיחה', [
      box(w),
      `<b>${esc(b.contact.name)}</b> · <span dir="ltr">${esc(b.contact.phone)}</span> · ${esc(b.contact.email)}`,
      `${plural(b) ? 'הלקוח ביטל' : 'הלקוחה ביטלה'} דרך הקישור במייל האישור. השעה התפנתה ביומן באתר, והתזכורות ${plural(b) ? 'ללקוח' : 'ללקוחה'} ולך בוטלו.`,
      `הביטול מצורף: "הסר מלוח השנה" מוריד את השיחה מ-Outlook.`,
    ]),
  };
}

function inviteMail(b, moved) {
  const w = whenParts(b.start);
  const rows = b.answers.map((x) => `<b>${esc(x.q)}:</b> ${esc(x.a)}`).join('<br>');
  const was = moved && whenParts(moved);
  return {
    subject: `${moved ? 'הוזזה: ' : ''}${kind(b).short}: ${b.contact.name}, ${w.weekday} ${w.date} ${w.time}`,
    html: mailHtml(moved ? 'שיחה הוזזה למועד חדש' : 'שיחה חדשה נקבעה ביומן', [
      box(w),
      was ? `<b>המועד הקודם:</b> <s>${esc(was.weekday)} ${esc(was.date)} · ${esc(was.time)}</s>. ${plural(b) ? 'הלקוח שינה' : 'הלקוחה שינתה'} את המועד דרך הקישור במייל האישור, והשעה הקודמת התפנתה ביומן באתר.` : null,
      `<b>${esc(b.contact.name)}</b> · <span dir="ltr">${esc(b.contact.phone)}</span> · ${esc(b.contact.email)}`,
      rows,
      b.note ? `<b>מה כדאי לדעת:</b> ${esc(b.note)}` : '',
      b.summary ? `<b>${esc(summaryTitle(b))}:</b><br>${esc(b.summary).replace(/\n/g, '<br>')}` : '',
      moved ? `ההזמנה המעודכנת מצורפת: "קבל" מעביר את השיחה למועד החדש ב-Outlook.`
        : `ההזמנה מצורפת: "קבל" מכניס את השיחה ליומן. אם היא לא נפתחת: <a href="${esc(outlookLink(b))}" style="color:#8C7834;font-weight:bold;">הוספה ליומן Outlook</a>.`,
    ].filter(Boolean)),
  };
}

// Roei's own reminder an hour before (Roei, 5.12): who, the phone, what they asked, and the compass summary
export function ownerReminder(b, now = Date.now()) {
  const at = Date.parse(b.start) - 3600000;
  if (at <= now + 900000) return null;
  const w = whenParts(b.start);
  const rows = b.answers.map((x) => `<b>${esc(x.q)}:</b> ${esc(x.a)}`).join('<br>');
  return {
    at,
    subject: `בעוד שעה: ${kind(b).short} עם ${b.contact.name}, ${w.time}`,
    html: mailHtml('בעוד שעה יש לך שיחה', [
      box(w),
      `<b>${esc(b.contact.name)}</b> · <a href="tel:${esc(b.contact.phone.replace(/[^\d+]/g, ''))}" dir="ltr" style="color:#8C7834;font-weight:bold;">${esc(b.contact.phone)}</a> · ${esc(b.contact.email)}`,
      rows,
      b.note ? `<b>מה כדאי לדעת:</b> ${esc(b.note)}` : '',
      b.summary ? `<b>${esc(summaryTitle(b))}:</b><br>${esc(b.summary).replace(/\n/g, '<br>')}` : '',
    ].filter(Boolean)),
  };
}

// ---------------------------------------------------------------- sending (Resend, scheduled sends for the reminders)
const FROM = 'meet@romanoinvest.co.il';
const OWNER = 'roeir@ar-fo.co.il';
async function resend(env, mail, fetcher) {
  const r = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': mail.key },
    body: JSON.stringify({
      from: `${env.MEET_FROM_NAME || 'רועי רומנו'} <${env.MEET_FROM || FROM}>`,
      to: [mail.to], reply_to: mail.replyTo, subject: mail.subject, html: mail.html,
      ...(mail.at ? { scheduled_at: new Date(mail.at).toISOString() } : {}),
      ...(mail.attachments ? { attachments: mail.attachments } : {}),
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error('resend ' + r.status);
  try { return (await r.json()).id || null; } catch (e) { return null; } // the id cancels a scheduled send
}
// a scheduled reminder that should no longer go out (the call was moved or cancelled)
async function unschedule(env, id, fetcher) {
  try {
    const r = await fetcher(`https://api.resend.com/emails/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY }, signal: AbortSignal.timeout(10000) });
    return r.ok;
  } catch (e) { return false; }
}
function sendClient(env, b, m, i, fetcher) {
  return resend(env, {
    key: sendKey(b) + '-' + i, to: b.contact.email, replyTo: env.MEET_OWNER || OWNER, subject: m.subject, html: m.html, at: m.at,
    attachments: m.ics === 'cancel' ? [{ filename: 'call-roei-romano.ics', content: b64(clientCancelIcs(b)), content_type: 'text/calendar; charset=UTF-8; method=CANCEL' }]
      : m.ics ? [{ filename: 'call-roei-romano.ics', content: b64(ics(b)), content_type: 'text/calendar; charset=UTF-8; method=PUBLISH' }] : null,
  }, fetcher);
}
function sendOwnerReminder(env, b, m, fetcher) {
  return resend(env, { key: sendKey(b) + '-owner-reminder', to: env.MEET_OWNER || OWNER, replyTo: b.contact.email, subject: m.subject, html: m.html, at: m.at }, fetcher);
}
function sendInvite(env, b, fetcher, moved) {
  const from = env.MEET_FROM || FROM;
  const owner = env.MEET_OWNER || OWNER;
  const m = inviteMail(b, moved);
  return resend(env, {
    key: sendKey(b) + '-owner', to: owner, replyTo: b.contact.email, subject: m.subject, html: m.html,
    attachments: [{ filename: 'invite.ics', content: b64(invite(b, from, owner)), content_type: 'text/calendar; charset=UTF-8; method=REQUEST' }],
  }, fetcher);
}

// ---------------------------------------------------------------- a person, not a bot (Cloudflare Turnstile)
// The booking forms carry a Turnstile token (js/booking-request.js, humanCheck). It is checked only once the secret
// TURNSTILE_SECRET is set on the Pages project. "No time fits" needs none, so a visitor whose browser blocks the check
// can still reach Roei. When Cloudflare itself does not answer, the other limits stand alone.
export async function isHuman(env, token, fetcher = fetch) {
  if (!env.TURNSTILE_SECRET) return true;
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  try {
    const r = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token }), signal: AbortSignal.timeout(8000),
    });
    const j = await r.json();
    if ((j['error-codes'] || []).some((c) => /secret|internal/.test(c))) { console.error('booking: turnstile setup', j['error-codes'].join()); return true; }
    return j.success === true && j.action === 'booking';
  } catch (e) { console.error('booking: turnstile unreachable'); return true; }
}

// ---------------------------------------------------------------- handlers
const SLOTS_CACHE = 'https://booking.cache/slots';
export async function onRequestGet({ request, env }, fetcher = fetch) {
  const token = request ? new URL(request.url).searchParams.get('t') : null;
  if (token != null) return manageInfo(env, token);
  if (!configured(env)) return json(503, { ok: false, reason: 'off' });
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(SLOTS_CACHE);
  if (cache) { const hit = await cache.match(cacheKey); if (hit) return hit; }
  try {
    const now = Date.now();
    const busy = await busyTimes(env, now - 86400000, now + (HOURS.horizonDays + 1) * 86400000, fetcher);
    const slots = openSlots(busy, now);
    const res = json(200, { ok: true, slots }, { 'Cache-Control': 'public, max-age=60' });
    if (cache) await cache.put(cacheKey, res.clone());
    return res;
  } catch (e) {
    console.error('booking: calendar unavailable', e && e.message);
    return json(502, { ok: false, reason: 'calendar' });
  }
}

export async function onRequestPost({ request, env }, fetcher = fetch) {
  const allowed = env.MEET_ALLOWED_ORIGINS ? env.MEET_ALLOWED_ORIGINS.split(',').map((s) => s.trim()) : ORIGINS;
  if (!allowed.includes(request.headers.get('Origin') || '')) return json(403, { ok: false, error: 'origin' });
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) return json(415, { ok: false, error: 'type' });
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { ok: false, error: 'size' });
  let body;
  try { body = JSON.parse(raw); } catch (e) { return json(400, { ok: false, error: 'json' }); }
  if (!body || typeof body !== 'object') return json(400, { ok: false, error: 'json' });
  if (body.website) return json(200, { ok: true });
  if (body.request === true) return onRequest(request, env, body, fetcher); // needs no calendar
  if (!configured(env)) return json(503, { ok: false, error: 'off' });
  if (typeof body.manage === 'string') return onManage(request, env, body, fetcher);

  const db = store(env);
  const ip = clientNet(request); // IPv6 counts by network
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

  if (!(await isHuman(env, body.turnstile, fetcher))) return json(403, { ok: false, error: 'human' });
  const hourKey = 'mt:all:' + new Date().toISOString().slice(0, 13);
  const dayKey = 'mt:all:' + new Date().toISOString().slice(0, 10);
  const inHour = parseInt((await db.get(hourKey)) || '0', 10);
  const inDay = parseInt((await db.get(dayKey)) || '0', 10);
  if (inHour >= (parseInt(env.MEET_MAX_HOUR, 10) || ALL_HOUR) || inDay >= (parseInt(env.MEET_MAX_DAY, 10) || ALL_DAY)) {
    console.error('booking: site-wide limit reached');
    return json(429, { ok: false, error: 'busy' });
  }

  const s = Date.parse(b.start);
  try {
    // the slot must still be open: working hours, notice, Outlook, and the calls already booked here
    const busy = await busyTimes(env, s - 86400000, s + 86400000, fetcher);
    if (!openSlots(busy).includes(b.start)) return json(409, { ok: false, error: 'taken' });
  } catch (e) {
    console.error('booking: calendar error', e && e.message);
    return json(502, { ok: false, error: 'calendar' });
  }
  const booked = await bookedStarts(db);
  booked.push(b.start);
  // a booking that cannot be recorded is refused before any e-mail goes out: the slot would stay open for the next
  // visitor, and the links to move or cancel would lead nowhere
  if (!(await db.put(BOOKED, JSON.stringify(booked), 50 * 86400))) {
    console.error('booking: not recorded');
    return json(503, { ok: false, error: 'store' });
  }
  if (typeof caches !== 'undefined') { try { await caches.default.delete(new Request(SLOTS_CACHE)); } catch (e) { /* the cache expires in a minute anyway */ } }

  // the client's personal link to move or cancel (Roei, 6.12): a random token; KV keeps the call under its hash
  // Which WhatsApp wording the person agreed to (Roei, 22.12): Noam writes about the call only to a booking that carries it.
  if (WA_CONSENTS.includes(body.wa)) b.wa = body.wa;
  b.token = newToken();
  b.site = request.headers.get('Origin');
  b.uid = uid(b);
  b.seq = 0;
  b.dup = dupKey;
  if (!(await saveCall(db, b, []))) {
    console.error('booking: not recorded');
    await db.put(BOOKED, JSON.stringify(booked.filter((x) => x !== b.start)), 50 * 86400);
    return json(503, { ok: false, error: 'store' });
  }
  await db.put(dupKey, b.start, 86400);
  await db.put(hourKey, String(inHour + 1), HOUR);
  await db.put(dayKey, String(inDay + 1), 86400);

  const when = hebrewWhen(b.start);
  const mails = clientMails(b);
  const reminder = ownerReminder(b);
  const results = await Promise.allSettled([
    ...mails.map((m, i) => sendClient(env, b, m, i, fetcher)),
    sendInvite(env, b, fetcher),
    deliver(env, buildMail(b, when)),
    sendSheets(env, b, when),
    ...(reminder ? [sendOwnerReminder(env, b, reminder, fetcher)] : []),
  ]);
  const confirmed = results[0].status === 'fulfilled';
  if (!confirmed) console.error('booking: confirmation not sent', results[0].reason && results[0].reason.message);
  if (results[mails.length].status !== 'fulfilled') console.error('booking: invite to Roei not sent');
  const scheduled = [...mails.map((m, i) => (m.at ? results[i] : null)), reminder ? results[results.length - 1] : null]
    .filter((r) => r && r.status === 'fulfilled' && r.value).map((r) => r.value);
  await saveCall(db, b, scheduled);
  return json(200, { ok: true, start: b.start, mailed: confirmed });
}

// ---------------------------------------------------------------- the client moves or cancels (Roei, 6.12)
// The confirmation and the reminders carry /booking?t=<token>. KV keeps the call under mt:bk:<hash of the token> until
// two days after its time: what the e-mails and the invite need again, and the ids of the scheduled reminders.
const CALL = 'mt:bk:';
/** The consent wording that includes WhatsApp messages about the call. A new wording gets a new value. */
export const WA_CONSENT = 'wa-2026-12-b';
/** Every wording still on a form or in a cached page. b names WhatsApp (now only the call-me-back form).
 *  d (home, /book, /check, /compass) and e (/meet) promise a message or a reminder and name no channel (Roei, 27.12); c was e with WhatsApp. */
export const WA_CONSENTS = [WA_CONSENT, 'wa-2026-12-c', 'wa-2026-12-d', 'wa-2026-12-e'];
const MAX_MOVES = 3;
const FORMS = ['meet', 'home', 'check', 'compass'];
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}
const cleanToken = (t) => (typeof t === 'string' && /^[A-Za-z0-9_-]{20,40}$/.test(t) ? t : null);
const KEEP = ['wa', 'form', 'start', 'contact', 'answers', 'note', 'source', 'summary', 'sessionId', 'topic', 'marketing', 'site', 'uid', 'seq', 'dup', 'moves', 'status', 'was'];
async function saveCall(db, b, scheduled) {
  const rec = { status: 'booked', moves: 0, ...Object.fromEntries(KEEP.filter((k) => b[k] !== undefined).map((k) => [k, b[k]])), scheduled };
  return db.put(CALL + await sha(b.token), JSON.stringify(rec), Math.ceil((Date.parse(b.start) + 2 * 86400000 - Date.now()) / 1000));
}
async function loadCall(db, token) {
  const t = cleanToken(token);
  if (!t) return null;
  try {
    const rec = JSON.parse((await db.get(CALL + await sha(t))) || 'null');
    return rec && rec.start && rec.contact ? { ...rec, token: t, answers: rec.answers || [], source: rec.source || {} } : null;
  } catch (e) { return null; }
}
// anonymous totals for the 3-day report: booking:cancel-<form>, booking:move-<form>
async function bump(env, label) {
  if (!env.STATS) return;
  try {
    const key = `${label}:${new Date().toISOString().slice(0, 7)}`;
    await env.STATS.put(key, String(parseInt((await env.STATS.get(key)) || '0', 10) + 1));
  } catch (e) { /* counting never blocks the change */ }
}

// GET /api/booking?t=<token>: what the page shows (the time, the voice, whether it can still change); nothing personal
// beyond the first name
async function manageInfo(env, token) {
  const rec = await loadCall(store(env), token);
  if (!rec) return json(404, { ok: false, error: 'gone' });
  const form = FORMS.includes(rec.form) ? rec.form : 'meet';
  return json(200, {
    ok: true, status: rec.status, start: rec.start, form, plural: plural(rec), first: greetingName(rec.contact.name),
    open: rec.status === 'booked' && Date.parse(rec.start) > Date.now(), canMove: (rec.moves || 0) < MAX_MOVES, rebook: rebookUrl(rec),
  });
}

async function onManage(request, env, body, fetcher) {
  const db = store(env);
  const ip = clientNet(request); // IPv6 counts by network
  const rateKey = 'mt:rm:' + await sha(ip + '|' + new Date().toISOString().slice(0, 13));
  const tries = parseInt((await db.get(rateKey)) || '0', 10);
  if (tries >= 8) return json(429, { ok: false, error: 'rate' });
  await db.put(rateKey, String(tries + 1), HOUR);

  const rec = await loadCall(db, body.manage);
  if (!rec) return json(404, { ok: false, error: 'gone' });
  if (rec.status === 'cancelled') return json(409, { ok: false, error: 'cancelled' });
  if (Date.parse(rec.start) <= Date.now()) return json(409, { ok: false, error: 'past' });
  const form = FORMS.includes(rec.form) ? rec.form : 'meet';
  const from = env.MEET_FROM || FROM;
  const owner = env.MEET_OWNER || OWNER;
  const dropSlot = async (start, add) => {
    const booked = (await bookedStarts(db)).filter((x) => x !== start);
    if (add) booked.push(add);
    if (!(await db.put(BOOKED, JSON.stringify(booked), 50 * 86400))) return false;
    if (typeof caches !== 'undefined') { try { await caches.default.delete(new Request(SLOTS_CACHE)); } catch (e) { /* a minute anyway */ } }
    return true;
  };
  const notSaved = () => { console.error('booking: change not recorded'); return json(503, { ok: false, error: 'store' }); };

  if (body.action === 'cancel') {
    if (!(await dropSlot(rec.start))) return notSaved();
    rec.status = 'cancelled';
    rec.seq = (rec.seq || 0) + 1;
    await saveCall(db, rec, []);
    if (rec.dup) await db.del(rec.dup); // the same phone may book again
    const m = ownerCancelMail(rec);
    await Promise.allSettled([
      ...(rec.scheduled || []).map((id) => unschedule(env, id, fetcher)),
      sendClient(env, rec, clientCancelMail(rec), 'cancel', fetcher),
      resend(env, {
        key: sendKey(rec) + '-owner-cancel', to: owner, replyTo: rec.contact.email, subject: m.subject, html: m.html,
        attachments: [{ filename: 'cancel.ics', content: b64(cancelInvite(rec, from, owner)), content_type: 'text/calendar; charset=UTF-8; method=CANCEL' }],
      }, fetcher),
      bump(env, 'booking:cancel-' + form),
    ]);
    return json(200, { ok: true, status: 'cancelled' });
  }

  if (body.action === 'move') {
    if ((rec.moves || 0) >= MAX_MOVES) return json(409, { ok: false, error: 'limit' });
    const start = cleanSlot(body.slot);
    if (!start || start === rec.start) return json(400, { ok: false, error: 'slot' });
    const s = Date.parse(start);
    try {
      const busy = await busyTimes(env, s - 86400000, s + 86400000, fetcher);
      if (!openSlots(busy).includes(start)) return json(409, { ok: false, error: 'taken' });
    } catch (e) {
      console.error('booking: calendar error', e && e.message);
      return json(502, { ok: false, error: 'calendar' });
    }
    const was = rec.start;
    if (!(await dropSlot(was, start))) return notSaved();
    await Promise.allSettled((rec.scheduled || []).map((id) => unschedule(env, id, fetcher)));
    const b = { ...rec, start, was, seq: (rec.seq || 0) + 1, moves: (rec.moves || 0) + 1 };
    if (b.dup) await db.put(b.dup, start, 86400);
    const mails = clientMails(b, Date.now(), true);
    const reminder = ownerReminder(b);
    const results = await Promise.allSettled([
      ...mails.map((m, i) => sendClient(env, b, m, i, fetcher)),
      sendInvite(env, b, fetcher, was),
      ...(reminder ? [sendOwnerReminder(env, b, reminder, fetcher)] : []),
      bump(env, 'booking:move-' + form),
    ]);
    const scheduled = [...mails.map((m, i) => (m.at ? results[i] : null)), reminder ? results[mails.length + 1] : null]
      .filter((r) => r && r.status === 'fulfilled' && r.value).map((r) => r.value);
    await saveCall(db, b, scheduled);
    return json(200, { ok: true, status: 'booked', start, mailed: results[0].status === 'fulfilled' });
  }
  return json(400, { ok: false, error: 'action' });
}

// "no time fits": the request goes to Roei (the lead e-mail; through Resend when that fails) and to Sheets
async function onRequest(request, env, body, fetcher) {
  const db = store(env);
  const ip = clientNet(request); // IPv6 counts by network
  const rateKey = 'mt:rl:' + await sha(ip + '|' + new Date().toISOString().slice(0, 13));
  const tries = parseInt((await db.get(rateKey)) || '0', 10);
  if (tries >= RATE_MAX) return json(429, { ok: false, error: 'rate' });
  await db.put(rateKey, String(tries + 1), HOUR);

  const b = buildBooking(body);
  if (b.error) return json(400, { ok: false, error: b.error, ...(b.fields ? { fields: b.fields } : {}) });
  const dupKey = 'mt:rq:' + await sha(b.form + '|' + b.contact.phone.replace(/\D/g, ''));
  if (await db.get(dupKey)) return json(200, { ok: true, duplicate: true });

  const msg = buildRequestMail(b);
  const [via] = await Promise.all([deliver(env, msg), sendSheets(env, b, `לתאם אישית, נוח: ${b.callback}`)]);
  let sent = !!via;
  if (!sent && env.RESEND_API_KEY) {
    try {
      await resend(env, { key: 'rq-' + dupKey.slice(6), to: env.MEET_OWNER || OWNER, replyTo: b.contact.email || undefined, subject: msg.subject, html: msg.html }, fetcher);
      sent = true;
    } catch (e) { console.error('booking: request not sent'); }
  }
  if (!sent) return json(502, { ok: false, error: 'delivery' });
  await db.put(dupKey, '1', HOUR);
  return json(200, { ok: true, requested: true });
}
