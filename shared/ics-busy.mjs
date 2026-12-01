// Busy times from a published iCalendar feed (Outlook "publish calendar" with "can view when I'm busy", or Google's
// secret iCal address). Used by functions/api/booking.js for the free slots on /meet.
// Covers what those feeds contain: timed and all-day events, TZID (IANA or Windows names such as
// "Israel Standard Time"), UTC times, DTEND or DURATION, RRULE (DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT,
// UNTIL, BYDAY incl. ordinals, BYMONTHDAY, BYMONTH, BYSETPOS, WKST), EXDATE, and moved or cancelled single
// occurrences (RECURRENCE-ID). Cancelled, free and transparent events do not block time.

const HOME = 'Asia/Jerusalem';
const DAY = 86400000;
const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
// Windows time zone names Outlook writes in TZID, mapped to IANA; anything unknown is read as Israel time
const WINDOWS = {
  'israel standard time': HOME, 'jerusalem standard time': HOME, utc: 'UTC', 'coordinated universal time': 'UTC',
  'greenwich standard time': 'UTC', 'gmt standard time': 'Europe/London', 'w. europe standard time': 'Europe/Berlin',
  'central europe standard time': 'Europe/Budapest', 'romance standard time': 'Europe/Paris',
  'central european standard time': 'Europe/Warsaw', 'e. europe standard time': 'Europe/Chisinau',
  'gtb standard time': 'Europe/Athens', 'fle standard time': 'Europe/Kiev', 'russian standard time': 'Europe/Moscow',
  'eastern standard time': 'America/New_York', 'central standard time': 'America/Chicago',
  'mountain standard time': 'America/Denver', 'pacific standard time': 'America/Los_Angeles',
};

const formatters = new Map();
function zoneOf(tzid) {
  if (!tzid) return HOME;
  const id = tzid.replace(/^"|"$/g, '').trim();
  if (formatters.has(id)) return id;
  const low = id.toLowerCase();
  if (WINDOWS[low]) return WINDOWS[low];
  if (/jerusalem|israel/.test(low)) return HOME;
  try { new Intl.DateTimeFormat('en-US', { timeZone: id }); return id; } catch (e) { return HOME; }
}
function parts(t, tz) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    formatters.set(tz, f);
  }
  const p = {};
  for (const x of f.formatToParts(new Date(t))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}
// a wall-clock time in a zone -> the moment (ms), daylight saving included
export function wallToUtc(tz, y, m, d, sec = 0) {
  const guess = Date.UTC(y, m - 1, d, 0, 0, sec);
  if (tz === 'UTC') return guess;
  let t = guess;
  for (let i = 0; i < 2; i++) t += guess - parts(t, tz);
  return t;
}

// ---------------------------------------------------------------- reading the file
function unfold(text) {
  return String(text || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
}
function prop(raw) {
  let q = false; let i = 0;
  for (; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') q = !q;
    else if (c === ':' && !q) break;
  }
  if (i >= raw.length) return null;
  const [name, ...ps] = raw.slice(0, i).split(';');
  const params = {};
  for (const p of ps) { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1); }
  return { name: name.toUpperCase(), params, value: raw.slice(i + 1) };
}

// a DATE or DATE-TIME value -> {allDay, y, m, d, sec, tz}; tz 'UTC' for a Z time
function when(value, params) {
  const v = String(value || '').trim();
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m) return { allDay: true, y: +m[1], m: +m[2], d: +m[3], sec: 0, tz: HOME };
  m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!m) return null;
  return { allDay: false, y: +m[1], m: +m[2], d: +m[3], sec: +m[4] * 3600 + +m[5] * 60 + +m[6], tz: m[7] ? 'UTC' : zoneOf(params && params.TZID) };
}
const at = (w, y = w.y, m = w.m, d = w.d) => wallToUtc(w.tz, y, m, d, w.sec);

function duration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v || '').trim());
  if (!m) return null;
  const ms = ((+m[2] || 0) * 7 * DAY) + ((+m[3] || 0) * DAY) + ((+m[4] || 0) * 3600000) + ((+m[5] || 0) * 60000) + ((+m[6] || 0) * 1000);
  return m[1] === '-' ? -ms : ms;
}

export function parseEvents(text) {
  const events = [];
  let ev = null; let skip = 0;
  for (const raw of unfold(text)) {
    if (!raw) continue;
    const p = prop(raw);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      if (ev) skip++;
      else if (p.value.toUpperCase() === 'VEVENT') ev = { exdates: [] };
      continue;
    }
    if (p.name === 'END') {
      if (skip) skip--;
      else if (ev && p.value.toUpperCase() === 'VEVENT') { events.push(ev); ev = null; }
      continue;
    }
    if (!ev || skip) continue;
    switch (p.name) {
      case 'UID': ev.uid = p.value; break;
      case 'DTSTART': ev.start = when(p.value, p.params); break;
      case 'DTEND': ev.end = when(p.value, p.params); break;
      case 'DURATION': ev.duration = duration(p.value); break;
      case 'RRULE': ev.rrule = p.value; break;
      case 'EXDATE': for (const v of p.value.split(',')) { const w = when(v, p.params); if (w) ev.exdates.push(w); } break;
      case 'RECURRENCE-ID': ev.recurrence = when(p.value, p.params); break;
      case 'STATUS': ev.status = p.value.toUpperCase(); break;
      case 'TRANSP': ev.transp = p.value.toUpperCase(); break;
      case 'X-MICROSOFT-CDO-BUSYSTATUS': ev.busy = p.value.toUpperCase(); break;
      default: break;
    }
  }
  return events;
}

// ---------------------------------------------------------------- recurrence
function rule(text, start) {
  const r = {};
  for (const pair of String(text).split(';')) { const k = pair.indexOf('='); if (k > 0) r[pair.slice(0, k).toUpperCase()] = pair.slice(k + 1).toUpperCase(); }
  const list = (v) => (v ? v.split(',').map((x) => parseInt(x, 10)).filter(Number.isFinite) : null);
  let until = null;
  if (r.UNTIL) {
    const w = when(r.UNTIL, { TZID: start.tz });
    if (w) until = w.allDay ? wallToUtc(start.tz, w.y, w.m, w.d + 1) - 1 : (w.tz === 'UTC' ? at(w) : wallToUtc(start.tz, w.y, w.m, w.d, w.sec));
  }
  return {
    freq: r.FREQ,
    interval: Math.max(1, parseInt(r.INTERVAL, 10) || 1),
    count: parseInt(r.COUNT, 10) || 0,
    until,
    byday: r.BYDAY ? r.BYDAY.split(',').map((x) => { const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x); return m ? { n: parseInt(m[1] || '0', 10), wd: WD[m[2]] } : null; }).filter(Boolean) : null,
    bymonthday: list(r.BYMONTHDAY),
    bymonth: list(r.BYMONTH),
    bysetpos: list(r.BYSETPOS),
    wkst: WD[r.WKST] ?? 1,
  };
}
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// does a calendar day match the day part of the rule (BYMONTHDAY / BYDAY with ordinals within the month)?
function dayInMonth(R, s, y, m, d, wd) {
  const n = dim(y, m);
  if (R.bymonthday && !R.bymonthday.some((x) => (x > 0 ? x : n + 1 + x) === d)) return false;
  if (R.byday) {
    const pos = Math.ceil(d / 7); const neg = Math.ceil((n - d + 1) / 7);
    if (!R.byday.some((b) => b.wd === wd && (b.n === 0 || (b.n > 0 ? pos === b.n : neg === -b.n)))) return false;
  }
  if (!R.bymonthday && !R.byday) return d === s.d;
  return true;
}
function matches(R, s, y, m, d) {
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (R.bymonth && !R.bymonth.includes(m)) return false;
  const diff = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(s.y, s.m - 1, s.d)) / DAY);
  if (R.freq === 'DAILY') return diff % R.interval === 0 && (!R.byday || R.byday.some((b) => b.wd === wd)) && (!R.bymonthday || dayInMonth({ ...R, byday: null }, s, y, m, d, wd));
  if (R.freq === 'WEEKLY') {
    const sw = new Date(Date.UTC(s.y, s.m - 1, s.d)).getUTCDay();
    const week = Math.floor((diff + ((sw - R.wkst + 7) % 7)) / 7);
    return week % R.interval === 0 && (R.byday ? R.byday.some((b) => b.wd === wd) : wd === sw);
  }
  const months = (y - s.y) * 12 + (m - s.m);
  if (R.freq === 'MONTHLY') {
    if (months % R.interval !== 0) return false;
  } else if (R.freq === 'YEARLY') {
    if ((y - s.y) % R.interval !== 0) return false;
    if (!R.bymonth && m !== s.m) return false;
  } else return false;
  if (!R.bysetpos) return dayInMonth(R, s, y, m, d, wd);
  const days = [];
  for (let i = 1; i <= dim(y, m); i++) if (dayInMonth(R, s, y, m, i, new Date(Date.UTC(y, m - 1, i)).getUTCDay())) days.push(i);
  return R.bysetpos.some((p) => days[p > 0 ? p - 1 : days.length + p] === d);
}

// the starts (ms) of a series, up to `to`
function occurrences(ev, to) {
  const s = ev.start;
  if (!ev.rrule) return [at(s)];
  const R = rule(ev.rrule, s);
  if (!R.freq) return [at(s)];
  const out = []; let n = 0;
  for (let i = 0; i < 40000; i++) {
    const day = new Date(Date.UTC(s.y, s.m - 1, s.d + i));
    const [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
    const t = at(s, y, m, d);
    if (t > to || (R.until !== null && t > R.until)) break;
    if (i > 0 && !matches(R, s, y, m, d)) continue;
    n++;
    if (R.count && n > R.count) break;
    out.push(t);
  }
  return out;
}

function length(ev) {
  if (ev.end) return Math.max(0, at(ev.end) - at(ev.start));
  if (ev.duration !== null && ev.duration !== undefined) return Math.max(0, ev.duration);
  return ev.start.allDay ? DAY : 0;
}
// an all-day event blocks whole days in Israel, whatever DST does to their length
function span(ev, t, len) {
  if (!ev.start.allDay) return { start: t, end: t + len };
  const p = new Date(parts(t, HOME));
  const days = Math.max(1, Math.round(len / DAY));
  return { start: t, end: wallToUtc(HOME, p.getUTCFullYear(), p.getUTCMonth() + 1, p.getUTCDate() + days) };
}
const blocks = (ev) => ev.start && ev.status !== 'CANCELLED' && ev.transp !== 'TRANSPARENT' && ev.busy !== 'FREE';

// busy times [{start, end}] (ms) that overlap from..to, from the text of an .ics feed
export function busyFromIcs(text, from, to) {
  const events = parseEvents(text);
  const moved = new Map(); // uid -> starts of occurrences replaced or cancelled by their own VEVENT
  for (const ev of events) {
    if (!ev.recurrence || !ev.uid) continue;
    if (!moved.has(ev.uid)) moved.set(ev.uid, new Set());
    moved.get(ev.uid).add(at(ev.recurrence));
  }
  const out = [];
  for (const ev of events) {
    if (!blocks(ev)) continue;
    const len = length(ev);
    const skip = new Set(ev.exdates.map((w) => at(w)));
    const replaced = !ev.recurrence && ev.uid && moved.get(ev.uid);
    for (const t of occurrences(ev, to)) {
      if (skip.has(t) || (replaced && replaced.has(t))) continue;
      const b = span(ev, t, len);
      if (b.start < to && b.end > from) out.push(b);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
