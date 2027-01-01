// /meet: the community page. Tracks what the visitor has read (the three parts: why me, what you get, which need),
// then the questions, then shows the free times from Roei's Outlook calendar
// (functions/api/booking.js). The questions are open from the start (Roei, 5.12: the opening button goes straight
// to them); reading is still tracked for the counters and the ticks in the top bar and books a 30-minute phone call. The answers stay in this tab (sessionStorage) until the
// form is sent. Text is always set with textContent, never as HTML.
// Counting: anonymous totals per step (/api/count, labels meet:*), and Google Analytics events when the visitor
// allowed cookies (js/consent.js starts GA). Both only on the live site.
(function () {
  'use strict';
  var root = document.getElementById('meet');
  var flow = root && root.querySelector('[data-flow]');
  if (!flow) return;

  var LIVE = ['romanoinvest.co.il', 'www.romanoinvest.co.il'].indexOf(location.hostname) !== -1;
  // a branch preview can use the real calendar and booking with ?live=1 (counters stay off there)
  var REAL = LIVE || (/\.romanoinvest-git\.pages\.dev$/.test(location.hostname) && /[?&]live=1(?:&|$)/.test(location.search));
  var PARTNERS = ['partner', 'partner01']; // partner01: the first form of the same link, kept working (Roei, 21.12)
  var KEY = 'rr-meet';
  var TZ = 'Asia/Jerusalem';
  var PHONE = '052-8089808';
  var PARTS = ['plan', 'why', 'what', 'need'];
  var NAMES = { plan: 'תכנון פיננסי', why: 'עליי', what: 'השיחה', need: 'בשבילך?', book: 'קובעים שעה' };
  // seconds a part must be on screen (and its end reached) to count as read
  var MIN_SECONDS = { plan: 7, why: 7, what: 5, need: 5 };
  var QUESTIONS = [
    { key: 'need', title: 'מה הכי חשוב לך לבדוק בשיחה?', opts: [['cash', 'כסף שיושב בעו"ש ובפיקדונות'], ['pension', 'פנסיה, קרן השתלמות, מסלולים ודמי ניהול'], ['insure', 'ביטוחים: כפל, כיסוי ועלויות'], ['all', 'תמונה מלאה של הכול']] },
    { key: 'work', title: 'מה המצב התעסוקתי שלך היום?', opts: [['employee', 'שכירה'], ['self', 'עצמאית'], ['both', 'שכירה וגם עצמאית'], ['break', 'לא עובדת כרגע']], two: true },
    { key: 'when', title: 'מתי את רוצה לטפל בזה?', opts: [['now', 'כמה שיותר מוקדם'], ['soon', 'בשלושת החודשים הקרובים'], ['look', 'בודקת כיוון']] },
    // free money only (Roei, 21.12): under 100,000 gets the short form instead of the calendar (isSmall)
    { key: 'free', title: 'כמה כסף פנוי יש לך היום להשקעה?', hint: 'עו"ש, פיקדונות וחסכונות נזילים. בלי פנסיה ובלי קרן השתלמות, גם אם היא נזילה.', opts: [['u100', 'פחות מ-100 אלף'], ['s2', 'בין 100 ל-300 אלף'], ['s3', '300 אלף – מיליון'], ['s4', 'מעל מיליון']] },
  ];

  var SMALL_DONE = 'אעבור על התשובות שלך ואחזור אלייך אם אוכל לעזור.';

  // ---------- helpers ----------
  function h(tag, attrs) {
    var el = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (var i = 2; i < arguments.length; i++) {
      var kids = [].concat(arguments[i]);
      for (var j = 0; j < kids.length; j++) if (kids[j] != null && kids[j] !== false) el.append(kids[j]);
    }
    return el;
  }
  var still = function () { return matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('a11y-still'); };
  var session = {
    get: function () { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { return null; } },
    set: function (v) { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  function fmt(iso, o) { return new Intl.DateTimeFormat('he-IL', Object.assign({ timeZone: TZ }, o)).format(new Date(iso)); }
  function dayKey(iso) { return fmt(iso, { year: 'numeric', month: '2-digit', day: '2-digit' }); }
  function timeOf(iso) { return fmt(iso, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
  function whenText(iso) { return fmt(iso, { weekday: 'long' }) + ' ' + fmt(iso, { day: 'numeric', month: 'numeric' }) + ' בשעה ' + timeOf(iso); }

  // ---------- state ----------
  var params = new URLSearchParams(location.search);
  // the partner sent her community /meet?v=2, without a ref: it is the same link as ?ref=partner (Roei, 25.12)
  if (!params.get('ref') && params.get('v') === '2') params.set('ref', 'partner');
  var state = session.get() || { read: {}, seconds: {}, ends: {}, answers: {}, step: 0, slot: null, booked: null, source: {} };
  ['ref', 'utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
    var v = (params.get(k) || '').replace(/[^A-Za-z0-9_.\-]/g, '').slice(0, 60);
    if (v) state.source[k] = v;
  });
  // a tab left open since before the free-money question: ask it before the calendar
  if (!state.booked && !state.requested && state.step >= QUESTIONS.length && !state.answers.free) { state.step = QUESTIONS.length - 1; state.slot = null; }
  var onPhone = function () { return matchMedia('(max-width: 759px)').matches; };
  var isSmall = function () { return state.answers.free === 'u100'; };
  var save = function () { session.set(state); };
  save();
  var ref = !state.source.ref ? 'direct' : PARTNERS.indexOf(state.source.ref.toLowerCase()) !== -1 ? state.source.ref.toLowerCase() : 'other';
  [].forEach.call(document.querySelectorAll('[data-collab]'), function (el) { el.hidden = PARTNERS.indexOf(ref) === -1; });
  var allRead = function () { return PARTS.every(function (p) { return state.read[p]; }); };

  // the legal pages lead back here and keep the source of the visit (js/legal-back.js). Set when a link is used, since
  // the form and the cookie notice add theirs later.
  function legalLink(e) {
    var a = e.target.closest && e.target.closest('a[href]');
    var m = a && /^(\/(?:privacy|disclosure|terms|accessibility))(#.*)?$/.exec(a.getAttribute('href'));
    if (!m) return;
    a.setAttribute('href', m[1] + '?' + new URLSearchParams(Object.assign({ back: 'meet' }, state.source)) + (m[2] || ''));
  }
  ['pointerdown', 'focusin', 'click'].forEach(function (t) { document.addEventListener(t, legalLink, true); });

  // ---------- counting ----------
  var counted = {};
  function count(label) {
    if (!LIVE || counted[label]) return;
    counted[label] = 1;
    try { navigator.sendBeacon('/api/count', label); } catch (e) { /* optional */ }
  }
  function ga(name, extra) {
    if (!LIVE || !window.dataLayer) return; // GA runs only after cookie consent (js/consent.js)
    (function () { window.dataLayer.push(arguments); })('event', name, Object.assign({ meet_ref: ref }, extra || {}));
  }
  function step(label, extra) { count('meet:' + label); ga('meet_' + label.replace(/-.*/, ''), Object.assign({ meet_step: label }, extra || {})); }
  step('view-' + ref);
  var where = 'hero';
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && !state.booked) step('exit-' + where);
  });
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-mt-contact]');
    if (a) step('contact-' + a.getAttribute('data-mt-contact'));
    var s = e.target.closest('[data-mt-site]');
    if (s) step('site-' + s.getAttribute('data-mt-site'));
  });

  // ---------- reading: time on screen + the end of each part reached ----------
  var track = document.querySelector('[data-track]');
  var bar = document.querySelector('[data-bar]');
  var parts = {};
  PARTS.forEach(function (p) { parts[p] = document.getElementById(p); });
  var book = document.getElementById('book');
  var barH = function () { var t = document.querySelector('.mt-top'); return t ? t.getBoundingClientRect().height : 0; };

  var ends = new IntersectionObserver(function (list) {
    list.forEach(function (en) {
      if (!en.isIntersecting) return;
      var p = en.target.closest('[data-part]').getAttribute('data-part');
      if (!state.ends[p]) { state.ends[p] = true; save(); check(p); }
    });
  });
  PARTS.forEach(function (p) { ends.observe(parts[p].querySelector('[data-end]')); });

  // a part counts its time while it fills at least 40% of the screen (or most of itself is on screen)
  function onScreen(el) {
    var r = el.getBoundingClientRect();
    var top = Math.max(r.top, barH());
    var bottom = Math.min(r.bottom, innerHeight);
    var seen = Math.max(0, bottom - top);
    return seen >= (innerHeight - barH()) * 0.4 || (r.height > 0 && seen / r.height > 0.6);
  }
  function check(p) {
    if (state.read[p]) return;
    if (state.ends[p] && (state.seconds[p] || 0) >= MIN_SECONDS[p]) {
      state.read[p] = true;
      save();
      step('read-' + p);
      paintTrack();
      if (allRead()) step('unlock');
    }
  }
  setInterval(function () {
    if (document.visibilityState !== 'visible') return;
    PARTS.forEach(function (p) {
      if (state.read[p] || !onScreen(parts[p])) return;
      state.seconds[p] = Math.round(((state.seconds[p] || 0) + 0.5) * 10) / 10;
      check(p);
    });
    save();
  }, 500);

  // ---------- the track in the top bar ----------
  function current() {
    var line = barH() + (innerHeight - barH()) * 0.35;
    var all = ['book'].concat(PARTS); // page order: the booking comes first (Roei, 28.12)
    for (var i = all.length - 1; i >= 0; i--) {
      var el = all[i] === 'book' ? book : parts[all[i]];
      if (el.getBoundingClientRect().top <= line) return all[i];
    }
    return 'hero';
  }
  function progress() {
    var n = PARTS.filter(function (p) { return state.read[p]; }).length * 15;
    if (state.booked) return 100;
    n += QUESTIONS.filter(function (q) { return state.answers[q.key]; }).length * 5;
    if (state.slot) n += 10;
    return n;
  }
  function paintTrack() {
    var now = current();
    if (now !== 'book') where = now;
    var links = track.querySelectorAll('a[data-step]');
    for (var i = 0; i < links.length; i++) {
      var s = links[i].getAttribute('data-step');
      var done = s === 'book' ? !!state.booked : !!state.read[s];
      links[i].classList.toggle('is-done', done);
      links[i].classList.toggle('is-current', s === now);
      if (s === now) links[i].setAttribute('aria-current', 'step'); else links[i].removeAttribute('aria-current');
    }
    var idx = ['book'].concat(PARTS).indexOf(now);
    track.setAttribute('data-now', idx < 0 ? 'ארבע שאלות קצרות' : 'שלב ' + (idx + 1) + ' מתוך 5: ' + NAMES[now]);
    bar.style.width = progress() + '%';
  }
  addEventListener('scroll', paintTrack, { passive: true });
  addEventListener('resize', paintTrack);

  // ---------- the booking flow ----------
  var slots = null; // null = not loaded, [] = none, 'off' | 'error'
  var day = null;
  var moreDays = false;
  var DAYS_FIRST = 5, DAYS_MORE = 3; // five days at first, three more on request (Roei, 5.12)

  function go(el, gap) {
    var y = el.getBoundingClientRect().top + scrollY - barH() - (gap == null ? 16 : gap);
    if (Math.abs(scrollY - y) > 40) scrollTo({ top: Math.max(0, y), behavior: still() ? 'instant' : 'smooth' });
  }
  function focusTitle(sel) {
    var t = flow.querySelector(sel);
    if (t) { t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); }
  }

  // phones: while the details form is on screen, the unanswered cookie notice and the up arrow step aside, so they
  // don't cover the booking button; the notice comes back when the form leaves the screen (Roei, 28.12).
  // Analytics stay off until a choice, as before.
  var formOnScreen = false;
  new IntersectionObserver(function (list) {
    formOnScreen = list[list.length - 1].isIntersecting;
    paintFormOn();
  }).observe(flow);
  // version 2: the questions are on the first screen, so the notice waits while any step of the booking is on screen
  function paintFormOn() { document.body.classList.toggle('mt-form-on', formOnScreen && !state.booked); }

  function renderFlow() {
    flow.textContent = '';
    setTimeout(paintFormOn, 0);
    flow.style.minHeight = '';
    if (state.booked) return renderDone();
    if (state.step < QUESTIONS.length) return renderQuestion(state.step);
    if (state.requested) return renderRequested();
    if (isSmall()) return renderSmall();
    if (state.request && !state.slot) return renderRequest();
    if (!state.slot) return renderSlots();
    return renderForm();
  }

  function topLine(n, total, back) {
    return h('div', { class: 'mt-step-top' },
      h('span', null, 'שאלה ', h('b', { text: String(n) }), ' מתוך ' + total),
      back ? h('button', { type: 'button', class: 'mt-back', onclick: back, text: 'חזרה' }) : null);
  }

  function renderQuestion(i) {
    var q = QUESTIONS[i];
    where = 'q-' + q.key;
    if (i === 0) step('q-start');
    var back = i > 0 ? function () { state.step = i - 1; save(); renderFlow(); focusTitle('h3'); } : null;
    flow.append.apply(flow, questionNodes(i, back));
    holdHeight();
  }

  // every question card gets the height of the tallest one, so the page doesn't jump between questions (Roei, 5.12)
  var qHeight = { width: 0, px: 0 };
  function tallestQuestion() {
    var w = flow.offsetWidth;
    if (!w) return 0;
    if (qHeight.width === w) return qHeight.px;
    var probe = h('div', { class: flow.className, 'aria-hidden': 'true' });
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;inset-inline-start:0;top:0;min-height:0;margin:0;width:' + w + 'px';
    flow.parentNode.append(probe);
    var max = 0;
    QUESTIONS.forEach(function (q, i) {
      probe.textContent = '';
      probe.append.apply(probe, questionNodes(i, i > 0 ? function () {} : null));
      max = Math.max(max, probe.offsetHeight);
    });
    probe.remove();
    qHeight = { width: w, px: max };
    return max;
  }
  function holdHeight() {
    // the card fits each question; it no longer keeps the tallest one's height (Roei, 29.12)
    flow.style.minHeight = '';
  }
  addEventListener('resize', function () { if (state.step < QUESTIONS.length) holdHeight(); });

  function questionNodes(i, back) {
    var q = QUESTIONS[i];
    return [topLine(i + 1, QUESTIONS.length, back),
      h('div', { class: 'mt-q' },
        h('h3', { text: q.title }),
        q.hint ? h('p', { class: 'mt-q-hint', text: q.hint }) : null,
        h('div', { class: 'mt-opts' + (q.two ? ' is-two' : ''), role: 'group', 'aria-label': q.title },
          q.opts.map(function (o) {
            return h('button', {
              type: 'button', class: 'mt-opt', 'aria-pressed': state.answers[q.key] === o[0] ? 'true' : 'false', text: o[1],
              onclick: function (e) {
                state.answers[q.key] = o[0];
                if (isSmall()) state.slot = null;
                state.step = i + 1;
                save();
                var btns = e.currentTarget.parentNode.children;
                for (var k = 0; k < btns.length; k++) btns[k].setAttribute('aria-pressed', btns[k] === e.currentTarget ? 'true' : 'false');
                step('q-' + q.key);
                paintTrack();
                // the card sits on the first screen: scroll only when its top went out of view, so the page doesn't jump (Roei, 28.12)
                setTimeout(function () {
                  renderFlow(); focusTitle('h3');
                  // phones: once she starts, the card rises to the top of the screen and stays there for every question (Roei, 29.12)
                  if (onPhone()) go(flow, 8);
                  else if (flow.getBoundingClientRect().top < barH()) go(flow);
                }, still() ? 0 : 180);
              },
            });
          })))];
  }

  // free times: the live calendar, or a made-up week on previews so the flow can be seen
  function loadSlots() {
    if (!REAL) {
      var out = [];
      var t = new Date(); t.setMinutes(60, 0, 0); t = t.getTime() + 3 * 3600000;
      for (var i = 0; i < 14 * 24 && out.length < 80; i++) {
        var s = t + i * 3600000;
        var d = new Date(s);
        var hh = +fmt(d, { hour: 'numeric', hourCycle: 'h23' });
        var wd = d.getUTCDay();
        if (wd > 4 || hh < 9 || hh > 17 || hh === 13 || hh === 14) continue; // the hours of HOURS in functions/api/booking.js
        if ((i * 7) % 5 === 0) continue; // a few holes, like a real calendar
        out.push(new Date(Math.round(s / 3600000) * 3600000).toISOString());
      }
      slots = out;
      return Promise.resolve();
    }
    return fetch('/api/booking', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; }); })
      .then(function (x) {
        if (x.j && x.j.ok && Array.isArray(x.j.slots)) slots = x.j.slots.map(function (s) { return s.start || s; });
        else slots = x.j && x.j.reason === 'off' ? 'off' : 'error';
      })
      .catch(function () { slots = 'error'; });
  }

  function renderSlots() {
    where = 'slots';
    var back = function () { state.step = QUESTIONS.length - 1; save(); renderFlow(); focusTitle('h3'); };
    if (slots === null) {
      flow.append(h('p', { class: 'mt-loading', text: 'פותח את היומן…' }));
      loadSlots().then(function () {
        step(Array.isArray(slots) ? (slots.length ? 'slots-ok' : 'slots-empty') : 'slots-' + slots);
        renderFlow();
      });
      return;
    }
    if (!Array.isArray(slots) || !slots.length) return renderAlt(Array.isArray(slots) ? 'empty' : 'error');
    var days = {};
    var order = [];
    slots.forEach(function (s) { var k = dayKey(s); if (!days[k]) { days[k] = []; order.push(k); } days[k].push(s); });
    order = order.slice(0, DAYS_FIRST + DAYS_MORE);
    if (!day || !days[day] || order.indexOf(day) === -1) day = order[0];
    if (order.indexOf(day) >= DAYS_FIRST) moreDays = true;
    var shown = moreDays ? order : order.slice(0, DAYS_FIRST);
    var times = h('div', { class: 'mt-times', role: 'group', 'aria-label': 'שעות פנויות' });
    function paintTimes() {
      times.textContent = '';
      days[day].forEach(function (s) {
        times.append(h('button', { type: 'button', class: 'mt-time-btn', 'aria-pressed': 'false', text: timeOf(s), 'aria-label': whenText(s),
          onclick: function () { state.slot = s; save(); step('slot'); paintTrack(); renderFlow(); focusTitle('.mt-chosen b'); } }));
      });
    }
    var dayRow = h('div', { class: 'mt-days', role: 'group', 'aria-label': 'ימים' }, shown.map(function (k) {
      var first = days[k][0];
      return h('button', { type: 'button', class: 'mt-day', 'aria-pressed': k === day ? 'true' : 'false',
        onclick: function (e) {
          day = k;
          var all = dayRow.children;
          for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-pressed', all[i] === e.currentTarget ? 'true' : 'false');
          step('day');
          paintTimes();
        } },
      h('b', { text: fmt(first, { weekday: 'short' }) }), h('span', { text: fmt(first, { day: 'numeric', month: 'numeric' }) }), h('small', { text: days[k].length + ' שעות' }));
    }), !moreDays && order.length > DAYS_FIRST ? h('button', { type: 'button', class: 'mt-day mt-day-more',
      onclick: function () { moreDays = true; step('days-more'); renderFlow(); var b = flow.querySelectorAll('.mt-day')[DAYS_FIRST]; if (b) b.focus(); } },
      h('span', { text: '+' }), h('b', { text: 'עוד ' + (order.length - DAYS_FIRST) + ' ימים' })) : null);
    paintTimes();
    flow.append(
      h('div', { class: 'mt-step-top' }, h('span', null, h('b', { text: 'השעות הפנויות ביומן שלי' })), h('button', { type: 'button', class: 'mt-back', onclick: back, text: 'חזרה' })),
      h('div', { class: 'mt-q' }, h('h3', { text: 'בחרי מועד לשיחת התאמה' }), dayRow, times,
        h('p', { class: 'mt-tz', text: 'שיחת טלפון של חצי שעה, במועד שבחרת. השעות לפי שעון ישראל.' }),
        h('button', { type: 'button', class: 'mt-other', onclick: function () { state.request = true; save(); step('request-open'); renderFlow(); focusTitle('h3'); } },
          h('span', { text: 'לא מצאת שעה שמתאימה לך?' }), h('b', { text: 'שלחי לי הודעה ונתאם אישית' }))));
  }

  function waText() {
    var lines = ['היי רועי, הגעתי מהקהילה ורוצה לקבוע שיחה.'];
    QUESTIONS.forEach(function (q) {
      var a = state.answers[q.key];
      var o = q.opts.filter(function (x) { return x[0] === a; })[0];
      if (o) lines.push(q.title.replace(/\?$/, '') + ': ' + o[1]);
    });
    return 'https://wa.me/972552316188?text=' + encodeURIComponent(lines.join('\n'));
  }
  function renderAlt(kind) {
    where = 'alt';
    flow.append(h('div', { class: 'mt-alt' },
      h('p', { text: kind === 'empty' ? 'השבועיים הקרובים ביומן מלאים. כתבי לי בוואטסאפ ונמצא שעה.' : 'היומן לא נטען כרגע. כתבי לי בוואטסאפ ונקבע שעה, או התקשרי.' }),
      h('div', { class: 'mt-alt-row' },
        h('a', { class: 'mt-btn mt-btn-wa', href: waText(), target: '_blank', rel: 'noopener', 'data-mt-contact': 'whatsapp', text: 'לקביעה בוואטסאפ' }),
        h('a', { class: 'mt-btn mt-btn-line', href: 'tel:0528089808', 'data-mt-contact': 'phone', text: PHONE }))));
  }

  // no time fits: the same short form as the other booking pages (js/booking-request.js, functions/api/booking.js with
  // request:true); Roei gets her answers and a line to call her back to set a time (Roei, 5.12)
  function renderRequest() {
    where = 'request';
    if (!window.bookingRequest) { state.request = false; return renderAlt('error'); }
    flow.append(window.bookingRequest({
      voice: 'f', real: REAL, title: 'h3', button: 'mt-btn mt-submit',
      payload: function () { return Object.assign({ form: 'meet', answers: state.answers }, state.source); },
      count: function (label) {
        if (label !== 'request-sent') return step(label);
        step('request-sent-' + ref);
        ga('generate_lead', { lead_source: 'meet_request' });
      },
      onSent: function () { where = 'requested'; state.requested = { phone: '' }; save(); },
      onBack: function () { state.request = false; save(); renderFlow(); focusTitle('h3'); },
    }));
  }
  // under 100,000 free: no calendar. A WhatsApp message to Roei, already written with her answers, instead of the short
  // form (Roei, 1.1.2027: of 13 who saw the form in December, one sent it). The form stays one tap away for whoever
  // prefers to be called back. The guide "איך מגיעים ל-100 אלף ש״ח הראשונים" is the reason to write: she asks for it in the
  // message and Roei sends the link himself (Roei, 1.1.2027: a direct link to the guide would lose the WhatsApp message).
  var SMALL_SAY = { need: 'מה חשוב לי לבדוק', work: 'המצב התעסוקתי שלי', when: 'מתי לטפל בזה', free: 'כסף פנוי להשקעה' };
  function waSmall() {
    var lines = [PARTNERS.indexOf(ref) !== -1 ? 'היי רועי, הגעתי מהקהילה של אוראל ואשמח לקבל את המדריך "איך מגיעים ל-100 אלף ש״ח הראשונים".' : 'היי רועי, הגעתי מהדף שלך ואשמח לקבל את המדריך "איך מגיעים ל-100 אלף ש״ח הראשונים".'];
    QUESTIONS.forEach(function (q) {
      var o = q.opts.filter(function (x) { return x[0] === state.answers[q.key]; })[0];
      if (o) lines.push(SMALL_SAY[q.key] + ': ' + o[1]);
    });
    return 'https://wa.me/972552316188?text=' + encodeURIComponent(lines.join('\n'));
  }
  function renderSmall() {
    where = 'small';
    if (state.smallForm) return renderSmallForm();
    step('small');
    var WA_PATH = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z';
    var btn = h('a', { class: 'mt-btn mt-btn-wa mt-small-wa', href: waSmall(), target: '_blank', rel: 'noopener', onclick: function () { step('small-wa'); ga('generate_lead', { lead_source: 'meet_small_wa' }); } });
    var NS = 'http://www.w3.org/2000/svg';
    var icon = document.createElementNS(NS, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true'); icon.setAttribute('focusable', 'false');
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', WA_PATH);
    icon.append(path);
    btn.append(icon, document.createTextNode('לקבלת המדריך בוואטסאפ'));
    flow.append(h('div', { class: 'mt-small' },
      h('div', { class: 'br-top' }, h('span', { text: 'הצעד הבא' }),
        h('button', { type: 'button', class: 'br-back', text: 'חזרה', onclick: function () { state.step = QUESTIONS.length - 1; save(); renderFlow(); focusTitle('h3'); } })),
      h('h3', { text: 'תודה ששיתפת.' }),
      h('p', { class: 'mt-small-intro', text: 'שלחי לי הודעה בוואטסאפ ואשלח לך את המדריך שכתבתי. ההודעה כבר כתובה עם התשובות שלך, נשאר רק לשלוח.' }),
      h('div', { class: 'mt-small-gift' },
        h('b', { text: 'איך מגיעים ל-100 אלף ש״ח הראשונים' }),
        h('span', { text: 'כרית ביטחון, חיסכון חודשי קבוע, איפה להחזיק את הכסף ומה לבדוק בפנסיה.' })),
      btn,
      h('button', { type: 'button', class: 'mt-small-form', text: 'מעדיפה שאחזור אלייך בטלפון? להשארת פרטים', onclick: function () { state.smallForm = true; save(); step('small-form'); renderFlow(); focusTitle('h3'); } })));
  }
  // the short form, for whoever prefers to be called back (Roei, 21.12 and 29.12)
  function renderSmallForm() {
    if (!window.bookingRequest) return renderAlt('error');
    flow.append(window.bookingRequest({
      voice: 'f', real: REAL, title: 'h3', button: 'mt-btn mt-submit', askWhen: false,
      // she already said what matters most in question 1, so no note field here (Roei, 29.12)
      noNote: true,
      text: {
        top: 'השארת פרטים', back: 'חזרה', title: 'אחזור אלייך.',
        intro: 'השאירי שם וטלפון. אעבור על התשובות שלך ואחזור אלייך אם אוכל לעזור.',
        consent: 'אני מאשרת שרועי רומנו יחזור אליי בעקבות הפנייה, גם בהודעות WhatsApp לתיאום השיחה ולהכנה אליה, ושהתשובות שמילאתי יישלחו אליו. קראתי את ',
        done: 'הפרטים אצלי.',
        doneText: function () { return SMALL_DONE; },
      },
      payload: function () { return Object.assign({ form: 'meet', answers: state.answers }, state.source); },
      count: function (label) {
        if (label !== 'request-sent') return step(label);
        step('request-sent-' + ref);
        ga('generate_lead', { lead_source: 'meet_small' });
      },
      onSent: function () { where = 'requested'; state.requested = { phone: '', small: true }; save(); },
      onBack: function () { state.smallForm = false; save(); renderFlow(); focusTitle('h3'); },
    }));
  }
  function renderRequested() {
    where = 'requested';
    flow.append(h('div', { class: 'mt-done' },
      h('h3', { text: state.requested.small ? 'הפרטים אצלי.' : 'הבקשה אצלי.' }),
      h('p', { text: state.requested.small ? SMALL_DONE : 'אחזור אלייך כדי לקבוע שעה לשיחה. התשובות שלך כבר אצלי.' })));
  }

  function renderForm() {
    where = 'form';
    step('form');
    // was the cookie notice still waiting for an answer when the form opened? (counted once per page load)
    if (document.body.classList.contains('has-cookie-notice')) step('form-cookie');
    var err = h('p', { class: 'mt-err', role: 'alert', hidden: true });
    function field(name, label, type, auto, wide, ph) {
      var input = type === 'textarea' ? h('textarea', { name: name, maxlength: '400', placeholder: ph || null }) : h('input', { name: name, type: type, autocomplete: auto, required: true, dir: type === 'text' ? null : 'ltr', maxlength: '100', inputmode: type === 'tel' ? 'tel' : type === 'email' ? 'email' : null });
      return h('label', { class: 'mt-field' + (wide ? ' is-wide' : '') }, h('span', { text: label }), input, h('em', { hidden: true }));
    }
    // the button carries the time chosen, as in the other booking forms (Roei, 14.12)
    var cta = 'כן, נדבר ב' + fmt(state.slot, { weekday: 'long' }) + ' ב-' + timeOf(state.slot);
    var form = h('form', { class: 'mt-form', novalidate: true },
      h('div', { class: 'mt-chosen' }, h('span', { text: 'השיחה שלנו:' }), h('b', { text: whenText(state.slot) }),
        h('button', { type: 'button', text: 'להחליף שעה', onclick: function () { state.slot = null; save(); slots = null; renderFlow(); } })),
      h('div', { class: 'mt-fields' },
        field('name', 'שם מלא', 'text', 'name'),
        field('phone', 'טלפון לשיחה', 'tel', 'tel'),
        // no free-text note on this page (Roei, 28.12): a shorter form
        field('email', 'אימייל לאישור השיחה', 'email', 'email', true)),
      // the quiet half hour and the consent in one box (Roei, 14.12)
      h('label', { class: 'mt-check is-quiet' }, h('input', { type: 'checkbox', name: 'consent' }),
        h('span', null, h('b', { text: 'אני משריינת חצי שעה שקטה לשיחה' }), ' ומאשרת שרועי יתקשר אליי בשעה שבחרתי, ושאקבל תזכורת לשיחה, לפי ', h('a', { class: 'link', href: '/privacy', target: '_blank', rel: 'noopener', text: 'מדיניות הפרטיות' }), '.')),
      // the updates box speaks up for itself, as Roei asked (26.12); still never ticked in advance
      h('label', { class: 'mt-check' }, h('input', { type: 'checkbox', name: 'marketing' }),
        h('span', null, h('b', { text: 'אשמח לקבל מרועי עדכונים פיננסיים,' }), ' אפשר להסיר בכל עת.')),
      h('label', { class: 'mt-hp', 'aria-hidden': 'true' }, 'אתר', h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })),
      err,
      h('button', { type: 'submit', class: 'mt-btn mt-submit', text: cta }));
    flow.append(h('div', { class: 'mt-step-top' }, h('span', null, h('b', { text: 'פרטים לשיחה' })), h('span', { text: 'נשלחים רק אליי' })), form);
    if (window.rememberContact) window.rememberContact(form);
    if (REAL && window.humanCheck) window.humanCheck(form);
    // how far into the form she got: the first field touched, the send pressed, and what stopped it (Roei, 28.12).
    // Each once per page load, like every other meet:* step.
    form.addEventListener('input', function () { step('form-start'); });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      step('form-submit');
      var f = form.elements;
      var bad = {};
      var name = f.name.value.trim(), phone = f.phone.value.trim(), email = f.email.value.trim();
      if ((name.match(/\p{L}/gu) || []).length < 2) bad.name = 'כתבי שם, כדי שאדע עם מי אני מדבר.';
      var digits = phone.replace(/\D/g, '');
      if (!/^\+?[0-9\s\-()]{9,20}$/.test(phone) || digits.length < 9 || digits.length > 15) bad.phone = 'מספר טלפון לא תקין.';
      if (!/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(email)) bad.email = 'לכתובת הזו יישלח אישור השיחה. בדקי שהיא נכונה.';
      ['name', 'phone', 'email'].forEach(function (k) {
        var lab = f[k].closest('.mt-field');
        lab.classList.toggle('is-bad', !!bad[k]);
        var em = lab.querySelector('em');
        em.hidden = !bad[k];
        em.textContent = bad[k] || '';
        if (bad[k]) f[k].setAttribute('aria-invalid', 'true'); else f[k].removeAttribute('aria-invalid');
      });
      err.hidden = true;
      if (Object.keys(bad).length) {
        Object.keys(bad).forEach(function (k) { step('form-bad-' + k); });
        f[Object.keys(bad)[0]].focus();
        return;
      }
      if (!f.consent.checked) {
        step('form-no-consent');
        err.textContent = 'כדי לשריין את השיחה, סמני את התיבה.';
        err.hidden = false;
        return;
      }
      var btn = form.querySelector('.mt-submit');
      btn.disabled = true;
      btn.textContent = 'קובע ביומן…';
      var payload = Object.assign({
        slot: state.slot, contact: { name: name, phone: phone, email: email }, answers: state.answers,
        note: '', quiet: true, consent: true, wa: 'wa-2026-12-e', marketing: f.marketing.checked, website: f.website.value,
      }, state.source);
      var send = REAL
        ? (window.humanToken ? window.humanToken(form) : Promise.resolve('')).then(function (t) {
          return fetch('/api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ turnstile: t }, payload)) });
        })
          .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
        : new Promise(function (res) { setTimeout(function () { res({ ok: true, start: state.slot, preview: true }); }, 700); });
      send.then(function (j) {
        if (j && j.ok) {
          state.booked = { start: j.start || state.slot, email: email, phone: phone, name: name };
          if (window.keepContact) window.keepContact({ name: name, phone: phone, email: email });
          save();
          step('booked-' + ref);
          ga('generate_lead', { lead_source: 'meet' });
          paintTrack();
          renderFlow();
          focusTitle('h3');
          go(flow); // land on the confirmation card itself, not on the section title (Roei, 6.12)
          return;
        }
        var code = (j && j.error) || 'other';
        step('fail-' + (['taken', 'calendar', 'contact', 'rate'].indexOf(code) !== -1 ? code : 'other'));
        btn.disabled = false;
        btn.textContent = cta;
        if (code === 'taken') {
          err.textContent = 'השעה הזו נתפסה הרגע. בחרי שעה אחרת.';
          state.slot = null; slots = null; save();
          setTimeout(renderFlow, 1600);
        } else {
          err.textContent = 'הקביעה לא עברה. נסי שוב, או כתבי לי בוואטסאפ: ' + PHONE + '.';
        }
        err.hidden = false;
      }).catch(function () {
        step('fail-other');
        btn.disabled = false;
        btn.textContent = cta;
        err.textContent = 'אין חיבור כרגע. נסי שוב בעוד רגע.';
        err.hidden = false;
      });
    });
  }

  function renderDone() {
    where = 'done';
    var b = state.booked;
    var s = Date.parse(b.start);
    var z = function (t) { return new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'; };
    var gcal = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('שיחה עם רועי רומנו, מתכנן פיננסי') + '&dates=' + z(s) + '/' + z(s + 1800000) + '&details=' + encodeURIComponent('השיחה תגיע מהמספר ' + PHONE + '. חצי שעה שקטה.');
    var icsText = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//meet//HE', 'BEGIN:VEVENT', 'UID:meet-' + s + '@romanoinvest.co.il', 'DTSTAMP:' + z(Date.now()), 'DTSTART:' + z(s), 'DTEND:' + z(s + 1800000), 'SUMMARY:שיחה עם רועי רומנו, מתכנן פיננסי', 'DESCRIPTION:השיחה תגיע מהמספר ' + PHONE + '. חצי שעה שקטה.', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    var icsUrl = URL.createObjectURL(new Blob([icsText], { type: 'text/calendar' }));
    flow.append(h('div', { class: 'mt-done' },
      h('h3', { text: 'השיחה נקבעה.' }),
      h('p', { class: 'mt-done-when', text: whenText(b.start) }),
      h('p', { text: 'השיחה תגיע מהמספר ' + PHONE + ' למספר ' + b.phone + '. אישור יגיע אלייך עוד רגע, ואדאג לתזכר אותך לפני השיחה.' }),
      h('ol', null,
        h('li', null, h('div', null,
          h('p', { text: 'שרייני את השיחה שלנו ביומן שלך בעזרת כפתור הוספה ליומן.' }),
          h('div', { class: 'mt-add' },
            h('a', { class: 'mt-btn', href: gcal, target: '_blank', rel: 'noopener', text: 'הוספה ליומן Google' }),
            h('a', { class: 'mt-btn mt-btn-line', href: icsUrl, download: 'שיחה-עם-רועי.ics', text: 'הוספה ליומן אחר (Outlook, אייפון)' })))),
        h('li', { text: 'בזמן השיחה: מקום שקט, לא מהאוטו ולא בין סידורים.' }))));
  }

  // the hero button and the track links: smooth, minus the bar
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href^="#"]');
    if (!a || a.getAttribute('href').length < 2) return;
    var t = document.getElementById(a.getAttribute('href').slice(1));
    if (!t || !root.contains(t)) return;
    e.preventDefault();
    // "קובעים שיחה" lands on the questionnaire itself, not on the section title above it (Roei, 5.12)
    // every other link lands 40px above the title, inside the section's own padding, so nothing of the part above shows (Roei, 13.12).
    // Measured from the section, since its title is sticky on wide screens.
    if (t === book) go(flow);
    else go(t, 40 - parseFloat(getComputedStyle(t).paddingTop || 0));
    if (a.hasAttribute('data-go')) step(a.getAttribute('data-go') === 'hero' ? 'go-hero' : 'go'); // go-hero: the opening button (Roei, 28.12)
    if (a.hasAttribute('data-learn')) step('learn'); // the opening button, to the questions about financial planning (Roei, 13.12)
  });

  renderFlow();
  paintTrack();
})();
