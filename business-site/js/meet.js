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
  var PARTNERS = ['partner01'];
  var KEY = 'rr-meet';
  var TZ = 'Asia/Jerusalem';
  var PHONE = '052-8089808';
  var PARTS = ['why', 'what', 'need'];
  var NAMES = { why: 'עליי', what: 'השיחה', need: 'בשבילך?', book: 'קובעים שעה' };
  // seconds a part must be on screen (and its end reached) to count as read
  var MIN_SECONDS = { why: 7, what: 5, need: 5 };
  var QUESTIONS = [
    { key: 'need', title: 'מה הכי חשוב לך לבדוק בשיחה?', opts: [['cash', 'כסף שיושב בעו"ש ובפיקדונות'], ['pension', 'פנסיה, דמי ניהול וכיסויים'], ['study', 'קרן השתלמות והטבות מס'], ['change', 'לפני שינוי: עבודה, עצמאות, חופשת לידה'], ['all', 'תמונה מלאה של הכול']] },
    { key: 'work', title: 'מה המצב התעסוקתי שלך היום?', opts: [['employee', 'שכירה'], ['self', 'עצמאית'], ['both', 'שכירה וגם עצמאית'], ['break', 'לא עובדת כרגע']], two: true },
    { key: 'when', title: 'מתי את רוצה לטפל בזה?', opts: [['now', 'כמה שיותר מוקדם'], ['soon', 'בשלושת החודשים הקרובים'], ['look', 'בודקת כיוון']] },
    { key: 'sum', title: 'סדר גודל של כל החסכונות יחד?', hint: 'פנסיה, השתלמות וכסף פנוי. עוזר לי להתכונן לשיחה שלך.', opts: [['s2', 'בין 100 ל-300 אלף'], ['s3', '300 אלף – מיליון'], ['s4', 'מעל מיליון']] },
  ];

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
  var state = session.get() || { read: {}, seconds: {}, ends: {}, answers: {}, step: 0, slot: null, booked: null, source: {} };
  ['ref', 'utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
    var v = (params.get(k) || '').replace(/[^A-Za-z0-9_.\-]/g, '').slice(0, 60);
    if (v) state.source[k] = v;
  });
  var save = function () { session.set(state); };
  save();
  var ref = !state.source.ref ? 'direct' : PARTNERS.indexOf(state.source.ref.toLowerCase()) !== -1 ? state.source.ref.toLowerCase() : 'other';
  var allRead = function () { return PARTS.every(function (p) { return state.read[p]; }); };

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
    var all = PARTS.concat(['book']);
    for (var i = all.length - 1; i >= 0; i--) {
      var el = all[i] === 'book' ? book : parts[all[i]];
      if (el.getBoundingClientRect().top <= line) return all[i];
    }
    return 'hero';
  }
  function progress() {
    var n = PARTS.filter(function (p) { return state.read[p]; }).length * 20;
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
    var idx = ['why', 'what', 'need', 'book'].indexOf(now);
    track.setAttribute('data-now', idx < 0 ? '3 דקות קריאה' : 'שלב ' + (idx + 1) + ' מתוך 4: ' + NAMES[now]);
    bar.style.width = progress() + '%';
  }
  addEventListener('scroll', paintTrack, { passive: true });
  addEventListener('resize', paintTrack);

  // ---------- the booking flow ----------
  var slots = null; // null = not loaded, [] = none, 'off' | 'error'
  var day = null;
  var moreDays = false;
  var DAYS_FIRST = 5, DAYS_MORE = 3; // five days at first, three more on request (Roei, 5.12)

  function go(el) {
    var y = el.getBoundingClientRect().top + scrollY - barH() - 16;
    if (Math.abs(scrollY - y) > 40) scrollTo({ top: Math.max(0, y), behavior: still() ? 'instant' : 'smooth' });
  }
  function focusTitle(sel) {
    var t = flow.querySelector(sel);
    if (t) { t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); }
  }

  function renderFlow() {
    flow.textContent = '';
    flow.style.minHeight = '';
    if (state.booked) return renderDone();
    if (state.step < QUESTIONS.length) return renderQuestion(state.step);
    if (state.requested) return renderRequested();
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
    flow.style.minHeight = state.step < QUESTIONS.length && !state.booked ? tallestQuestion() + 'px' : '';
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
                state.step = i + 1;
                save();
                var btns = e.currentTarget.parentNode.children;
                for (var k = 0; k < btns.length; k++) btns[k].setAttribute('aria-pressed', btns[k] === e.currentTarget ? 'true' : 'false');
                step('q-' + q.key);
                paintTrack();
                setTimeout(function () { renderFlow(); focusTitle('h3'); go(book.querySelector('.mt-flow')); }, still() ? 0 : 180);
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
      h('div', { class: 'mt-q' }, h('h3', { text: 'בחרי יום ושעה לשיחה של חצי שעה.' }), dayRow, times,
        h('p', { class: 'mt-tz', text: 'השעות לפי שעון ישראל. אני מתקשר אלייך בשעה שבחרת.' }),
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
    return 'https://wa.me/972528089808?text=' + encodeURIComponent(lines.join('\n'));
  }
  function renderAlt(kind) {
    where = 'alt';
    flow.append(h('div', { class: 'mt-alt' },
      h('p', { text: kind === 'empty' ? 'השבועיים הקרובים ביומן מלאים. כתבי לי בוואטסאפ ונמצא שעה.' : 'היומן לא נטען כרגע. כתבי לי בוואטסאפ ונקבע שעה, או התקשרי.' }),
      h('div', { class: 'mt-alt-row' },
        h('a', { class: 'mt-btn mt-btn-wa', href: waText(), target: '_blank', rel: 'noopener', 'data-mt-contact': 'whatsapp', text: 'לקביעה בוואטסאפ' }),
        h('a', { class: 'mt-btn mt-btn-line', href: 'tel:0528089808', 'data-mt-contact': 'phone', text: PHONE }))));
  }

  // no time fits: a short message to Roei to set a time personally (functions/api/contact.js, form 'meet')
  function answersText() {
    return QUESTIONS.map(function (q) {
      var o = q.opts.filter(function (x) { return x[0] === state.answers[q.key]; })[0];
      return o ? q.title.replace(/\?$/, '') + ': ' + o[1] : null;
    }).filter(Boolean).join('\n');
  }
  function renderRequest() {
    where = 'request';
    var err = h('p', { class: 'mt-err', role: 'alert', hidden: true });
    function field(name, label, type, auto, wide) {
      var input = type === 'textarea' ? h('textarea', { name: name, maxlength: '300', placeholder: 'לדוגמה: ימי שישי בבוקר, או אחרי 18:00' }) : h('input', { name: name, type: type, autocomplete: auto, required: type !== 'email', dir: type === 'text' ? null : 'ltr', maxlength: '100' });
      return h('label', { class: 'mt-field' + (wide ? ' is-wide' : '') }, h('span', { text: label }), input, h('em', { hidden: true }));
    }
    var form = h('form', { class: 'mt-form', novalidate: true },
      h('div', { class: 'mt-fields' },
        field('time', 'מתי נוח לך?', 'textarea', null, true),
        field('name', 'שם מלא', 'text', 'name'),
        field('phone', 'טלפון', 'tel', 'tel'),
        field('email', 'אימייל (לא חובה)', 'email', 'email', true)),
      h('label', { class: 'mt-check' }, h('input', { type: 'checkbox', name: 'consent' }),
        h('span', null, 'אני מסכימה שרועי ייצור איתי קשר לתיאום השיחה, לפי ', h('a', { class: 'link', href: '/privacy', target: '_blank', rel: 'noopener', text: 'מדיניות הפרטיות' }), '.')),
      h('label', { class: 'mt-hp', 'aria-hidden': 'true' }, 'אתר', h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })),
      err,
      h('button', { type: 'submit', class: 'mt-btn mt-submit', text: 'שליחה לרועי' }));
    flow.append(
      h('div', { class: 'mt-step-top' }, h('span', null, h('b', { text: 'תיאום אישי' })),
        h('button', { type: 'button', class: 'mt-back', text: 'חזרה ליומן', onclick: function () { state.request = false; save(); renderFlow(); focusTitle('h3'); } })),
      h('div', { class: 'mt-q' }, h('h3', { text: 'כתבי לי מתי נוח לך, ואחזור אלייך לתאם.' })),
      form);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = form.elements;
      var bad = {};
      var name = f.name.value.trim(), phone = f.phone.value.trim(), email = f.email.value.trim();
      if ((name.match(/\p{L}/gu) || []).length < 2) bad.name = 'כתבי שם, כדי שאדע למי לחזור.';
      var digits = phone.replace(/\D/g, '');
      if (!/^\+?[0-9\s\-()]{9,20}$/.test(phone) || digits.length < 9 || digits.length > 15) bad.phone = 'מספר טלפון לא תקין.';
      if (email && !/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(email)) bad.email = 'כתובת האימייל לא תקינה.';
      ['name', 'phone', 'email'].forEach(function (k) {
        var lab = f[k].closest('.mt-field');
        lab.classList.toggle('is-bad', !!bad[k]);
        var em = lab.querySelector('em');
        em.hidden = !bad[k];
        em.textContent = bad[k] || '';
        if (bad[k]) f[k].setAttribute('aria-invalid', 'true'); else f[k].removeAttribute('aria-invalid');
      });
      f.consent.closest('.mt-check').classList.toggle('is-bad', !f.consent.checked);
      err.hidden = true;
      if (Object.keys(bad).length) { f[Object.keys(bad)[0]].focus(); return; }
      if (!f.consent.checked) { err.textContent = 'סמני את האישור ליצירת קשר.'; err.hidden = false; return; }
      var btn = form.querySelector('.mt-submit');
      btn.disabled = true;
      btn.textContent = 'שולחת…';
      var payload = { form: 'meet', contact: { name: name, phone: phone, email: email }, time: f.time.value.trim(), summary: answersText(), source: Object.keys(state.source).map(function (k) { return k + '=' + state.source[k]; }).join(' '), consent: true, website: f.website.value };
      var send = REAL
        ? fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
          .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
        : new Promise(function (res) { setTimeout(function () { res({ ok: true, preview: true }); }, 700); });
      function failed(msg) { step('request-fail'); btn.disabled = false; btn.textContent = 'שליחה לרועי'; err.textContent = msg; err.hidden = false; }
      send.then(function (j) {
        if (!j || !j.ok) return failed('ההודעה לא נשלחה. נסי שוב, או התקשרי: ' + PHONE + '.');
        state.requested = { name: name, phone: phone };
        save();
        step('request-sent-' + ref);
        ga('generate_lead', { lead_source: 'meet_request' });
        renderFlow();
        focusTitle('h3');
      }).catch(function () { failed('אין חיבור כרגע. נסי שוב בעוד רגע.'); });
    });
  }
  function renderRequested() {
    where = 'requested';
    flow.append(h('div', { class: 'mt-done' },
      h('h3', { text: 'ההודעה אצלי.' }),
      h('p', { text: 'אחזור אלייך ל-' + state.requested.phone + ' כדי לקבוע שעה שנוחה לך.' })));
  }

  function renderForm() {
    where = 'form';
    step('form');
    var err = h('p', { class: 'mt-err', role: 'alert', hidden: true });
    function field(name, label, type, auto, wide, ph) {
      var input = type === 'textarea' ? h('textarea', { name: name, maxlength: '400', placeholder: ph || null }) : h('input', { name: name, type: type, autocomplete: auto, required: true, dir: type === 'text' ? null : 'ltr', maxlength: '100' });
      return h('label', { class: 'mt-field' + (wide ? ' is-wide' : '') }, h('span', { text: label }), input, h('em', { hidden: true }));
    }
    var form = h('form', { class: 'mt-form', novalidate: true },
      h('div', { class: 'mt-chosen' }, h('span', { text: 'השיחה שלך:' }), h('b', { text: whenText(state.slot) }),
        h('button', { type: 'button', text: 'להחליף שעה', onclick: function () { state.slot = null; save(); slots = null; renderFlow(); } })),
      h('div', { class: 'mt-fields' },
        field('name', 'שם מלא', 'text', 'name'),
        field('phone', 'טלפון לשיחה', 'tel', 'tel'),
        field('email', 'אימייל לאישור ולתזכורות', 'email', 'email', true),
        field('note', 'משהו שכדאי שאדע לפני השיחה? (לא חובה)', 'textarea', null, true)),
      h('label', { class: 'mt-check is-quiet' }, h('input', { type: 'checkbox', name: 'quiet' }),
        h('span', { text: 'אני משריינת חצי שעה שקטה לשיחה: לא מהאוטו, לא בין סידורים.' })),
      h('label', { class: 'mt-check' }, h('input', { type: 'checkbox', name: 'consent' }),
        h('span', null, 'אני מסכימה שרועי ייצור איתי קשר בנוגע לשיחה, לפי ', h('a', { class: 'link', href: '/privacy', target: '_blank', rel: 'noopener', text: 'מדיניות הפרטיות' }), '.')),
      h('label', { class: 'mt-hp', 'aria-hidden': 'true' }, 'אתר', h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })),
      err,
      h('button', { type: 'submit', class: 'mt-btn mt-submit', text: 'לקביעת השיחה' }));
    flow.append(h('div', { class: 'mt-step-top' }, h('span', null, h('b', { text: 'פרטים לשיחה' })), h('span', { text: 'נשלחים רק אליי' })), form);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = form.elements;
      var bad = {};
      var name = f.name.value.trim(), phone = f.phone.value.trim(), email = f.email.value.trim();
      if ((name.match(/\p{L}/gu) || []).length < 2) bad.name = 'כתבי שם, כדי שאדע למי אני מתקשר.';
      var digits = phone.replace(/\D/g, '');
      if (!/^\+?[0-9\s\-()]{9,20}$/.test(phone) || digits.length < 9 || digits.length > 15) bad.phone = 'מספר טלפון לא תקין.';
      if (!/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(email)) bad.email = 'לכתובת הזו יישלחו האישור והתזכורות. בדקי שהיא נכונה.';
      ['name', 'phone', 'email'].forEach(function (k) {
        var lab = f[k].closest('.mt-field');
        lab.classList.toggle('is-bad', !!bad[k]);
        var em = lab.querySelector('em');
        em.hidden = !bad[k];
        em.textContent = bad[k] || '';
        if (bad[k]) f[k].setAttribute('aria-invalid', 'true'); else f[k].removeAttribute('aria-invalid');
      });
      f.quiet.closest('.mt-check').classList.toggle('is-bad', !f.quiet.checked);
      f.consent.closest('.mt-check').classList.toggle('is-bad', !f.consent.checked);
      err.hidden = true;
      if (Object.keys(bad).length) { f[Object.keys(bad)[0]].focus(); return; }
      if (!f.quiet.checked || !f.consent.checked) {
        err.textContent = !f.quiet.checked ? 'סמני שתשרייני חצי שעה שקטה. כך השיחה שווה את הזמן של שתינו.' : 'סמני את האישור ליצירת קשר.';
        err.hidden = false;
        return;
      }
      var btn = form.querySelector('.mt-submit');
      btn.disabled = true;
      btn.textContent = 'קובע ביומן…';
      var payload = Object.assign({
        slot: state.slot, contact: { name: name, phone: phone, email: email }, answers: state.answers,
        note: f.note.value.trim(), quiet: true, consent: true, website: f.website.value,
      }, state.source);
      var send = REAL
        ? fetch('/api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
          .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
        : new Promise(function (res) { setTimeout(function () { res({ ok: true, start: state.slot, preview: true }); }, 700); });
      send.then(function (j) {
        if (j && j.ok) {
          state.booked = { start: j.start || state.slot, email: email, phone: phone, name: name };
          save();
          step('booked-' + ref);
          ga('generate_lead', { lead_source: 'meet' });
          paintTrack();
          renderFlow();
          focusTitle('h3');
          go(book);
          return;
        }
        var code = (j && j.error) || 'other';
        step('fail-' + (['taken', 'calendar', 'contact', 'rate'].indexOf(code) !== -1 ? code : 'other'));
        btn.disabled = false;
        btn.textContent = 'לקביעת השיחה';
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
        btn.textContent = 'לקביעת השיחה';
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
    var gcal = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('שיחה עם רועי רומנו, מתכנן פיננסי') + '&dates=' + z(s) + '/' + z(s + 1800000) + '&details=' + encodeURIComponent('רועי מתקשר מהמספר ' + PHONE + '. חצי שעה שקטה.');
    var icsText = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//meet//HE', 'BEGIN:VEVENT', 'UID:meet-' + s + '@romanoinvest.co.il', 'DTSTAMP:' + z(Date.now()), 'DTSTART:' + z(s), 'DTEND:' + z(s + 1800000), 'SUMMARY:שיחה עם רועי רומנו, מתכנן פיננסי', 'DESCRIPTION:רועי מתקשר מהמספר ' + PHONE + '. חצי שעה שקטה.', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    var icsUrl = URL.createObjectURL(new Blob([icsText], { type: 'text/calendar' }));
    flow.append(h('div', { class: 'mt-done' },
      h('h3', { text: 'השיחה נקבעה.' }),
      h('p', { class: 'mt-done-when', text: whenText(b.start) }),
      h('p', { text: 'אני מתקשר אלייך ל-' + b.phone + ' מהמספר ' + PHONE + '. אישור ותזכורות יגיעו ל-' + b.email + '.' }),
      h('ol', null,
        h('li', { text: 'שרייני את חצי השעה ביומן שלך, עכשיו.' }),
        h('li', { text: 'בזמן השיחה: מקום שקט, לא מהאוטו ולא בין סידורים.' })),
      h('div', { class: 'mt-add' },
        h('a', { class: 'mt-btn', href: gcal, target: '_blank', rel: 'noopener', text: 'הוספה ליומן Google' }),
        h('a', { class: 'mt-btn mt-btn-line', href: icsUrl, download: 'שיחה-עם-רועי.ics', text: 'הוספה ליומן אחר (Outlook, אייפון)' }))));
  }

  // the hero button and the track links: smooth, minus the bar
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href^="#"]');
    if (!a || a.getAttribute('href').length < 2) return;
    var t = document.getElementById(a.getAttribute('href').slice(1));
    if (!t || !root.contains(t)) return;
    e.preventDefault();
    go(t);
    if (a.hasAttribute('data-go')) step('go');
  });

  renderFlow();
  paintTrack();
})();
