// /booking?t=<token>: the client moves or cancels a call booked on the site (Roei, 6.12.2026).
// The link comes from the confirmation e-mail and the reminders of all four booking pages (/meet, home, /check,
// /compass); ?do=move opens the calendar at once, ?do=cancel the cancel question. The server is functions/api/booking.js
// (GET ?t= for the call, POST {manage, action} to move or cancel). /meet speaks to a woman, the others to one person, man or woman (Roei, 26.12).
(() => {
  const root = document.querySelector('[data-manage]');
  if (!root || !window.fetch || !window.Intl) return;
  const LIVE = ['romanoinvest.co.il', 'www.romanoinvest.co.il'].includes(location.hostname);
  const params = new URLSearchParams(location.search);
  // a branch preview uses the real server with ?live=1; otherwise it shows a made-up call and changes nothing
  const REAL = LIVE || (/\.romanoinvest-git\.pages\.dev$/.test(location.hostname) && params.get('live') === '1');
  const TZ = 'Asia/Jerusalem';
  const PHONE = '052-8089808';
  const WA = 'https://wa.me/972552316188';
  const DAYS_FIRST = 5;
  const DAYS_MORE = 3;
  const token = (params.get('t') || '').trim();
  const count = (label) => { if (!LIVE) return; try { navigator.sendBeacon('/api/count', 'booking:' + label); } catch (e) { /* optional */ } };

  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  };
  const fmt = (iso, o) => new Intl.DateTimeFormat('he-IL', { timeZone: TZ, ...o }).format(new Date(iso));
  const timeOf = (iso) => fmt(iso, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const whenText = (iso) => `${fmt(iso, { weekday: 'long' })} ${fmt(iso, { day: 'numeric', month: 'numeric' })} בשעה ${timeOf(iso)}`;

  // the two voices: /meet speaks to a woman, the other pages to one person, in wording that fits a man and a woman
  const VOICE = {
    f: { pick: 'בחרי מועד חדש', keep: 'השיחה נשארת במועד הנוכחי עד שתאשרי מועד חדש.', sure: 'לבטל את השיחה?', yes: 'כן, לבטל', no: 'לא, להשאיר', rebook: 'רוצה לקבוע מועד אחר?', other: 'לא מצאת שעה מתאימה?', write: 'כתבי לי בוואטסאפ', again: 'נסי שוב, או התקשרי:', limit: 'כדי לשנות שוב, כתבי לי בוואטסאפ או התקשרי:', mailed: 'אישור עם המועד החדש נשלח אלייך, ואדאג לתזכר אותך לפני השיחה.', cancelled: 'השעה התפנתה והתזכורות לא יישלחו. אישור הביטול נשלח למייל שלך.', taken: 'השעה הזו נתפסה הרגע. בחרי שעה אחרת.' },
    any: { pick: 'בחירת מועד חדש', keep: 'השיחה נשארת במועד הנוכחי עד לאישור מועד חדש.', sure: 'לבטל את השיחה?', yes: 'כן, לבטל', no: 'לא, להשאיר', rebook: 'רוצה לקבוע מועד אחר?', other: 'לא מצאת שעה מתאימה?', write: 'לכתוב לי בוואטסאפ', again: 'אפשר לנסות שוב, או להתקשר:', limit: 'כדי לשנות שוב, אפשר לכתוב לי בוואטסאפ או להתקשר:', mailed: 'אישור עם המועד החדש נשלח אליך, ואדאג לתזכר אותך לפני השיחה.', cancelled: 'השעה התפנתה והתזכורות לא יישלחו. אישור הביטול נשלח למייל שלך.', taken: 'השעה הזו נתפסה הרגע. אפשר לבחור שעה אחרת.' },
  };
  const st = { call: null, view: 'loading', slots: null, day: null, more: false, slot: null, busy: false, err: '' };
  const v = () => VOICE[st.call && !st.call.plural ? 'f' : 'any'];

  // a made-up call and made-up times for previews
  function demo() {
    const out = [];
    const t0 = Math.ceil((Date.now() + 3 * 3600000) / 3600000) * 3600000;
    for (let i = 0; i < 14 * 24 && out.length < 60; i++) {
      const t = t0 + i * 3600000;
      const hh = +fmt(t, { hour: 'numeric', hourCycle: 'h23' });
      const wd = new Date(t).getUTCDay();
      if (wd > 4 || hh < 9 || hh > 17 || hh === 13 || hh === 14 || (i * 7) % 5 === 0) continue;
      out.push(new Date(t).toISOString());
    }
    const form = ['meet', 'home', 'check', 'compass'].includes(params.get('form')) ? params.get('form') : 'home';
    return { call: { ok: true, status: 'booked', start: out[3], form, plural: form !== 'meet', first: form === 'meet' ? 'דנה' : 'יוסי', open: true, canMove: true, rebook: form === 'meet' ? '/meet' : '/#contact', preview: true }, slots: out.filter((s) => s !== out[3]) };
  }
  const DEMO = REAL ? null : demo();

  const api = (body) => (REAL
    ? fetch('/api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json().catch(() => ({ ok: false })))
    : new Promise((ok) => setTimeout(() => ok(body.action === 'cancel' ? { ok: true, status: 'cancelled' } : { ok: true, status: 'booked', start: body.slot }), 600)));

  function load() {
    if (!token && REAL) { st.view = 'gone'; return paint(); }
    const got = REAL
      ? fetch('/api/booking?t=' + encodeURIComponent(token), { headers: { Accept: 'application/json' } }).then((r) => r.json().catch(() => ({ ok: false })))
      : Promise.resolve(DEMO.call);
    got.then((j) => {
      if (!j || !j.ok) { st.view = 'gone'; count('gone'); return paint(); }
      st.call = j;
      count('open-' + j.form);
      if (j.status === 'cancelled') st.view = 'was-cancelled';
      else if (!j.open) st.view = 'past';
      else if (params.get('do') === 'move' && j.canMove) st.view = 'pick';
      else if (params.get('do') === 'cancel') st.view = 'cancel';
      else st.view = 'home';
      paint();
    }).catch(() => { st.view = 'error'; paint(); });
  }
  function loadSlots() {
    if (!REAL) { st.slots = DEMO.slots; return Promise.resolve(); }
    return fetch('/api/booking', { headers: { Accept: 'application/json' } })
      .then((r) => r.json().catch(() => ({})))
      .then((j) => { st.slots = j && j.ok && Array.isArray(j.slots) ? j.slots.filter((s) => s !== st.call.start) : 'error'; })
      .catch(() => { st.slots = 'error'; });
  }

  const focusIn = (sel) => { const el = root.querySelector(sel); if (el) { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); } };
  const go = (view) => { st.view = view; st.err = ''; paint(); focusIn('.hb-title'); };
  const contactLine = (lead) => h('p', { class: 'hb-note' }, lead + ' ', h('a', { class: 'link', href: WA, target: '_blank', rel: 'noopener', text: 'וואטסאפ' }), ' · ', h('a', { class: 'link', href: 'tel:0528089808', dir: 'ltr', text: PHONE }));
  const current = (label) => h('p', { class: 'hb-chosen' }, h('span', { text: label }), h('b', { text: whenText(st.call.start) }));
  const dry = () => (st.call && st.call.preview ? h('p', { class: 'hb-dry', text: 'תצוגה מקדימה: שום דבר לא נשלח ולא משתנה ביומן.' }) : null);

  function home() {
    const c = st.call;
    return h('div', { class: 'bm-card' },
      h('p', { class: 'hb-step' }, h('span', { text: `שלום ${c.first}` })),
      h('h1', { class: 'hb-title', text: 'השיחה שלנו' }),
      current('נקבעה ל: '),
      h('div', { class: 'hb-actions' },
        c.canMove ? h('button', { type: 'button', class: 'button', onclick: () => go('pick') }, 'לשנות מועד') : null,
        h('button', { type: 'button', class: 'button button-line', onclick: () => go('cancel') }, 'לבטל את השיחה')),
      c.canMove ? null : contactLine(v().limit),
      dry());
  }

  function pick() {
    if (st.slots === null) {
      loadSlots().then(() => { if (st.view === 'pick') paint(); });
      return h('p', { class: 'hb-loading', text: 'פותח את היומן שלי…' });
    }
    const back = h('button', { type: 'button', class: 'hb-link', onclick: () => { st.slot = null; go('home'); } }, 'חזרה');
    if (!Array.isArray(st.slots) || !st.slots.length) {
      return h('div', { class: 'bm-card' }, h('p', { class: 'hb-step' }, h('span', { text: 'מועד חדש' }), back),
        h('h1', { class: 'hb-title', text: Array.isArray(st.slots) ? 'השבועיים הקרובים ביומן שלי מלאים' : 'היומן לא נטען כרגע' }),
        current('השיחה נשארת ב: '),
        contactLine(v().other));
    }
    if (st.slot) return confirmMove();
    const days = new Map();
    st.slots.forEach((s) => { const k = fmt(s, { year: 'numeric', month: '2-digit', day: '2-digit' }); if (!days.has(k)) days.set(k, []); days.get(k).push(s); });
    const all = [...days].slice(0, DAYS_FIRST + DAYS_MORE);
    if (!st.day || !all.some(([k]) => k === st.day)) st.day = all[0][0];
    const times = h('div', { class: 'hb-times', role: 'group', 'aria-label': 'שעות פנויות' });
    const paintTimes = () => times.replaceChildren(...days.get(st.day).map((s) => h('button', { type: 'button', class: 'hb-time', 'aria-label': whenText(s), text: timeOf(s),
      onclick: () => { st.slot = s; paint(); focusIn('.hb-chosen b'); } })));
    const shown = st.more ? all : all.slice(0, DAYS_FIRST);
    const row = h('div', { class: 'hb-days', role: 'group', 'aria-label': 'ימים' },
      shown.map(([k, list]) => h('button', { type: 'button', class: 'hb-day', 'aria-pressed': String(k === st.day),
        onclick: (e) => { st.day = k; row.querySelectorAll('.hb-day:not(.hb-day-more)').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); paintTimes(); } },
      h('b', { text: fmt(list[0], { weekday: 'short' }) }), h('span', { text: fmt(list[0], { day: 'numeric', month: 'numeric' }) }))),
      !st.more && all.length > DAYS_FIRST ? h('button', { type: 'button', class: 'hb-day hb-day-more', onclick: () => { st.more = true; paint(); focusIn(`.hb-day:nth-child(${DAYS_FIRST + 1})`); } },
        h('span', { text: '+' }), h('b', { text: `עוד ${Math.min(DAYS_MORE, all.length - DAYS_FIRST)} ימים` })) : null);
    paintTimes();
    return h('div', { class: 'bm-card' },
      h('p', { class: 'hb-step' }, h('span', { text: 'מועד חדש' }), back),
      h('h1', { class: 'hb-title', text: v().pick }),
      current('כרגע נקבעה ל: '),
      row, times,
      h('p', { class: 'hb-note', text: 'השעות הפנויות ביומן שלי, לפי שעון ישראל.' }),
      contactLine(v().other));
  }

  function confirmMove() {
    const err = h('p', { class: 'hb-err', role: 'alert', hidden: !st.err, text: st.err });
    const submit = h('button', { type: 'button', class: 'button', disabled: st.busy || null }, st.busy ? 'מעביר ביומן…' : 'להעביר לשעה הזו');
    submit.addEventListener('click', () => {
      if (st.busy) return;
      st.busy = true; st.err = ''; paint();
      api({ manage: token, action: 'move', slot: st.slot }).then((j) => {
        st.busy = false;
        if (j && j.ok) { st.call = { ...st.call, start: j.start || st.slot }; st.slot = null; st.slots = null; return go('moved'); }
        const code = (j && j.error) || 'other';
        count('fail-' + (['taken', 'calendar', 'gone', 'past', 'limit', 'cancelled', 'rate'].includes(code) ? code : 'other'));
        if (code === 'taken') { st.err = v().taken; st.slot = null; st.slots = null; }
        else if (code === 'limit') st.err = 'המועד כבר שונה כמה פעמים. ' + v().limit + ' ' + PHONE;
        else if (code === 'past' || code === 'gone' || code === 'cancelled') { st.view = code === 'cancelled' ? 'was-cancelled' : code; }
        else st.err = 'השינוי לא עבר. ' + v().again + ' ' + PHONE;
        paint();
      }).catch(() => { st.busy = false; st.err = 'אין חיבור כרגע. אפשר לנסות שוב בעוד רגע.'; paint(); });
    });
    return h('div', { class: 'bm-card' },
      h('p', { class: 'hb-step' }, h('span', { text: 'מועד חדש' }), h('button', { type: 'button', class: 'hb-link', onclick: () => { st.slot = null; st.err = ''; paint(); focusIn('.hb-title'); } }, 'להחליף שעה')),
      h('h1', { class: 'hb-title', text: 'להעביר את השיחה?' }),
      h('p', { class: 'hb-chosen bm-was' }, h('span', { text: 'במקום: ' }), h('s', { text: whenText(st.call.start) })),
      h('p', { class: 'hb-chosen' }, h('span', { text: 'המועד החדש: ' }), h('b', { text: whenText(st.slot) })),
      err,
      h('div', { class: 'hb-actions' }, submit),
      h('p', { class: 'hb-note', text: v().keep }),
      dry());
  }

  function cancel() {
    const err = h('p', { class: 'hb-err', role: 'alert', hidden: !st.err, text: st.err });
    const yes = h('button', { type: 'button', class: 'button', disabled: st.busy || null }, st.busy ? 'מבטל…' : v().yes);
    yes.addEventListener('click', () => {
      if (st.busy) return;
      st.busy = true; st.err = ''; paint();
      api({ manage: token, action: 'cancel' }).then((j) => {
        st.busy = false;
        if (j && j.ok) return go('cancelled');
        const code = (j && j.error) || 'other';
        count('fail-' + (['gone', 'past', 'cancelled', 'rate'].includes(code) ? code : 'other'));
        if (code === 'cancelled') st.view = 'was-cancelled';
        else if (code === 'past' || code === 'gone') st.view = code;
        else st.err = 'הביטול לא עבר. ' + v().again + ' ' + PHONE;
        paint();
      }).catch(() => { st.busy = false; st.err = 'אין חיבור כרגע. אפשר לנסות שוב בעוד רגע.'; paint(); });
    });
    return h('div', { class: 'bm-card' },
      h('p', { class: 'hb-step' }, h('span', { text: `שלום ${st.call.first}` })),
      h('h1', { class: 'hb-title', text: v().sure }),
      current('השיחה: '),
      err,
      h('div', { class: 'hb-actions' }, yes,
        h('button', { type: 'button', class: 'button button-line', onclick: () => go('home') }, v().no)),
      st.call.canMove ? h('p', { class: 'hb-note' }, 'רק השעה לא מתאימה? ', h('button', { type: 'button', class: 'hb-link bm-gold', onclick: () => go('pick') }, 'לשנות מועד')) : null,
      dry());
  }

  function addToCalendar(start) {
    const s = Date.parse(start);
    const z = (t) => new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const title = 'שיחה עם רועי רומנו, מתכנן פיננסי';
    const info = `השיחה תגיע מהמספר ${PHONE}.`;
    const gcal = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${z(s)}/${z(s + 1800000)}&details=${encodeURIComponent(info)}`;
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//booking//HE', 'BEGIN:VEVENT', `UID:moved-${s}@romanoinvest.co.il`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(s)}`, `DTEND:${z(s + 1800000)}`, `SUMMARY:${title.replace(',', '\\,')}`, `DESCRIPTION:${info}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    return h('div', { class: 'hb-actions' },
      h('a', { class: 'button', href: gcal, target: '_blank', rel: 'noopener', text: 'עדכון ביומן Google' }),
      h('a', { class: 'button button-line', href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: 'שיחה-עם-רועי.ics', text: 'עדכון ב-Outlook או באייפון' }));
  }

  function moved() {
    return h('div', { class: 'bm-card' },
      h('h1', { class: 'hb-title', text: 'השיחה הועברה.' }),
      h('p', { class: 'hb-when', text: whenText(st.call.start) }),
      h('p', { text: v().mailed }),
      addToCalendar(st.call.start),
      dry());
  }
  function cancelled() {
    return h('div', { class: 'bm-card' },
      h('h1', { class: 'hb-title', text: 'השיחה בוטלה.' }),
      h('p', { text: v().cancelled }),
      h('p', { class: 'bm-rebook' }, v().rebook + ' '),
      h('div', { class: 'hb-actions' }, h('a', { class: 'button', href: st.call.rebook || '/', text: 'לבחירת מועד חדש' })),
      dry());
  }
  function note(title, text, withRebook) {
    return h('div', { class: 'bm-card' },
      h('h1', { class: 'hb-title', text: title }),
      text ? h('p', { text }) : null,
      withRebook && st.call ? h('div', { class: 'hb-actions' }, h('a', { class: 'button', href: st.call.rebook || '/', text: 'לבחירת מועד חדש' })) : null,
      contactLine('אפשר גם לדבר איתי ישירות:'));
  }

  function paint() {
    const view = {
      loading: () => h('p', { class: 'hb-loading', text: 'טוען את פרטי השיחה…' }),
      home, pick, cancel, moved, cancelled,
      'was-cancelled': () => note('השיחה הזו כבר בוטלה.', '', true),
      past: () => note('מועד השיחה כבר עבר.', 'אפשר לשנות או לבטל רק לפני מועד השיחה.', false),
      gone: () => note('הקישור הזה לא פעיל.', 'אולי השיחה כבר עברה, או שהקישור לא הועתק במלואו.', false),
      error: () => note('אין חיבור כרגע.', 'כדאי לרענן את העמוד בעוד רגע.', false),
    }[st.view];
    root.replaceChildren(view());
  }

  paint();
  load();
})();
