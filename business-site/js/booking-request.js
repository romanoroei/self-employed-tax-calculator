// "No time fits" under the calendar booking: the same short form on the home page, /check, /compass and /meet (Roei, 5.12).
// It opens inside the booking card, in place of the calendar, with a way back. Name, phone, when it suits them to be
// called back, an optional note. It posts to /api/booking with request:true and the page's own answers, so Roei's
// e-mail carries everything the visitor already filled in and says that no time in his calendar suited them.
// /meet uses it for under 100,000 free too (Roei, 21.12): text replaces wording, askWhen:false drops the callback times.
// Usage: bookingRequest({ voice: 'pl' | 'f', real, payload: () => ({ form, answers, ... }), count, onBack, title: 'h3' | 'h4', button })
(function () {
  var PHONE = '052-8089808';
  // the same keys as CALLBACK in functions/api/booking.js
  var WHEN = [['morning', 'בבוקר'], ['noon', 'בצהריים'], ['afternoon', 'אחר הצהריים'], ['evening', 'בערב'], ['any', 'לא משנה']];
  var WHEN_SAY = { morning: 'בבוקר', noon: 'בצהריים', afternoon: 'אחר הצהריים', evening: 'בערב', any: '' };
  var VOICE = {
    pl: {
      title: 'כתבו מתי נוח לכם, ואחזור אליכם לקבוע שעה.',
      when: 'מתי נוח שאחזור אליכם?',
      note: 'ימים או שעות שנוחים לכם (לא חובה)',
      consent: 'אני מאשר/ת שרועי רומנו יחזור אליי לתיאום השיחה, גם בהודעות WhatsApp, ושהתשובות שמילאתי יישלחו אליו. קראתי את ',
      noWhen: 'בחרו מתי נוח שאחזור אליכם.',
      noName: 'כתבו שם מלא, כדי שאדע למי לחזור.',
      noConsent: 'סמנו את האישור כדי לשלוח.',
      fail: 'הבקשה לא נשלחה. נסו שוב, או התקשרו: ' + PHONE + '.',
      rate: 'נשלחו כבר כמה בקשות מהחיבור הזה. אפשר להתקשר: ' + PHONE + '.',
      offline: 'אין חיבור כרגע. נסו שוב בעוד רגע.',
      sending: 'שולח…',
      done: 'הבקשה אצלי.',
      doneText: function (phone, when) { return 'אחזור אליכם ל-' + phone + (when ? ' ' + when : '') + ' כדי לקבוע שעה לשיחה. התשובות שלכם כבר אצלי.'; },
    },
    f: {
      title: 'כתבי מתי נוח לך, ואחזור אלייך לקבוע שעה.',
      when: 'מתי נוח שאחזור אלייך?',
      note: 'ימים או שעות שנוחים לך (לא חובה)',
      consent: 'אני מאשרת שרועי רומנו יחזור אליי לתיאום השיחה, גם בהודעות WhatsApp, ושהתשובות שמילאתי יישלחו אליו. קראתי את ',
      noWhen: 'בחרי מתי נוח שאחזור אלייך.',
      noName: 'כתבי שם מלא, כדי שאדע למי לחזור.',
      noConsent: 'סמני את האישור כדי לשלוח.',
      fail: 'הבקשה לא נשלחה. נסי שוב, או התקשרי: ' + PHONE + '.',
      rate: 'נשלחו כבר כמה בקשות מהחיבור הזה. אפשר להתקשר: ' + PHONE + '.',
      offline: 'אין חיבור כרגע. נסי שוב בעוד רגע.',
      sending: 'שולחת…',
      done: 'הבקשה אצלי.',
      doneText: function (phone, when) { return 'אחזור אלייך ל-' + phone + (when ? ' ' + when : '') + ' כדי לקבוע שעה לשיחה. התשובות שלך כבר אצלי.'; },
    },
  };

  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      [].concat(arguments[i]).forEach(function (c) { if (c != null && c !== false) el.append(c); });
    }
    return el;
  }

  // the visitor's own details, remembered on this device after a form was sent (Roei, 5.12), so the next booking form
  // opens filled in. Only in this browser (localStorage), never sent anywhere by this; /privacy says so.
  var SAVED = 'ri:contact';
  window.rememberContact = function (form) {
    if (!form || form.dataset.remember) return form;
    form.dataset.remember = '1';
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(SAVED) || '{}') || {}; } catch (e) { saved = {}; }
    ['name', 'phone', 'email'].forEach(function (k) {
      var el = form.elements[k];
      if (el && !el.value && typeof saved[k] === 'string') el.value = saved[k].slice(0, 100);
    });
    return form;
  };
  // called by each form once it was sent: keeps only what passed the form's own checks
  window.keepContact = function (c) {
    try {
      var saved = JSON.parse(localStorage.getItem(SAVED) || '{}') || {};
      ['name', 'phone', 'email'].forEach(function (k) { if (c[k]) saved[k] = String(c[k]).slice(0, 100); });
      localStorage.setItem(SAVED, JSON.stringify(saved));
    } catch (e) { /* private mode: nothing is remembered */ }
  };

  // Cloudflare Turnstile in the booking forms: most visitors see nothing; a doubtful visit gets one box to tick.
  // humanCheck(form) puts it above the button; humanToken(form) gives the token for the server, or '' when the check is
  // blocked or slow (functions/api/booking.js decides). A token works once, so a second try asks for a new one.
  var SITE_KEY = '0x4AAAAAAGxjTPTGrm6jPfen';
  var loading = null;
  function turnstile() {
    loading = loading || new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = function () { if (window.turnstile) ok(window.turnstile); else no(); };
      s.onerror = function () { loading = null; no(); };
      document.head.append(s);
    });
    return loading;
  }
  var checks = new WeakMap();
  window.humanCheck = function (form, key) {
    if (!form || checks.has(form)) return;
    var box = document.createElement('div');
    box.className = 'human-check';
    var submit = form.querySelector('[type="submit"]');
    submit.parentNode.insertBefore(box, submit);
    var c = { token: '', used: false, id: null, api: null, waiting: [] };
    checks.set(form, c);
    turnstile().then(function (api) {
      c.api = api;
      c.id = api.render(box, {
        sitekey: key || SITE_KEY, action: 'booking', language: 'he', appearance: 'interaction-only', size: 'flexible',
        callback: function (t) { c.token = t; c.waiting.splice(0).forEach(function (f) { f(t); }); },
        'expired-callback': function () { c.token = ''; },
        'error-callback': function () { c.token = ''; return true; },
      });
    }).catch(function () { c.waiting.splice(0).forEach(function (f) { f(''); }); });
  };
  window.humanToken = function (form) {
    var c = checks.get(form);
    if (!c) return Promise.resolve('');
    if (c.used && c.api) { c.token = ''; c.api.reset(c.id); }
    c.used = true;
    if (c.token) return Promise.resolve(c.token);
    return new Promise(function (ok) { c.waiting.push(ok); setTimeout(function () { ok(''); }, 20000); });
  };

  window.bookingRequest = function (o) {
    var v = Object.assign({ top: 'תיאום אישי', back: 'חזרה ליומן' }, VOICE[o.voice === 'f' ? 'f' : 'pl'], o.text || {});
    var askWhen = o.askWhen !== false;
    var count = o.count || function () {};
    var Title = o.title || 'h3';
    var box = h('div', { class: 'br' });
    var picked = askWhen ? '' : 'any';

    function focusIn(sel) { var el = box.querySelector(sel); if (el) { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); } }

    function form() {
      var err = h('p', { class: 'br-err', role: 'alert', hidden: true });
      var chips = h('div', { class: 'br-chips', role: 'group', 'aria-label': v.when }, WHEN.map(function (w) {
        return h('button', { type: 'button', class: 'br-chip', 'aria-pressed': String(picked === w[0]), 'data-when': w[0], text: w[1],
          onclick: function (e) {
            picked = w[0];
            chips.querySelectorAll('.br-chip').forEach(function (b) { b.setAttribute('aria-pressed', String(b === e.currentTarget)); });
            chips.classList.remove('is-bad');
          } });
      }));
      function field(name, label, type, auto, opt) {
        return h('label', { class: 'br-field' }, h('span', { text: label }),
          h('input', { name: name, type: type, autocomplete: auto, required: !opt, maxlength: name === 'note' ? '300' : type === 'tel' ? '20' : '60', dir: type === 'tel' ? 'ltr' : null, inputmode: type === 'tel' ? 'tel' : null }));
      }
      var submit = h('button', { type: 'submit', class: o.button || 'button', text: 'שליחה לרועי' });
      var f = h('form', { class: 'br-form', novalidate: true },
        askWhen ? [h('p', { class: 'br-label', 'aria-hidden': 'true', text: v.when }), chips] : null,
        h('div', { class: 'br-pair' }, field('name', 'שם מלא', 'text', 'name'), field('phone', 'טלפון', 'tel', 'tel')),
        o.noNote ? null : field('note', v.note, 'text', 'off', true),
        h('label', { class: 'br-consent' }, h('input', { type: 'checkbox', name: 'consent' }),
          h('span', null, v.consent, h('a', { class: 'link', href: '/privacy', target: '_blank', rel: 'noopener', text: 'מדיניות הפרטיות' }), '.')),
        h('label', { class: 'br-hp', 'aria-hidden': 'true' }, 'אתר', h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })),
        err, submit);
      window.rememberContact(f);
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        if (submit.disabled) return;
        var el = f.elements;
        var name = el.name.value.trim();
        var phone = el.phone.value.trim();
        var digits = phone.replace(/\D/g, '');
        var bad = !picked ? ['when', v.noWhen]
          : (name.match(/\p{L}/gu) || []).length < 2 ? ['name', v.noName]
            : !/^\+?[0-9\s\-()]{9,20}$/.test(phone) || digits.length < 9 || digits.length > 15 ? ['phone', 'מספר הטלפון לא תקין.']
              : !el.consent.checked ? ['consent', v.noConsent] : null;
        ['name', 'phone'].forEach(function (k) { if (bad && bad[0] === k) el[k].setAttribute('aria-invalid', 'true'); else el[k].removeAttribute('aria-invalid'); });
        chips.classList.toggle('is-bad', !!bad && bad[0] === 'when');
        err.hidden = !bad;
        if (bad) {
          err.textContent = bad[1];
          if (bad[0] === 'when') chips.querySelector('.br-chip').focus(); else el[bad[0]].focus();
          return;
        }
        submit.disabled = true;
        submit.textContent = v.sending;
        var payload = Object.assign({}, o.payload(), { request: true, callback: picked, contact: { name: name, phone: phone, email: '' }, note: el.note ? el.note.value.trim() : '', consent: true, wa: 'wa-2026-12-b', website: el.website.value });
        var send = o.real
          ? fetch('/api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
          : new Promise(function (ok) { setTimeout(function () { ok({ ok: true, preview: true }); }, 600); });
        function again(msg) { count('request-fail'); submit.disabled = false; submit.textContent = 'שליחה לרועי'; err.hidden = false; err.textContent = msg; }
        send.then(function (j) {
          if (j && j.ok) {
            window.keepContact({ name: name, phone: phone });
            count('request-sent');
            if (o.onSent) o.onSent();
            done(phone, !!j.preview);
            return;
          }
          again(j && j.error === 'rate' ? v.rate : v.fail);
        }).catch(function () { again(v.offline); });
      });
      return f;
    }

    function done(phone, preview) {
      box.replaceChildren(h('div', { class: 'br-done' },
        h(Title, { class: 'br-title', text: v.done }),
        h('p', { text: v.doneText(phone, WHEN_SAY[picked]) }),
        preview ? h('p', { class: 'br-dry', text: 'תצוגה מקדימה: שום דבר לא נשלח.' }) : null));
      focusIn('.br-title');
    }

    box.append(
      h('div', { class: 'br-top' }, h('span', { text: v.top }),
        h('button', { type: 'button', class: 'br-back', text: v.back, onclick: function () { if (o.onBack) o.onBack(); } })),
      h(Title, { class: 'br-title', text: v.title }),
      v.intro ? h('p', { class: 'br-intro', text: v.intro }) : '',
      form());
    box.focusTitle = function () { focusIn('.br-title'); };
    return box;
  };
})();
