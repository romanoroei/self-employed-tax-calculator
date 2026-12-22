// /financial-check: the interface. It draws what engine.mjs decides and holds no rules of its own.
// The answers stay in this tab (sessionStorage) until the visitor chooses to send the form. Text is always set
// with textContent, never as HTML, so nothing typed, stored or passed in the link can inject markup.
import * as E from './engine.mjs';

const { TEXTS, SITE_TEXTS, CONSENT, CONFIG: cfg } = E;
// the site's own questionnaire (/check) sets data-flow="site" on its root: no intro, its own routes, a short end
const root = document.getElementById('fcheck');
if (root) start();

function start() {
  const screens = Object.fromEntries(['intro', 'run', 'result', 'done'].map((k) => [k, root.querySelector(`[data-screen="${k}"]`)]));
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('a11y-still');
  const live = cfg.productionHosts.includes(location.hostname);
  const flow = root.dataset.flow === 'site' ? 'site' : undefined;
  const SITE = flow === 'site';
  const entry = E.entryOf(flow);

  // ---------- small DOM helper ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v === null || v === undefined) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
    return el;
  }

  // ---------- this tab only ----------
  const session = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode: nothing kept */ } },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) { /* nothing to clear */ } },
  };
  const KEY = cfg.storageKey + (SITE ? '-site' : '');
  const SRC = cfg.storageKey + (SITE ? '-site' : '') + '-src';
  const ENTRY_KEY = cfg.storageKey + '-entry'; // set while a route opened from the home page is on screen
  const SENT = cfg.storageKey + '-sent';

  // ---------- where the visitor came from: kept with the answers, sent only with the form ----------
  const params = new URLSearchParams(location.search);
  let source = null;
  try { source = JSON.parse(session.get(SRC) || 'null'); } catch (e) { source = null; }
  if (['ref', 'utm_source', 'utm_medium', 'utm_campaign'].some((k) => params.get(k)) || !source) {
    let referrer = '';
    try { const r = document.referrer && new URL(document.referrer); referrer = r && r.hostname !== location.hostname ? r.origin : ''; } catch (e) { referrer = ''; }
    source = E.cleanSource({ ref: params.get('ref'), utm_source: params.get('utm_source'), utm_medium: params.get('utm_medium'), utm_campaign: params.get('utm_campaign'), referrer });
    session.set(SRC, JSON.stringify(source));
  }
  const ref = SITE ? 'site' : E.refLabel(source.ref); // the site questionnaire is counted on its own

  // ---------- anonymous totals: a label only, each at most once per page load, live site only ----------
  const counted = new Set();
  const count = (label) => {
    if (!live || counted.has(label)) return;
    counted.add(label);
    try { navigator.sendBeacon(cfg.countUrl, label); } catch (e) { /* counting is optional */ }
  };
  count(`fc:view-${ref}`);
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-fc-site]');
    if (a) count(`fc:site-${a.dataset.fcSite}`);
  });

  let state = null;
  let current = null; // the question on screen, for the "where did the visit end" count
  const save = () => session.set(KEY, JSON.stringify(state));
  const show = (name) => { for (const [k, el] of Object.entries(screens)) el.hidden = k !== name; };
  function scrollToTop(el) {
    const bar = document.querySelector('.topbar');
    const y = el.getBoundingClientRect().top + window.scrollY - (bar ? bar.getBoundingClientRect().height : 0) - 12;
    if (window.scrollY > y || y - window.scrollY > window.innerHeight * 0.35) window.scrollTo({ top: Math.max(0, y), behavior: still() ? 'instant' : 'smooth' });
  }
  // a visit that ends on a question: counted once per question, so the drop-off point shows in the totals
  const leave = () => { if (document.visibilityState === 'hidden' && current && !screens.run.hidden) count(`fc:exit-${current}`); };
  document.addEventListener('visibilitychange', leave);
  window.addEventListener('pagehide', () => { if (current && !screens.run.hidden) count(`fc:exit-${current}`); });

  // ---------- intro ----------
  const seasonBox = screens.intro.querySelector('[data-season]');
  if (E.inSeason(new Date())) { seasonBox.textContent = TEXTS.season; seasonBox.hidden = false; }
  screens.intro.querySelector('[data-start]').addEventListener('click', () => begin());
  function begin() {
    state = E.newState(new Date(), flow);
    session.del(SENT);
    session.del(ENTRY_KEY);
    count(`fc:start-${ref}`);
    render(true);
  }

  // ---------- the question screen ----------
  const progress = screens.run.querySelector('[data-progress]');
  const qBox = screens.run.querySelector('[data-question]');
  const answersBox = screens.run.querySelector('[data-answers]');
  const answersUl = screens.run.querySelector('[data-answers-list]');

  function render(focus) {
    save();
    let v = E.view(state);
    if (!v.question) { current = null; renderResult(); return; }
    show('run');
    const q = v.question;
    current = q.id;

    // opened from the home page with the need already chosen: that choice is not counted as a question
    const skip = session.get(ENTRY_KEY) && state.history.length && state.history[0].q === entry ? 1 : 0;
    v = { ...v, index: v.index - skip, total: v.total - skip };
    const pct = Math.round(((v.index - 1) / v.total) * 100);
    const bar = h('i', {});
    progress.replaceChildren(
      h('div', { class: 'fc-bar', role: 'progressbar', 'aria-label': 'התקדמות בשאלון', 'aria-valuemin': '0', 'aria-valuemax': String(v.total), 'aria-valuenow': String(v.index - 1), 'aria-valuetext': `שאלה ${v.index} מתוך ${v.total}` }, bar),
      h('p', { class: 'fc-progress-label' }, h('span', {}, 'שאלה ', h('strong', { text: `${v.index} מתוך ${v.total}` })), h('span', { text: v.index > 1 ? 'אפשר לחזור ולשנות כל תשובה' : '' })));
    requestAnimationFrame(() => { bar.style.width = `${pct}%`; });

    const name = `q-${q.id}`;
    const error = h('p', { class: 'cp-error', id: 'fc-error', role: 'alert' });
    const helpEl = q.help ? h('p', { class: 'cp-help', id: 'fc-help', text: q.help }) : null;
    const heading = h('h2', { id: 'fc-qtitle', tabindex: '-1', text: q.text });
    const fieldset = h('fieldset', { class: 'cp-opts', 'aria-labelledby': 'fc-qtitle', 'aria-describedby': [helpEl ? 'fc-help' : '', 'fc-error'].filter(Boolean).join(' ') },
      q.options.map((o, i) => h('label', { class: 'cp-opt cp-opt-radio', for: `${name}-${i}` },
        h('input', { type: 'radio', name, value: o.id, id: `${name}-${i}`, checked: q.selected === o.id }),
        h('span', { class: 'cp-mark', 'aria-hidden': 'true' }),
        h('span', { class: 'cp-opt-text' }, h('span', { text: o.label })))));
    const inputs = [...fieldset.querySelectorAll('input')];
    const go = () => {
      const on = inputs.find((i) => i.checked);
      if (!on) { error.textContent = 'בחר/י תשובה כדי להמשיך.'; inputs[0].focus(); return; }
      advance(q.id, on.value);
    };
    // a choice made with a pointer moves on by itself; the keyboard keeps the explicit button
    fieldset.addEventListener('click', (e) => {
      const label = e.target.closest('label');
      if (!label || e.detail === 0) return;
      const input = label.querySelector('input');
      input.checked = true;
      error.textContent = '';
      setTimeout(() => { if (input.checked && current === q.id && !screens.run.hidden) go(); }, still() ? 0 : 220);
    });
    fieldset.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); go(); } });
    const nav = h('div', { class: 'cp-nav' },
      h('button', { type: 'button', class: 'cp-link-btn', hidden: !v.canBack, onclick: () => { state = E.back(state); render(true); } }, 'חזרה'),
      h('button', { type: 'button', class: 'button button-ink cp-next', onclick: go }, 'המשך'));

    qBox.replaceChildren(heading, helpEl || '', fieldset, error, nav);
    if (!still()) { qBox.classList.remove('is-entering'); void qBox.offsetWidth; qBox.classList.add('is-entering'); }

    const list = E.answersList(state);
    answersBox.hidden = !list.length;
    answersUl.replaceChildren(...list.map(answerItem));
    if (focus) { scrollToTop(screens.run); heading.focus({ preventScroll: true }); }
  }

  function answerItem(a) {
    return h('li', {}, h('span', {}, h('b', { text: `${a.label}: ` }), a.answer),
      h('button', { type: 'button', class: 'cp-link-btn', 'aria-label': `שינוי התשובה: ${a.label}`, onclick: () => { state = E.editFrom(state, a.q); count('fc:edit'); render(true); } }, 'שינוי'));
  }

  function advance(qid, optionId) {
    const first = qid === entry && !state.history.some((x) => x.q === entry);
    state = E.answer(state, qid, optionId);
    if (first) count(`fc:route-${optionId}`);
    render(true);
  }

  // ---------- the result ----------
  function renderResult() {
    const res = E.result(state);
    if (!res) { show('intro'); return; }
    show('result');
    count(`fc:result-${res.track}`);
    const box = screens.result;

    const head = h('header', { class: 'tile tile-ink cp-res-head' },
      h('small', { class: 'fc-res-topic', text: `${TEXTS.resultPrefix}: ${res.title}` }),
      h('h2', { id: 'fc-result-title', tabindex: '-1', text: TEXTS.resultTitle }),
      h('p', { text: TEXTS.resultLead(res.insights.length) }));
    // the first finding in the gold tile (with its figure when it has one), the others as numbered tiles
    const [first, ...rest] = res.insights;
    const primary = h('section', { class: 'tile tile-gold cp-res-primary fc-lead', 'aria-labelledby': 'fc-ins-1' },
      h('small', { class: 'fc-tag', text: `1 · ${first.tag}` }),
      first.figure && first.figure.rows ? h('figure', { class: 'fc-bars' },
        h('ul', {}, first.figure.rows.map((r) => h('li', { style: `--w:${Math.max(4, Math.round(r.share * 100))}%` }, h('span', { text: r.label }), h('b', { text: r.value }), h('i', { 'aria-hidden': 'true' })))),
        h('figcaption', { text: first.figure.caption }))
        : first.figure ? h('p', { class: 'fc-figure' }, h('b', { text: first.figure.value }), h('span', { text: first.figure.caption })) : null,
      h('h3', { id: 'fc-ins-1', text: first.title }),
      h('p', { text: first.text }));
    const others = rest.length ? h('div', { class: 'fc-insights' }, rest.map((x, i) => h('section', { class: 'fc-ins', 'aria-labelledby': `fc-ins-${i + 2}` },
      h('small', { class: 'fc-tag', text: `${i + 2} · ${x.tag}` }),
      h('h3', { id: `fc-ins-${i + 2}`, text: x.title }),
      h('p', { text: x.text })))) : null;
    const steps = res.steps.length ? h('section', { class: 'fc-steps', 'aria-labelledby': 'fc-steps-title' },
      h('h3', { id: 'fc-steps-title', text: TEXTS.stepsTitle }),
      h('ol', {}, res.steps.map((s) => h('li', {},
        h('span', { text: s.text }),
        h('a', { class: 'link', href: s.href, target: '_blank', rel: 'noopener', onclick: () => count(`fc:step-${s.id}`) }, `${s.label} ←`, h('span', { class: 'visually-hidden', text: ' (נפתח בלשונית חדשה)' })))))) : null;
    const disclaimer = h('p', { class: 'cp-disclaimer' }, TEXTS.resultDisclaimer, ' כסוכן פנסיוני רועי רומנו עשוי לקבל עמלות מגופים מוסדיים, הפרטים ב', h('a', { class: 'link', href: '/disclosure', target: '_blank', rel: 'noopener', text: 'גילוי הנאות' }), '.');
    const mine = h('details', { class: 'cp-mine' }, h('summary', { text: 'התשובות שלך (אפשר לשנות כל אחת)' }), h('ul', {}, E.answersList(state).map(answerItem)));
    const tools = h('p', { class: 'fc-tools' },
      h('button', { type: 'button', class: 'cp-link-btn', onclick: () => { count('fc:restart'); session.del(KEY); begin(); } }, 'להתחיל מחדש'),
      h('a', { class: 'link', href: cfg.siteUrl, target: '_blank', rel: 'noopener', 'data-fc-site': 'result' }, 'רוצה להכיר את רועי רומנו קודם? ←', h('span', { class: 'visually-hidden', text: ' (נפתח בלשונית חדשה)' })));

    // the site questionnaire ends on the call and what can be done alone, nothing more (Roei)
    // the campaign result puts the call right after the findings, before the do-it-yourself steps (Roei, 2026-12-01)
    // the site questionnaire books the call straight into Roei's calendar (Roei, 5.12); the form stays as the fallback
    // the site questionnaire shows the do-it-yourself steps only once the call is booked, or a personal time requested (Roei, 5.12)
    if (SITE && steps) {
      steps.querySelector('h3').textContent = 'עד השיחה, אפשר כבר להתחיל:';
      steps.hidden = session.get(SENT) !== state.sessionId;
    }
    box.replaceChildren(...(SITE ? [...buildBooking(res), steps] : [head, primary, others, buildForm(res), steps, disclaimer, mine, tools]).filter(Boolean));
    if (!still()) { box.classList.remove('is-entering'); void box.offsetWidth; box.classList.add('is-entering'); }
    scrollToTop(box);
    (SITE ? box.querySelector('#fc-form-title') : head.querySelector('h2'))?.focus({ preventScroll: true });
  }

  // ---------- the form: our own function, which checks everything again and sends it by e-mail and to Sheets ----------
  function buildForm(res) {
    const tile = h('section', { class: 'fc-form-tile', id: 'fc-form', 'aria-labelledby': 'fc-form-title' });
    if (session.get(SENT) === state.sessionId) {
      tile.append(h('div', { class: 'coupon-form' }, h('h3', { id: 'fc-form-title', text: TEXTS.successTitle }), h('p', { class: 'fc-sent-note', text: 'הפרטים מהבדיקה הזו כבר נשלחו לרועי.' })));
      return tile;
    }
    const status = h('p', { class: 'form-status', id: 'fc-form-status', role: 'status' });
    const dry = h('div', { class: 'cp-dry', hidden: true });
    const button = h('button', { type: 'submit', class: 'button' }, TEXTS.formButton);
    const errors = {};
    const field = (key, label, input, optional) => {
      errors[key] = h('span', { class: 'fc-field-error', id: `fc-err-${key}` });
      input.setAttribute('aria-describedby', `fc-err-${key}`);
      return h('label', { class: 'cp-field' }, h('span', {}, label, optional ? h('small', { text: ' (לא חובה)' }) : null), input, errors[key]);
    };
    const name = h('input', { name: 'name', required: true, autocomplete: 'name', maxlength: '60' });
    const phone = h('input', { name: 'phone', required: true, type: 'tel', inputmode: 'tel', autocomplete: 'tel', maxlength: '20', dir: 'ltr' });
    const email = h('input', { name: 'email', type: 'email', autocomplete: 'email', maxlength: '100', dir: 'ltr' });
    const consent = h('input', { type: 'checkbox', name: 'consent', required: true, 'aria-describedby': 'fc-err-consent' });
    const marketing = h('input', { type: 'checkbox', name: 'marketing' });
    errors.consent = h('span', { class: 'fc-field-error', id: 'fc-err-consent' });
    // a field people never see; a bot that fills it is dropped quietly by the server
    const hp = h('div', { class: 'fc-hp', 'aria-hidden': 'true' }, h('label', {}, 'אתר', h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })));
    const preview = h('ul', {}, E.answersList(state).map((a) => h('li', { text: `${a.question} ${a.answer}` })));
    const form = h('form', { class: 'coupon-form', novalidate: true },
      h('h3', { id: 'fc-form-title', tabindex: '-1', text: SITE ? SITE_TEXTS.formTitle : TEXTS.formTitle }),
      h('ul', { class: 'fc-calls' }, res.calls.map((c) => h('li', { text: c }))),
      h('div', { class: 'fc-form-row' },
        field('name', 'שם מלא', name),
        field('phone', 'טלפון נייד', phone),
        field('email', 'דוא"ל', email, true)),
      hp,
      h('details', { class: 'cp-sent' }, h('summary', { text: 'מה יישלח לרועי יחד עם הפרטים?' }),
        h('p', { text: 'השאלות שנשאלת והתשובות שבחרת, כדי שרועי יגיע לשיחה מוכן, ואם הגעת מקישור של שיתוף פעולה גם מקור הקישור:' }), preview),
      h('label', { class: 'coupon-consent' }, consent, h('span', {}, CONSENT.text.replace('בהתאם למדיניות הפרטיות.', 'בהתאם ל'), h('a', { class: 'link', href: '/privacy', target: '_blank', rel: 'noopener', text: 'מדיניות הפרטיות' }), '.')),
      errors.consent,
      h('label', { class: 'coupon-consent' }, marketing, h('span', { text: CONSENT.marketing })),
      button, status, dry);

    let opened = false;
    const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
      if (!opened && entries.some((e) => e.isIntersecting)) { opened = true; count('fc:form'); io.disconnect(); }
    }) : null;
    if (io) io.observe(form); else count('fc:form');

    const showErrors = (errs) => {
      for (const [k, el] of Object.entries(errors)) el.textContent = errs[k] || '';
      for (const [k, input] of [['name', name], ['phone', phone], ['email', email]]) input.setAttribute('aria-invalid', errs[k] ? 'true' : 'false');
      const firstBad = ['name', 'phone', 'email', 'consent'].find((k) => errs[k]);
      if (firstBad) ({ name, phone, email, consent })[firstBad].focus();
      return !firstBad;
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (button.disabled) return;
      const check = E.checkContact({ name: name.value, phone: phone.value, email: email.value });
      const errs = { ...check.errors };
      if (!consent.checked) errs.consent = 'כדי שרועי יוכל לחזור אליך, יש לאשר יצירת קשר.';
      if (!showErrors(errs)) return;
      const payload = {
        sessionId: state.sessionId,
        answers: state.history.map((x) => ({ q: x.q, o: x.o })),
        contact: check.clean,
        consent: { contact: true, marketing: marketing.checked, version: CONSENT.version },
        source,
        ...(SITE ? { flow: 'site' } : {}),
        website: form.elements.website.value,
      };
      status.className = 'form-status';
      status.textContent = '';
      // previews and local copies never send: they show the message Roei would get
      if (!live) {
        const msg = E.leadMessage(state, check.clean, source, payload.consent);
        dry.hidden = false;
        dry.replaceChildren(h('strong', { text: 'תצוגה מקדימה: שום דבר לא נשלח.' }), h('span', { text: `כך ייראה המייל שיגיע לרועי באתר החי. נושא: ${msg.subject}` }), h('pre', { text: msg.text }));
        status.className = 'form-status success';
        status.textContent = 'בדיקה בלבד: הטופס תקין ולא נשלח.';
        return;
      }
      button.disabled = true;
      button.textContent = 'שולח...';
      try {
        const r = await fetch(cfg.leadUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const body = await r.json().catch(() => ({}));
        if (r.ok && body.ok) {
          count(`fc:sent-${ref}`);
          session.set(SENT, state.sessionId);
          session.del(KEY);
          renderDone();
          return;
        }
        count('fc:fail');
        if (r.status === 400 && body.error === 'contact') { showErrors(Object.fromEntries((body.fields || []).map((k) => [k, 'נא לבדוק את השדה']))); }
        status.className = 'form-status error';
        status.textContent = r.status === 429
          ? 'נשלחו כבר כמה פניות מהחיבור הזה בשעה האחרונה. אפשר להתקשר ישירות: ' + cfg.phone + '.'
          : 'אירעה שגיאה בשליחה, והפרטים לא נשלחו. אפשר לנסות שוב, או להתקשר ישירות: ' + cfg.phone + '.';
      } catch (err) {
        count('fc:fail');
        status.className = 'form-status error';
        status.textContent = 'אין חיבור כרגע, והפרטים לא נשלחו. אפשר לנסות שוב, או להתקשר ישירות: ' + cfg.phone + '.';
      } finally {
        button.disabled = false;
        button.textContent = TEXTS.formButton;
      }
    });
    tile.append(form);
    return tile;
  }

  // ---------- the site questionnaire: a call booked straight into Roei's calendar ----------
  // The same calendar and function as the home page, /meet and the compass (functions/api/booking.js, form:'check').
  // Nothing is asked again: the answers go with the booking, and only the name, phone and e-mail are added.
  // A day and a time (five days, three more on request), then the details; the picker and the details share one
  // height, so the card does not jump. The old form is the fallback: when the calendar is off, failed or full, and
  // for "no time fits" (with a way back to the calendar).
  function buildBooking(res) {
    if (session.get(SENT) === state.sessionId) return [buildForm(res)];
    const REAL = live || (/\.romanoinvest-git\.pages\.dev$/.test(location.hostname) && params.get('live') === '1');
    const TZ = 'Asia/Jerusalem';
    const DAYS_FIRST = 5;
    const DAYS_MORE = 3;
    const fmt = (iso, o) => new Intl.DateTimeFormat('he-IL', { timeZone: TZ, ...o }).format(new Date(iso));
    const timeOf = (iso) => fmt(iso, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const whenText = (iso) => `${fmt(iso, { weekday: 'long' })} ${fmt(iso, { day: 'numeric', month: 'numeric' })} בשעה ${timeOf(iso)}`;
    const st = { slots: null, day: null, more: false, slot: null, booked: null, request: false };

    const formTile = buildForm(res);
    formTile.hidden = true;
    const stage = h('div', { class: 'hb-stage', 'aria-live': 'polite' });
    const tile = h('section', { class: 'fc-form-tile fc-book', id: 'fc-book', 'aria-labelledby': 'fc-form-title' },
      h('div', { class: 'coupon-form' },
        h('h3', { id: 'fc-form-title', tabindex: '-1', text: SITE_TEXTS.formTitle }),
        h('ul', { class: 'fc-calls' }, res.calls.map((c) => h('li', { text: c }))),
        stage));
    const focusIn = (sel) => { const el = stage.querySelector(sel); if (el) { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); } };

    // "no time fits", or the calendar is off, failed or full: the old form, with a way back when there are times
    const back = h('button', { type: 'button', class: 'hb-link hb-back-cal', onclick: () => { formTile.hidden = true; tile.hidden = false; scrollToTop(tile); focusIn('.hb-title'); } }, 'חזרה ליומן');
    const formEl = formTile.querySelector('form');
    if (formEl) formEl.prepend(back);
    function openForm(fromCalendar) {
      back.hidden = !fromCalendar;
      tile.hidden = true;
      formTile.hidden = false;
      scrollToTop(formTile);
      const first = formTile.querySelector('input:not([type="hidden"]):not([tabindex="-1"])');
      if (first) first.focus({ preventScroll: true });
    }

    function loadSlots() {
      if (!REAL) {
        const out = [];
        const t0 = Math.ceil((Date.now() + 3 * 3600000) / 3600000) * 3600000;
        for (let i = 0; i < 14 * 24 && out.length < 60; i++) {
          const t = t0 + i * 3600000;
          const hh = +fmt(t, { hour: 'numeric', hourCycle: 'h23' });
          const wd = new Date(t).getUTCDay();
          if (wd > 4 || hh < 9 || hh > 17 || hh === 13 || hh === 14 || (i * 7) % 5 === 0) continue; // HOURS in booking.js, with a few holes
          out.push(new Date(t).toISOString());
        }
        st.slots = out;
        return Promise.resolve();
      }
      return fetch('/api/booking', { headers: { Accept: 'application/json' } })
        .then((r) => r.json().catch(() => ({})))
        .then((j) => { st.slots = j && j.ok && Array.isArray(j.slots) ? j.slots : j && j.reason === 'off' ? 'off' : 'error'; })
        .catch(() => { st.slots = 'error'; });
    }

    function picker() {
      const days = new Map();
      st.slots.forEach((s) => { const k = fmt(s, { year: 'numeric', month: '2-digit', day: '2-digit' }); if (!days.has(k)) days.set(k, []); days.get(k).push(s); });
      const all = [...days].slice(0, DAYS_FIRST + DAYS_MORE);
      if (!st.day || !all.some(([k]) => k === st.day)) st.day = all[0][0];
      if (all.findIndex(([k]) => k === st.day) >= DAYS_FIRST) st.more = true;
      const times = h('div', { class: 'hb-times', role: 'group', 'aria-label': 'שעות פנויות' });
      const paintTimes = () => times.replaceChildren(...days.get(st.day).map((s) => h('button', { type: 'button', class: 'hb-time', 'aria-label': whenText(s), text: timeOf(s),
        onclick: () => { st.slot = s; count('fc:slot'); paint(); focusIn('.hb-chosen b'); } })));
      const shown = st.more ? all : all.slice(0, DAYS_FIRST);
      const row = h('div', { class: 'hb-days', role: 'group', 'aria-label': 'ימים' },
        shown.map(([k, list]) => h('button', { type: 'button', class: 'hb-day', 'aria-pressed': String(k === st.day),
          onclick: (e) => { st.day = k; row.querySelectorAll('.hb-day:not(.hb-day-more)').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); count('fc:day'); paintTimes(); } },
        h('b', { text: fmt(list[0], { weekday: 'short' }) }), h('span', { text: fmt(list[0], { day: 'numeric', month: 'numeric' }) }))),
        !st.more && all.length > DAYS_FIRST ? h('button', { type: 'button', class: 'hb-day hb-day-more', onclick: () => { st.more = true; count('fc:days-more'); paint(); focusIn(`.hb-day:nth-child(${DAYS_FIRST + 1})`); } },
          h('span', { text: '+' }), h('b', { text: `עוד ${Math.min(DAYS_MORE, all.length - DAYS_FIRST)} ימים` })) : null);
      paintTimes();
      return h('div', { class: 'hb-cal' },
        h('h4', { class: 'hb-title', text: 'בחרו מועד לשיחת התאמה' }),
        row, times,
        h('p', { class: 'hb-note', text: 'השעות הפנויות ביומן שלי, לפי שעון ישראל. שיחת טלפון של חצי שעה.' }),
        h('p', { class: 'hb-nofit' }, 'לא מצאתם שעה? ',
          h('button', { type: 'button', class: 'hb-link', onclick: () => { count('fc:nofit'); if (!window.bookingRequest) { openForm(true); return; } st.request = true; paint(); focusIn('.br-title'); } }, 'כתבו לי ונתאם אישית')));
    }

    // "no time fits": the short form of js/booking-request.js inside the card; Roei gets the questionnaire's answers (Roei, 5.12)
    function request() {
      const utm = {};
      ['utm_source', 'utm_medium', 'utm_campaign'].forEach((k) => { if (source[k]) utm[k] = source[k]; });
      return window.bookingRequest({
        voice: 'pl', real: REAL, title: 'h4',
        payload: () => ({ form: 'check', sessionId: state.sessionId, answers: state.history.map((x) => ({ q: x.q, o: x.o })), ...utm }),
        count: (label) => { count('fc:' + label); if (label === 'request-sent') { st.sent = true; stage.style.minHeight = ''; const sb = screens.result.querySelector('.fc-steps'); if (sb) sb.hidden = false; } if (label === 'request-sent' && live && window.dataLayer) (function () { window.dataLayer.push(arguments); })('event', 'generate_lead', { lead_source: 'check_request' }); },
        onBack: () => { st.request = false; paint(); focusIn('.hb-title'); },
      });
    }

    function details() {
      const err = h('p', { class: 'hb-err', role: 'alert', hidden: true });
      const field = (name, label, type, auto, opt) => h('label', { class: 'hb-field' }, h('span', { class: 'visually-hidden', text: label }),
        h('input', { name, type, placeholder: label, autocomplete: auto, required: !opt, maxlength: name === 'note' ? '400' : type === 'tel' ? '20' : '100', dir: type === 'tel' || type === 'email' ? 'ltr' : null, inputmode: type === 'tel' ? 'tel' : null }));
      // as in the home booking (Roei, 14.12): the button carries the time, one box for the half hour and the consent
      const cta = `כן, נדבר ב${fmt(st.slot, { weekday: 'long' })} ב-${timeOf(st.slot)}`;
      const submit = h('button', { type: 'submit', class: 'button' }, cta);
      const preview = h('ul', {}, E.answersList(state).map((a) => h('li', { text: `${a.question} ${a.answer}` })));
      const f = h('form', { class: 'hb-form hb-form-home', novalidate: true },
        h('p', { class: 'hb-chosen' }, h('span', { text: 'השיחה שלנו: ' }), h('b', { text: whenText(st.slot) }),
          h('button', { type: 'button', class: 'hb-link', onclick: () => { st.slot = null; st.slots = null; paint(); focusIn('.hb-title'); } }, 'להחליף שעה')),
        field('name', 'שם מלא', 'text', 'name'),
        h('div', { class: 'hb-pair' }, field('phone', 'טלפון לשיחה', 'tel', 'tel'), field('email', 'אימייל לאישור ולתזכורות', 'email', 'email')),
        field('note', 'משהו שחשוב שאדע? (לא חובה)', 'text', 'off', true),
        h('details', { class: 'cp-sent' }, h('summary', { text: 'מה יגיע אליי יחד עם הפרטים?' }),
          h('p', { text: 'התשובות שלכם בשאלון, כדי שאגיע לשיחה מוכן:' }), preview),
        h('label', { class: 'coupon-consent' }, h('input', { type: 'checkbox', name: 'consent' }),
          h('span', {}, h('b', { text: 'אני מפנה חצי שעה שקטה לשיחה' }), ' ומאשר/ת שרועי רומנו יתקשר אליי בשעה שבחרתי, ושיכתבו לי ב־WhatsApp לתיאום השיחה ולהכנה אליה, ושהתשובות שלי בשאלון יישלחו אליו. קראתי את ', h('a', { class: 'link', href: '/privacy', target: '_blank', rel: 'noopener', text: 'מדיניות הפרטיות' }), ' ואת ', h('a', { class: 'link', href: '/disclosure', target: '_blank', rel: 'noopener', text: 'הגילוי הנאות' }), '.')),
        h('label', { class: 'coupon-consent' }, h('input', { type: 'checkbox', name: 'marketing' }), h('span', { text: CONSENT.marketing })),
        h('div', { class: 'fc-hp', 'aria-hidden': 'true' }, h('label', {}, 'אתר', h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' }))),
        err, submit);
      if (window.rememberContact) window.rememberContact(f);
      if (REAL && window.humanCheck) window.humanCheck(f);
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        if (submit.disabled) return;
        const el = f.elements;
        const name = el.name.value.trim(); const phone = el.phone.value.trim(); const email = el.email.value.trim();
        const digits = phone.replace(/\D/g, '');
        const bad = (name.match(/\p{L}/gu) || []).length < 2 ? ['name', 'כתבו שם מלא, כדי שאדע למי אני מתקשר.']
          : !/^\+?[0-9\s\-()]{9,20}$/.test(phone) || digits.length < 9 || digits.length > 15 ? ['phone', 'מספר הטלפון לא תקין.']
            : !/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(email) ? ['email', 'לכתובת הזו יישלחו האישור והתזכורות. בדקו שהיא נכונה.']
              : !el.consent.checked ? ['consent', 'סמנו שתפנו חצי שעה לשיחה ושאפשר להתקשר אליכם.'] : null;
        ['name', 'phone', 'email'].forEach((k) => { if (bad && bad[0] === k) el[k].setAttribute('aria-invalid', 'true'); else el[k].removeAttribute('aria-invalid'); });
        err.hidden = !bad;
        if (bad) { err.textContent = bad[1]; el[bad[0]].focus(); return; }
        submit.disabled = true;
        submit.textContent = 'קובע ביומן…';
        const utm = {};
        ['utm_source', 'utm_medium', 'utm_campaign'].forEach((k) => { if (source[k]) utm[k] = source[k]; });
        const payload = { form: 'check', slot: st.slot, sessionId: state.sessionId, answers: state.history.map((x) => ({ q: x.q, o: x.o })), contact: { name, phone, email }, note: el.note.value.trim(), consent: true, wa: 'wa-2026-12', marketing: el.marketing.checked, website: el.website.value, ...utm };
        const send = REAL
          ? (window.humanToken ? window.humanToken(f) : Promise.resolve('')).then((turnstile) => fetch('/api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, turnstile }) })).then((r) => r.json().catch(() => ({ ok: false })))
          : new Promise((ok) => setTimeout(() => ok({ ok: true, start: st.slot, preview: true }), 600));
        const again = (msg) => { submit.disabled = false; submit.textContent = cta; err.hidden = false; err.textContent = msg; };
        send.then((j) => {
          if (j && j.ok) {
            st.booked = { start: j.start || st.slot, phone, email, preview: !!j.preview };
            if (window.keepContact) window.keepContact({ name, phone, email });
            count(`fc:booked-${ref}`);
            if (live && window.dataLayer) (function () { window.dataLayer.push(arguments); })('event', 'generate_lead', { lead_source: 'check_booking' });
            session.set(SENT, state.sessionId);
            session.del(KEY);
            const stepsBox = screens.result.querySelector('.fc-steps');
            if (stepsBox) stepsBox.hidden = false; // the steps appear only after the booking (Roei, 5.12)
            paint();
            focusIn('.hb-title');
            return;
          }
          const code = (j && j.error) || 'other';
          count('fc:fail-' + (['taken', 'calendar', 'contact', 'rate'].includes(code) ? code : 'other'));
          if (code === 'taken') { again('השעה הזו נתפסה הרגע. בחרו שעה אחרת.'); st.slot = null; st.slots = null; setTimeout(paint, 1600); }
          else if (code === 'rate') again(`נשלחו כבר כמה בקשות מהחיבור הזה. אפשר להתקשר: ${cfg.phone}.`);
          else again(`הקביעה לא עברה. נסו שוב, או התקשרו: ${cfg.phone}.`);
        }).catch(() => { count('fc:fail-other'); again('אין חיבור כרגע. נסו שוב בעוד רגע.'); });
      });
      return f;
    }

    function done() {
      const b = st.booked;
      const s = Date.parse(b.start);
      const z = (t) => new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
      const title = 'שיחה עם רועי רומנו, מתכנן פיננסי';
      const info = `רועי מתקשר מהמספר ${cfg.phone}.`;
      const gcal = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${z(s)}/${z(s + 1800000)}&details=${encodeURIComponent(info)}`;
      const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//check//HE', 'BEGIN:VEVENT', `UID:check-${s}@romanoinvest.co.il`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(s)}`, `DTEND:${z(s + 1800000)}`, `SUMMARY:${title.replace(',', '\\,')}`, `DESCRIPTION:${info}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
      return h('div', { class: 'hb-done' },
        h('h4', { class: 'hb-title', text: 'השיחה נקבעה.' }),
        h('p', { class: 'hb-when', text: whenText(b.start) }),
        h('p', { text: `אני מתקשר אליכם ל-${b.phone} מהמספר ${cfg.phone}. התשובות שלכם כבר אצלי. האישור והתזכורות יגיעו ל-${b.email}.` }),
        b.preview ? h('p', { class: 'hb-dry', text: 'תצוגה מקדימה: שום דבר לא נשלח ולא נקבע ביומן.' }) : null,
        h('div', { class: 'hb-actions' },
          h('a', { class: 'button', href: gcal, target: '_blank', rel: 'noopener', text: 'הוספה ליומן Google' }),
          h('a', { class: 'button button-line', href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: 'שיחה-עם-רועי.ics', text: 'הוספה ל-Outlook או לאייפון' })));
    }

    // no jumps: the picker (with all the days open) and the details keep the height of the taller of the two
    let calHeight = 0;
    function measure(make) {
      const probe = h('div', { class: 'hb-probe', 'aria-hidden': 'true', inert: true });
      stage.append(probe);
      probe.replaceChildren(make());
      const v = probe.offsetHeight + 1; // offsetHeight rounds a fraction down
      probe.remove();
      return v;
    }
    function fixHeight() {
      if (!tile.isConnected || !Array.isArray(st.slots) || !st.slots.length || st.booked || st.sent) return;
      stage.style.minHeight = '';
      const keep = { slot: st.slot, more: st.more, day: st.day };
      st.more = true;
      const a = measure(picker);
      st.slot = keep.slot || st.slots[0];
      const b = measure(details);
      Object.assign(st, keep);
      calHeight = Math.max(a, b); // "no time fits" grows the card when opened, so it does not reserve empty space (Roei, 9.12)
      stage.style.minHeight = calHeight + 'px';
    }

    function paint() {
      if (st.booked) { stage.style.minHeight = ''; return stage.replaceChildren(done()); } // the card closes up to the confirmation (Roei, 6.12)
      if (st.slots === null) {
        stage.replaceChildren(h('p', { class: 'hb-loading', text: 'פותח את היומן שלי…' }));
        loadSlots().then(() => { count(Array.isArray(st.slots) ? (st.slots.length ? 'fc:slots-ok' : 'fc:slots-empty') : 'fc:slots-' + st.slots); paint(); fixHeight(); });
        return;
      }
      if (!Array.isArray(st.slots) || !st.slots.length) {
        const say = formTile.querySelector('.fc-form-say');
        if (!say && formEl) formEl.querySelector('h3').after(h('p', { class: 'fc-form-say', text: Array.isArray(st.slots) ? 'השבועיים הקרובים ביומן שלי מלאים. השאירו פרטים ואחזור אליכם לקבוע שעה.' : 'היומן לא נטען כרגע. השאירו פרטים ואחזור אליכם לקבוע שעה.' }));
        tile.hidden = true;
        formTile.hidden = false;
        back.hidden = true;
        return;
      }
      stage.replaceChildren(st.request && window.bookingRequest ? request() : st.slot ? details() : picker());
    }
    paint();
    let resizeTimer = 0;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(fixHeight, 150); });
    requestAnimationFrame(fixHeight);
    return [tile, formTile];
  }

  // ---------- after sending ----------
  function renderDone() {
    show('done');
    const box = screens.done;
    const tile = h('div', { class: 'tile tile-ink fc-done-tile' },
      h('h2', { id: 'fc-done-title', tabindex: '-1', text: TEXTS.successTitle }),
      h('p', { text: TEXTS.successText }),
      h('div', { class: 'fc-done-actions' },
        h('a', { class: 'button', href: cfg.siteUrl, 'data-fc-site': 'success' }, 'מעבר לאתר העסקי של רועי רומנו'),
        h('button', { type: 'button', class: 'button button-line', onclick: () => { state = null; session.del(KEY); if (SITE) { begin(); return; } show('intro'); scrollToTop(screens.intro); screens.intro.querySelector('[data-start]').focus(); } }, 'חזרה לתחילת השאלון')));
    box.replaceChildren(tile);
    if (!still()) { box.classList.remove('is-entering'); void box.offsetWidth; box.classList.add('is-entering'); }
    // the thank-you screen opens at the top of the page, never mid-scroll where the form was (Roei, 2026-11-21)
    window.scrollTo({ top: 0, behavior: 'instant' });
    tile.querySelector('h2').focus({ preventScroll: true });
  }

  // ---------- a reload in the same tab continues where the visitor was ----------
  // the home page opens a route directly (?need=invest|pension|retire): the first question is answered by the
  // click there, so the visitor lands on the second. A visit already under way in this tab is kept as it is.
  const saved = E.restore(session.get(KEY) || '');
  const preset = params.get('need');
  const presetOk = preset && E.QUESTIONS[entry].options.some((o) => o.id === preset);
  if (presetOk && !(saved && saved.history.length && saved.history[0].o === preset)) {
    begin();
    session.set(ENTRY_KEY, '1');
    advance(entry, preset);
  } else if (saved && saved.history.length) { state = saved; render(false); }
  else if (SITE) begin(); // the site questionnaire has no intro: it opens on its first question
}
