// Roei Romano — site script: reveal on scroll and the lead form.

// ===== Reveal once when an element enters the viewport =====
(() => {
  const targets = document.querySelectorAll('[data-reveal]');
  if (!targets.length) return;
  if (!('IntersectionObserver' in window)) { targets.forEach((el) => el.classList.add('is-in')); return; }
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-in');
      io.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0.08 });
  targets.forEach((el) => io.observe(el));
  // safety net: never leave visible content hidden
  window.addEventListener('load', () => setTimeout(() => {
    targets.forEach((el) => { const r = el.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) el.classList.add('is-in'); });
  }, 2500));
})();

// ===== Phones and tablets: the brand tile opens a side menu of the page's sections =====
// The section links are hidden in the top bar up to 900px, so the brand (logo and name) opens them
// in a panel from the right. Above 900px, or without scripting, the brand stays a plain link.
(() => {
  const brand = document.querySelector('.bar-brand');
  const nav = document.querySelector('.bar-nav');
  if (!brand || !nav) return;
  const small = matchMedia('(max-width: 900px)');
  const cta = document.querySelector('.bar-cta');

  const panel = document.createElement('div');
  panel.className = 'site-menu';
  panel.id = 'site-menu';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'תפריט האתר');
  const top = brand.getAttribute('href') === '#top' ? '#top' : '/';
  panel.innerHTML = `
    <div class="site-menu-back" data-close></div>
    <div class="site-menu-sheet">
      <div class="site-menu-head">
        <a class="site-menu-brand" href="${top}">${brand.querySelector('img').outerHTML}<strong>רועי רומנו</strong></a>
        <button type="button" class="site-menu-close" data-close aria-label="סגירת התפריט"><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.1 1.7L8 6.6l4.9-4.9 1.4 1.4L9.4 8l4.9 4.9-1.4 1.4L8 9.4l-4.9 4.9-1.4-1.4L6.6 8 1.7 3.1z"/></svg></button>
      </div>
      <nav class="site-menu-links" aria-label="נושאי האתר"></nav>
    </div>`;
  const list = panel.querySelector('.site-menu-links');
  [...nav.querySelectorAll('a')].forEach((a) => {
    const link = document.createElement('a');
    link.href = a.getAttribute('href');
    link.innerHTML = `<span>${a.textContent}</span><span class="v" aria-hidden="true">←</span>`;
    list.append(link);
  });
  if (cta) {
    const go = document.createElement('a');
    go.className = 'site-menu-cta';
    go.href = cta.getAttribute('href');
    go.textContent = cta.dataset.menuLabel || 'לתיאום שיחת התאמה'; // a page can name its own (the questionnaire: מילוי שאלון)
    list.append(go);
  }
  document.body.append(panel);
  const sheet = panel.querySelector('.site-menu-sheet');
  const focusables = () => [...sheet.querySelectorAll('a, button')];

  const open = () => {
    panel.hidden = false;
    document.documentElement.classList.add('menu-open');
    brand.setAttribute('aria-expanded', 'true');
    focusables()[0].focus();
  };
  const close = (focusBrand) => {
    if (panel.hidden) return;
    panel.hidden = true;
    document.documentElement.classList.remove('menu-open');
    brand.setAttribute('aria-expanded', 'false');
    if (focusBrand) brand.focus();
  };
  const sync = () => {
    if (small.matches) {
      brand.setAttribute('aria-controls', 'site-menu');
      brand.setAttribute('aria-expanded', String(!panel.hidden));
      brand.setAttribute('aria-label', 'פתיחת תפריט האתר');
    } else {
      close(false);
      ['aria-controls', 'aria-expanded', 'aria-label'].forEach((n) => brand.removeAttribute(n));
    }
  };
  sync();
  small.addEventListener('change', sync);

  brand.addEventListener('click', (e) => {
    if (!small.matches) return;
    e.preventDefault();
    open();
  });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) { close(true); return; }
    const link = e.target.closest('.site-menu-links a, .site-menu-brand');
    if (!link) return;
    close(false);
    // a section on this page: the link was hidden mid-click, so scroll there ourselves
    const hash = link.getAttribute('href');
    if (hash === '#top') { e.preventDefault(); requestAnimationFrame(goToPageTop); return; }
    const target = hash.startsWith('#') && document.getElementById(hash.slice(1));
    if (!target) return;
    e.preventDefault();
    history.pushState(null, '', hash);
    // wait a frame: the page is still locked from the open menu until the next layout
    requestAnimationFrame(() => goToSection(target));
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.key !== 'Tab') return;
    // keep Tab inside the open menu
    const items = focusables();
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
})();

// ===== The gaps keep closing: bars (and the share prices) loop while the section is on screen =====
(() => {
  const box = document.querySelector('.arb');
  if (!box) return;
  const bars = [...box.querySelectorAll('.arb-bar')].map((el) => {
    const css = getComputedStyle(el);
    const label = el.querySelector('span');
    return {
      el, label,
      from: parseFloat(css.getPropertyValue('--from')), to: parseFloat(css.getPropertyValue('--to')),
      p0: label && label.dataset.priceFrom ? parseFloat(label.dataset.priceFrom) : null,
      p1: label && label.dataset.priceTo ? parseFloat(label.dataset.priceTo) : null,
    };
  });
  // one cycle: hold open, close, hold closed, reopen
  const CYCLE = 6400;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const phase = (ms) => {
    const t = ms % CYCLE;
    if (t < 800) return 0;
    if (t < 2600) return ease((t - 800) / 1800);
    if (t < 3800) return 1;
    if (t < 5600) return 1 - ease((t - 3800) / 1800);
    return 0;
  };
  const draw = (k) => bars.forEach((b) => {
    b.el.style.width = `${(b.from + (b.to - b.from) * k) * 100}%`;
    if (b.p0 !== null) b.label.textContent = `${(b.p0 + (b.p1 - b.p0) * k).toFixed(2)} ₪`;
  });
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('a11y-still');

  let running = false, start = 0, frame = 0;
  const tick = (now) => {
    if (!running) return;
    if (still()) { draw(1); running = false; return; }
    if (!start) start = now;
    draw(phase(now - start));
    frame = requestAnimationFrame(tick);
  };
  const play = () => { if (!running) { running = true; frame = requestAnimationFrame(tick); } };
  const stop = () => { running = false; cancelAnimationFrame(frame); };

  draw(still() ? 1 : 0);
  if (!('IntersectionObserver' in window)) { play(); return; }
  new IntersectionObserver(([e]) => (e.isIntersecting ? play() : stop()), { threshold: 0.2 }).observe(box);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stop(); return; }
    const r = box.getBoundingClientRect();
    if (r.top < innerHeight && r.bottom > 0) play();
  });
  // re-check when the accessibility menu toggles animations
  new MutationObserver(() => { if (still()) { stop(); draw(1); } else { const r = box.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) play(); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
})();

// ===== Audience tabs: one panel at a time (all panels show when scripting is off) =====
(() => {
  // only the audience tabs: the market tile has tabs of its own (js/market.js), and taking those too
  // left every audience panel closed when the page opened
  const tabs = [...document.querySelectorAll('.clients [role="tab"]')];
  if (!tabs.length) return;
  const select = (tab, focus) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    if (focus) tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      // right-to-left: ArrowLeft moves forward
      const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      select(tabs[(i + step + tabs.length) % tabs.length], true);
    });
  });
  select(tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0]);
})();

// ===== Links to a section land with its heading right under the top bar =====
// The sections have generous top padding, so the browser's own jump leaves the heading far down the screen.
// On desktop the page is zoomed to 90% (site.css): layout offsets are page pixels, scrolling and the window are screen pixels.
const pageZoom = () => document.body.getBoundingClientRect().width / document.body.offsetWidth || 1;
function pageTop(element) {
  let y = 0;
  // layout offsets: a heading that has not faded in yet is still moved by a transform
  for (let node = element; node; node = node.offsetParent) y += node.offsetTop;
  return y;
}
function landingPoint(section) {
  // a part inside a section (like "מה מקבלים", #value) lands on its own top
  if (section.tagName !== 'SECTION') return section;
  // the photo starts with this tile, above "נעים להכיר" on phones and beside it on desktop: show all of it
  if (section.id === 'about') return section.querySelector('.about-text');
  // a section with a small label over its heading lands on the label (the approach, Roei 2026-11-13)
  // and so does one that marks its own landing point, like the year-end stamp over the Hachshara offer
  const kicker = section.querySelector('.section-kicker, [data-land]');
  if (kicker) return kicker;
  return section.querySelector('h2') || section;
}
function sectionTop(section) {
  const bar = document.querySelector('.topbar').offsetHeight;
  if (section.id === 'contact') {
    // the form is the destination: center it in the space under the bar, with its words, when both fit.
    // When they do not (phones), the card starts just under the bar, its white edge showing above
    // "בואו נעשה סדר, יחד", and the form follows on scrolling.
    const room = window.innerHeight / pageZoom() - bar;
    const coupon = section.querySelector('.coupon');
    if (coupon.offsetHeight > room || window.innerWidth <= 700) return pageTop(coupon) - bar - 12;
    // never above the section itself: on a tall screen the grey strip of the section before stayed in view (Roei, 11.12)
    return Math.max(pageTop(section) - bar, pageTop(coupon) - bar - Math.max(16, (room - coupon.offsetHeight) / 2));
  }
  return pageTop(landingPoint(section)) - bar - 16;
}
// The #top target is the sticky bar itself, which is always on screen, so the browser's jump would not move the page.
function goToPageTop() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('a11y-still');
  window.scrollTo({ top: 0, behavior: still ? 'instant' : 'smooth' });
  if (location.hash) history.pushState(null, '', location.pathname + location.search);
}
// The booking card answers the click with a gold pulse (Roei, 14.12): at the foot of the home page the card is already
// in view and the page cannot move, so without it a "קביעת שיחה" or "לתיאום שיחת התאמה" click looked broken.
function callOutBooking(section) {
  const coupon = section.id === 'contact' && section.querySelector('.coupon');
  if (!coupon) return;
  coupon.classList.remove('is-called');
  void coupon.offsetWidth;
  coupon.classList.add('is-called');
  setTimeout(() => coupon.classList.remove('is-called'), 1900);
}
function goToSection(section, instant) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('a11y-still');
  const top = sectionTop(section) * pageZoom();
  // how far the page can actually go: near the foot it stops short of the target
  const reach = Math.min(top, document.documentElement.scrollHeight - window.innerHeight);
  if (Math.abs(window.scrollY - reach) < 24) { if (!instant) callOutBooking(section); if (Math.abs(window.scrollY - top) < 2) return; }
  else if (!instant) {
    if (still || !('onscrollend' in window)) setTimeout(() => callOutBooking(section), still ? 0 : 700);
    else window.addEventListener('scrollend', () => callOutBooking(section), { once: true });
  }
  window.scrollTo({ top, behavior: instant || still ? 'instant' : 'smooth' });
  if (instant || still) return;
  // images loading on the way can move the page; a visitor who scrolled away on their own stays where they are
  const settle = () => {
    const off = window.scrollY - sectionTop(section) * pageZoom();
    if (Math.abs(off) > 2 && Math.abs(off) < 400) window.scrollTo({ top: sectionTop(section) * pageZoom(), behavior: 'instant' });
  };
  if ('onscrollend' in window) window.addEventListener('scrollend', settle, { once: true });
  else setTimeout(settle, 1200);
}
const sectionOf = (hash) => {
  const target = hash.length > 1 && document.getElementById(hash.slice(1));
  return target && (target.tagName === 'SECTION' || target.hasAttribute('data-nav-part')) ? target : null;
};
document.addEventListener('click', (e) => {
  const link = e.target.closest('a[href="#top"]');
  if (!link || e.defaultPrevented) return;
  e.preventDefault();
  goToPageTop();
  // keyboard users continue from the top, not from a link far down the page
  document.querySelector('.bar-brand')?.focus({ preventScroll: true });
});
document.addEventListener('click', (e) => {
  const link = e.target.closest('a[href^="#"]');
  const section = link && !e.defaultPrevented && sectionOf(link.getAttribute('href'));
  if (!section) return;
  e.preventDefault();
  history.pushState(null, '', link.getAttribute('href'));
  goToSection(section);
  // keyboard users continue from the section they chose
  const heading = section.querySelector('h2');
  if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
});
// arriving from another page: the browser makes the jump itself, and repeats it until the page has loaded,
// so tell it where to land (scroll-padding on html already leaves room for the top bar)
if (sectionOf(location.hash)) {
  const land = () => {
    const section = sectionOf(location.hash);
    if (section) section.style.scrollMarginTop = `${pageTop(section) - document.querySelector('.topbar').offsetHeight - 16 - sectionTop(section)}px`;
  };
  land();
  window.addEventListener('load', land);
}

// Anonymous totals (functions/api/count.js). Only the label is sent; a failed count never blocks anything.
const countClick = (label) => { try { navigator.sendBeacon('/api/count', label); } catch { /* counting is optional */ } };
// Where a visit came from, among search and AI engines only (src:<engine>), counted once per visit. The engine is kept
// for the visit so a contact counts again as lead:<engine>: is traffic from Google or ChatGPT turning into leads?
// Only the engine name is kept or sent, never the address, the search or anything about the visitor.
const ENGINES = [['chatgpt', /(^|\.)(chatgpt\.com|openai\.com)$/], ['perplexity', /(^|\.)perplexity\.ai$/], ['gemini', /^gemini\.google\.com$/],
  ['copilot', /^copilot\.microsoft\.com$/], ['claude', /(^|\.)claude\.ai$/], ['google', /(^|\.)google\.[a-z.]+$/], ['bing', /(^|\.)bing\.com$/], ['duckduckgo', /(^|\.)duckduckgo\.com$/]];
const visitEngine = (() => {
  let engine = '';
  try { engine = sessionStorage.getItem('src-engine') || ''; } catch { /* storage blocked */ }
  if (engine) return engine;
  let host = '';
  try { host = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* no referrer */ }
  const utm = (new URLSearchParams(location.search).get('utm_source') || '').toLowerCase();
  if (host === location.hostname) return '';
  const hit = ENGINES.find(([, re]) => re.test(host) || re.test(utm));
  if (!hit) return '';
  try { sessionStorage.setItem('src-engine', hit[0]); } catch { /* storage blocked */ }
  countClick(`src:${hit[0]}`);
  return hit[0];
})();
const countLead = () => { if (visitEngine) countClick(`lead:${visitEngine}`); };
// Which page and which button led to the call booking (9.12.2026): a link to the home #contact remembers its place for the
// visit (page slug and button, never anything about the visitor), counted once as contact-link:<place> when it carries no
// data-cta of its own, and sent with the booking so the e-mail and the sheet say where it came from.
const pageSlug = () => (location.pathname.replace(/\.html$/, '').replace(/^\/+|\/+$/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)) || 'home';
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href$="#contact"]');
  if (!a) return;
  const href = a.getAttribute('href');
  if (href !== '#contact' && href !== '/#contact') return;
  const place = (a.dataset.cta || `${pageSlug()}-${a.classList.contains('bar-cta') ? 'bar' : a.classList.contains('site-menu-cta') ? 'menu' : a.classList.contains('foot-book') ? 'footer' : 'link'}`).replace(/[^a-z0-9-]/g, '').slice(0, 50);
  try { sessionStorage.setItem('contact-from', place); } catch { /* storage blocked */ }
  if (!a.dataset.cta && !a.dataset.count) countClick(`contact-link:${place}`);
});
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="tel:"], a[href^="mailto:"], a[href*="wa.me/"], a[data-count], a[data-subscribe], a[data-cta]');
  if (!a) return;
  // which call to action on which page (knowledge-mid-whatsapp...), on top of the contact total below
  if (a.dataset.cta) countClick(`cta:${a.dataset.cta}`);
  // the fixed phone button: which page it was pressed on, on top of the WhatsApp total below
  if (a.dataset.float) countClick(`float:${a.dataset.float}`);
  if (a.dataset.cta && !/^(?:tel:|mailto:|https:\/\/wa\.me\/)/.test(a.getAttribute('href'))) return;
  if (a.dataset.subscribe) countClick(`subscribe:${a.dataset.subscribe}`);
  else if (a.dataset.count) countClick(a.dataset.count);
  else if (a.href.startsWith('tel:')) countClick('contact:phone');
  else if (a.href.startsWith('mailto:')) countClick('contact:email');
  else countClick('contact:whatsapp');
  countLead();
});

// ===== Home page strip and the calendar's countdown, worked out from today's date =====
// The main tile teases the calculator, and in November and December counts down to 31.12. Today counts as a day.
// Without scripting it stays a plain link.
(() => {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  // the months with a deadline: March for the year's documents, November and December for deposits
  const until = month === 2 ? [3, 31] : month >= 10 ? [12, 31] : null;
  const start = new Date(year, month, today.getDate());
  const days = until ? Math.round((new Date(year, until[0] - 1, until[1]) - start) / 86400000) + 1 : 0;
  const left = days === 1 ? 'יום אחרון' : days === 2 ? 'עוד יומיים' : `עוד ${days} ימים`;
  const date = until ? `${until[1]}.${until[0]}` : '';

  const tile = document.querySelector('[data-now]');
  if (tile && month >= 10) {
    const text = days <= 7
      ? { title: 'שבוע אחרון. <em>מה שלא תפקידו עד 31.12, מס הכנסה ישמח לקחת.</em>', go: 'בודק עכשיו' }
      : days <= 21
      ? { title: `עצמאי? <em>${days} ימים</em> להחליט אם הכסף הולך לחיסכון שלך או למס הכנסה.`, go: 'תראו לי את המספר' }
      : { title: 'עצמאים, אין לכם מעסיק שיפקיד בשבילכם. <em>יש לכם עד 31.12.</em>', go: 'כמה אחסוך?' };
    tile.querySelector('[data-now-title]').innerHTML = text.title;
    tile.querySelector('[data-now-go]').textContent = text.go;
    // the countdown sits beside both the fund strip and this tile, so it is found on the page, not in the tile
    document.querySelector('[data-now-days]').textContent = days;
    document.querySelector('[data-now-unit]').textContent = days === 1 ? 'יום' : 'ימים';
    document.querySelector('[data-now-when]').hidden = false;
  }

  // the investment provident fund reminder: November and December, while the year's ceiling can still be used
  const investStrip = document.querySelector('[data-invest-strip]');
  if (investStrip && month >= 10) investStrip.hidden = false;
  // the ceiling shown beside it belongs to one year: from January it waits for the new figure
  const investCap = investStrip?.querySelector('[data-cap-year]');
  if (investCap && String(year) !== investCap.dataset.capYear) investCap.remove();

  const monthFocus = document.querySelector(`#m${month + 1} .cal-focus`);
  if (monthFocus && until) {
    const badge = document.createElement('span');
    badge.className = 'cal-until';
    badge.textContent = `${left}, עד ${date}`;
    monthFocus.append(' ', badge);
  }
})();

// ===== Lead form: sent to our own function (functions/api/contact.js), which checks it and sends it by e-mail and to Sheets =====
(() => {
  const form = document.getElementById('lead-form');
  if (!form) return;
  const LIVE = ['romanoinvest.co.il', 'www.romanoinvest.co.il'].includes(location.hostname);
  const status = document.getElementById('form-status');
  const button = form.querySelector('button[type="submit"]');
  const ERROR = 'אירעה שגיאה בשליחה, והפרטים לא נשלחו. אפשר לנסות שוב, או להתקשר ישירות: 052-8089808.';
  // the topics are checkboxes, and at least one is needed
  const goals = [...form.querySelectorAll('input[name="מטרה"]')];
  const NO_GOAL = 'סמנו לפחות נושא אחד שתרצו לבדוק.';
  goals.forEach((g) => g.addEventListener('change', () => {
    if (goals.some((x) => x.checked) && status.textContent === NO_GOAL) { status.className = 'form-status'; status.textContent = ''; }
  }));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!button.disabled && goals.length && !goals.some((g) => g.checked)) {
      status.className = 'form-status error';
      status.textContent = NO_GOAL;
      goals[0].focus();
      return;
    }
    if (button.disabled || !form.reportValidity()) return;
    status.className = 'form-status';
    status.textContent = '';
    const el = form.elements;
    const payload = {
      form: 'home',
      contact: { name: el['שם מלא'].value, phone: el['טלפון'].value, email: el['אימייל'].value },
      goals: goals.filter((g) => g.checked).map((g) => g.value),
      consent: el['הסכמה'].checked,
      marketing: el['הסכמה לדיוור'].checked,
      website: el.website ? el.website.value : '',
    };
    // previews and local copies never send
    if (!LIVE) { status.className = 'form-status success'; status.textContent = 'בדיקה בלבד: הטופס תקין ולא נשלח.'; return; }
    button.disabled = true;
    button.textContent = 'שולח...';
    try {
      const res = await fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        status.className = 'form-status error';
        status.textContent = res.status === 400 && body.error === 'contact' ? 'נא לבדוק את השם ומספר הטלפון.' : res.status === 429 ? 'נשלחו כבר כמה פניות מהחיבור הזה בשעה האחרונה. אפשר להתקשר ישירות: 052-8089808.' : ERROR;
        return;
      }
      form.reset();
      status.className = 'form-status success';
      status.textContent = 'הפרטים נשלחו. אחזור אליכם בהקדם.';
      countClick('contact:form');
      countLead();
    } catch (err) {
      status.className = 'form-status error';
      status.textContent = ERROR;
    } finally {
      button.disabled = false;
      button.textContent = 'לשליחת הפרטים';
    }
  });
})();

// ===== Home page: a call booked straight into my calendar (functions/api/booking.js with form:'home', the calendar of /meet) =====
// Three short questions, then a day and a time (five days, three more on request), then the details. The old form above
// stays as the fallback: when the calendar does not load or is full, and for "no time fits" (Roei, 5.12).
(() => {
  const box = document.querySelector('[data-home-booking]');
  const form = document.getElementById('lead-form');
  if (!box || !form || !window.fetch || !window.Intl) return;
  const LIVE = ['romanoinvest.co.il', 'www.romanoinvest.co.il'].includes(location.hostname);
  const params = new URLSearchParams(location.search);
  // a branch preview uses the real calendar with ?live=1; otherwise previews show made-up times and send nothing
  const REAL = LIVE || (/\.romanoinvest-git\.pages\.dev$/.test(location.hostname) && params.get('live') === '1');
  const TZ = 'Asia/Jerusalem';
  const PHONE = '052-8089808';
  const DAYS_FIRST = 5;
  const DAYS_MORE = 3;
  // the questions: the topic, a question that belongs to that topic (Roei, 5.12), the status (not for employers or
  // retirement, where the topic already says it) and when. The keys and answers match HOME_QUESTIONS in booking.js.
  // the same brackets as the site questionnaire /check (Roei, 5.12: one scale across the site)
  const AMOUNTS = [['50to150', '50 עד 150 אלף ₪'], ['150to300', '150 עד 300 אלף ₪'], ['300to600', '300 עד 600 אלף ₪'], ['600to1200', '600 אלף עד 1.2 מיליון ₪'], ['over1200', 'מעל 1.2 מיליון ₪']];
  const NEED = { key: 'need', title: 'על מה נדבר?', opts: [['cash', 'כסף פנוי להשקעה'], ['pension', 'פנסיה וביטוחים'], ['study', 'קרן השתלמות והטבות מס'], ['employer', 'הסדר פנסיוני לעובדים'], ['retire', 'לקראת פרישה וגיל שלישי'], ['all', 'תמונה מלאה של הכול']] };
  const DETAIL = {
    cash: { key: 'amount', title: 'על איזה סכום מדובר?', opts: AMOUNTS },
    pension: { key: 'focus', title: 'מה הכי חשוב לכם לבדוק?', opts: [['fees', 'דמי ניהול ותשואות'], ['cover', 'הכיסויים הביטוחיים'], ['monthly', 'כמה פנסיה אקבל'], ['unknown', 'לא בטוחים מה יש לנו']] },
    study: { key: 'study', title: 'מה הסטטוס של קרן ההשתלמות?', opts: [['check', 'יש קרן, רוצים לבדוק אותה'], ['liquid', 'הקרן נזילה, מה עושים איתה'], ['none', 'עצמאי/ת בלי קרן'], ['track', 'לבחור מסלול השקעה']] },
    employer: { key: 'staff', title: 'כמה עובדים יש בעסק?', opts: [['s1', 'עד 5'], ['s2', '6 עד 20'], ['s3', '21 עד 50'], ['s4', 'מעל 50']] },
    retire: { key: 'retire', title: 'מתי הפרישה?', opts: [['done', 'כבר פרשתי'], ['y1', 'בשנה הקרובה'], ['y1to3', 'בעוד שנה עד שלוש שנים'], ['y3plus', 'בעוד יותר משלוש שנים'], ['unknown', 'עדיין לא החלטתי']] },
    all: { key: 'total', title: 'מה סדר הגודל של החסכונות?', opts: AMOUNTS },
  };
  const STATUS = { key: 'status', title: 'מה המצב שלכם היום?', opts: [['employee', 'שכיר/ה'], ['self', 'עצמאי/ת'], ['both', 'שכיר/ה וגם עצמאי/ת'], ['employer', 'מעסיק/ה עובדים'], ['retired', 'פנסיונר/ית']] };
  const WHEN = { key: 'when', title: 'מתי רוצים לטפל בזה?', opts: [['now', 'כמה שיותר מוקדם'], ['soon', 'בחודשים הקרובים'], ['look', 'בודקים כיוון']] };
  const ALL_QS = [NEED, ...Object.values(DETAIL), STATUS, WHEN];
  const flow = () => {
    if (CLIENT || st.direct) return []; // an existing client, or straight to the calendar from the top of the page
    const n = st.answers.need;
    if (!n) return [NEED, DETAIL.cash, STATUS, WHEN]; // four steps until the topic is known
    return [NEED, DETAIL[n], ...(n === 'employer' || n === 'retire' ? [] : [STATUS]), WHEN];
  };
  // the topic, as a checkbox of the old form (for "no time fits" and the fallback)
  const GOAL = { cash: ['פתרון לכסף פנוי'], pension: ['פנסיה', 'ביטוחים'], study: ['קרן השתלמות'], employer: ['הסדר פנסיוני לעובדים'], retire: ['לקראת פרישה', 'גיל שלישי ודיור מוגן'], all: ['תמונה מלאה של הכול'] };
  const sayBooking = document.querySelector('[data-say-booking]');
  const sayForm = document.querySelector('[data-say-form]');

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
  // the same card on /book, the link Roei sends a client on WhatsApp (6.12): its own counters (wa:*) and ref=wa
  // existing clients (6.12): /book-a-meeting (data-home-booking="client", 9.12) or the older /book?client=1 go straight to the
  // calendar, no questions (ref=client, client:*)
  const VIA = box.dataset.homeBooking === 'client' ? 'client' : box.dataset.homeBooking === 'wa' ? (params.get('client') === '1' ? 'client' : 'wa') : 'home';
  const CLIENT = VIA === 'client';
  const REF = VIA === 'home' ? {} : { ref: VIA };
  // the button that brought the visitor here (see contact-link above), only for the home page booking
  const FROM = (() => { if (VIA !== 'home') return ''; try { return (sessionStorage.getItem('contact-from') || '').replace(/[^a-z0-9-]/g, '').slice(0, 50); } catch { return ''; } })();
  const fromTag = FROM ? { from: FROM } : {};
  const countFrom = () => { if (FROM) countClick(`from:${FROM}`); };
  const count = (label) => countClick(VIA + ':' + label);

  const st = { q: 0, answers: {}, slots: null, day: null, more: false, slot: null, booked: null, started: false, request: false, direct: false };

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

  // the booking or the old form: one of them is shown, and the text beside it matches
  function show(booking) {
    box.hidden = !booking;
    form.hidden = booking;
    if (sayBooking) sayBooking.hidden = !booking;
    if (sayForm) sayForm.hidden = booking;
  }
  function checkGoals() {
    const want = GOAL[st.answers.need] || [];
    form.querySelectorAll('input[name="מטרה"]').forEach((g) => { if (want.includes(g.value)) g.checked = true; });
  }
  // "no time fits" opens the old form, with a way back to the calendar
  const back = h('button', { type: 'button', class: 'hb-link hb-back-cal', hidden: true, onclick: () => { back.hidden = true; show(true); focusIn('.hb-title'); } }, 'חזרה ליומן');
  form.prepend(back);
  function openForm(fromCalendar) {
    checkGoals();
    back.hidden = !fromCalendar;
    show(false);
    const first = form.querySelector('input:not([type="hidden"]):not([tabindex="-1"])');
    if (first) first.focus({ preventScroll: true });
    form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // the topic chosen stays on top through the next questions, the calendar and the details (Roei, 5.12);
  // its place is kept from the first question, so nothing moves when it appears
  const topicText = h('b');
  const topic = h('p', { class: 'hb-topic' }, h('span', { text: 'על מה נדבר: ' }), topicText);
  const stage = h('div', { class: 'hb-stage', 'aria-live': 'polite' });
  box.append(topic, stage);
  function paintTopic() {
    const opt = NEED.opts.find(([v]) => v === st.answers.need);
    topicText.textContent = opt ? opt[1] : '';
    topic.classList.toggle('is-empty', !opt || (st.q === 0 && !st.booked));
    topic.hidden = CLIENT;
    box.classList.toggle('is-direct', st.direct); // straight to the calendar: phones drop the empty topic line
  }
  // the chosen topic rises from its button into the line on top (Roei, 11.12)
  function riseTopic(from) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('a11y-still');
    if (still || topic.classList.contains('is-empty') || !topic.animate) return;
    const to = topic.getBoundingClientRect();
    const z = pageZoom(); // screen pixels to page pixels on the zoomed desktop
    const dy = (from.top + from.height / 2 - (to.top + to.height / 2)) / z;
    const dx = (from.right - to.right) / z;
    topic.animate([
      { transform: `translate(${dx}px, ${dy}px)`, opacity: 0.2, boxShadow: '0 0 0 2px #C9B772' },
      { opacity: 1, offset: 0.35 },
      { transform: 'translate(0, 0)', opacity: 1, boxShadow: '0 0 0 2px rgba(201, 183, 114, 0)' },
    ], { duration: 650, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    topicText.animate([{ color: '#F1F1EE' }, { color: '#F1F1EE', offset: 0.6 }, { color: '#C9B772' }], { duration: 900, easing: 'ease-out' });
  }
  const focusIn = (sel) => { const el = stage.querySelector(sel); if (el) { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); } };

  function question(i) {
    const qs = flow();
    const q = typeof i === 'object' ? i : qs[i];
    if (typeof i === 'object') i = 1;
    return h('div', { class: 'hb-q' },
      h('p', { class: 'hb-step' }, h('span', { text: `שאלה ${i + 1} מתוך ${qs.length}` }),
        i > 0 ? h('button', { type: 'button', class: 'hb-link', onclick: () => { st.q = i - 1; paint(); focusIn('.hb-title'); } }, 'חזרה') : null),
      h('h3', { class: 'hb-title', text: q.title }),
      h('div', { class: 'hb-opts' + (q.opts.length > 5 ? ' hb-opts-2' : ''), role: 'group', 'aria-label': q.title },
        q.opts.map(([v, label]) => h('button', { type: 'button', class: 'hb-opt', 'aria-pressed': String(st.answers[q.key] === v),
          onclick: (e) => {
            if (!st.started) { st.started = true; count('start'); }
            if (q.key === 'need' && st.answers.need !== v) st.answers = {}; // another topic: its own follow-up
            st.answers[q.key] = v;
            count('q-' + q.key);
            st.q = qs.indexOf(q) + 1;
            const from = q.key === 'need' ? e.currentTarget.getBoundingClientRect() : null;
            paint();
            if (from) riseTopic(from);
            focusIn('.hb-title');
          } }, label))));
  }

  // no jumps (Roei, 5.12): the questions keep the height of the tallest question, and the calendar and the details
  // share the height of the taller of the two; measured off screen, again when the window changes size
  let phase = 'q';
  let qHeight = 0;
  let calHeight = 0;
  function setPhase(p) { phase = p; const v = p === 'q' ? qHeight : calHeight; stage.style.minHeight = v ? v + 'px' : ''; }
  function measure(makers) {
    const probe = h('div', { class: 'hb-probe', 'aria-hidden': 'true', inert: true });
    stage.append(probe);
    let tallest = 0;
    makers.forEach((make) => { probe.replaceChildren(make()); tallest = Math.max(tallest, probe.offsetHeight + 1); }); // +1: offsetHeight rounds a fraction down
    probe.remove();
    return tallest;
  }
  function measureCal() {
    if (!Array.isArray(st.slots) || !st.slots.length) { calHeight = 0; return; }
    const keep = { slot: st.slot, more: st.more, day: st.day };
    st.more = true;
    const a = measure([picker]);
    st.slot = keep.slot || st.slots[0];
    const b = measure([details]);
    Object.assign(st, keep);
    calHeight = Math.max(a, b); // "no time fits" grows the card when opened, so it does not reserve empty space (Roei, 9.12)
    // on a phone the calendar keeps its own height, with no empty space under it; the details grow the card (Roei, 1.1.2027)
    if (matchMedia('(max-width: 640px)').matches) calHeight = a;
  }
  function fixHeight() {
    if (st.booked || st.sent) return; // after sending, the card keeps the height of its content
    stage.style.minHeight = '';
    qHeight = measure(ALL_QS.map((q) => () => question(q)));
    measureCal();
    setPhase(phase);
  }

  function picker() {
    const days = new Map();
    st.slots.forEach((s) => { const k = fmt(s, { year: 'numeric', month: '2-digit', day: '2-digit' }); if (!days.has(k)) days.set(k, []); days.get(k).push(s); });
    const all = [...days].slice(0, DAYS_FIRST + DAYS_MORE);
    if (!st.day || !all.some(([k]) => k === st.day)) st.day = all[0][0];
    if (all.findIndex(([k]) => k === st.day) >= DAYS_FIRST) st.more = true;
    const times = h('div', { class: 'hb-times', role: 'group', 'aria-label': 'שעות פנויות' });
    const paintTimes = () => times.replaceChildren(...days.get(st.day).map((s) => h('button', { type: 'button', class: 'hb-time', 'aria-label': whenText(s), text: timeOf(s),
      onclick: () => { st.slot = s; count('slot'); paint(); focusIn('.hb-chosen b'); } })));
    const shown = st.more ? all : all.slice(0, DAYS_FIRST);
    const row = h('div', { class: 'hb-days', role: 'group', 'aria-label': 'ימים' },
      shown.map(([k, list]) => h('button', { type: 'button', class: 'hb-day', 'aria-pressed': String(k === st.day),
        onclick: (e) => { st.day = k; row.querySelectorAll('.hb-day:not(.hb-day-more)').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); count('day'); paintTimes(); } },
      h('b', { text: fmt(list[0], { weekday: 'short' }) }), h('span', { text: fmt(list[0], { day: 'numeric', month: 'numeric' }) }))),
      !st.more && all.length > DAYS_FIRST ? h('button', { type: 'button', class: 'hb-day hb-day-more', onclick: () => { st.more = true; count('days-more'); paint(); focusIn(`.hb-day:nth-child(${DAYS_FIRST + 1})`); } },
        h('span', { text: '+' }), h('b', { text: `עוד ${Math.min(DAYS_MORE, all.length - DAYS_FIRST)} ימים` })) : null);
    paintTimes();
    return h('div', { class: 'hb-cal' },
      // no "בוחרים יום ושעה" over the title: the title says it (Roei, 11.12); the row keeps "חזרה" in its place
      CLIENT || st.direct ? null : h('p', { class: 'hb-step' }, h('span'),
        h('button', { type: 'button', class: 'hb-link', onclick: () => { st.q = flow().length - 1; paint(); focusIn('.hb-title'); } }, 'חזרה')),
      h('h3', { class: 'hb-title', text: CLIENT ? 'בחרו מועד לשיחה' : 'בחרו מועד לשיחת התאמה' }),
      row, times,
      h('p', { class: 'hb-note', text: 'השעות הפנויות ביומן שלי, לפי שעון ישראל.' }),
      h('p', { class: 'hb-nofit' }, 'לא מצאתם שעה? ',
        h('button', { type: 'button', class: 'hb-link', onclick: () => { count('nofit'); if (!window.bookingRequest) { openForm(true); return; } st.request = true; paint(); focusIn('.br-title'); } }, 'כתבו לי ונתאם אישית')));
  }

  // "no time fits": the short form of js/booking-request.js inside the card, with everything answered so far (Roei, 5.12)
  function utmTags() {
    const src = {};
    ['utm_source', 'utm_medium', 'utm_campaign'].forEach((k) => { const v = (params.get(k) || '').replace(/[^A-Za-z0-9_.\-]/g, '').slice(0, 60); if (v) src[k] = v; });
    return src;
  }
  function request() {
    return window.bookingRequest({
      voice: 'pl', real: REAL, title: 'h3',
      payload: () => ({ form: 'home', answers: Object.fromEntries(flow().map((q) => [q.key, st.answers[q.key]]).filter(([, v]) => v)), ...REF, ...fromTag, ...utmTags() }),
      count: (label) => { count(label); if (label === 'request-sent') { st.sent = true; stage.style.minHeight = ''; countLead(); countFrom(); if (LIVE && window.dataLayer) (function () { window.dataLayer.push(arguments); })('event', 'generate_lead', { lead_source: VIA + '_request', ...(FROM ? { lead_from: FROM } : {}) }); } },
      onBack: () => { st.request = false; paint(); focusIn('.hb-title'); },
    });
  }

  function details() {
    const err = h('p', { class: 'hb-err', role: 'alert', hidden: true });
    const field = (name, label, type, auto, opt) => h('label', { class: 'hb-field' }, h('span', { class: 'visually-hidden', text: label }),
      h('input', { name, type, placeholder: label, autocomplete: auto, required: !opt, maxlength: name === 'note' ? '400' : type === 'tel' ? '20' : '100', dir: type === 'tel' || type === 'email' ? 'ltr' : null, inputmode: type === 'tel' ? 'tel' : null }));
    // the button says what it does, with the time chosen; the time itself stands out on a light card (Roei, 13.12)
    const cta = `כן, נדבר ב${fmt(st.slot, { weekday: 'long' })} ב-${timeOf(st.slot)}`;
    const submit = h('button', { type: 'submit', class: 'button' }, cta);
    const f = h('form', { class: 'hb-form hb-form-home', novalidate: true },
      h('p', { class: 'hb-chosen' }, h('span', { text: 'השיחה שלנו: ' }), h('b', { text: whenText(st.slot) }),
        h('button', { type: 'button', class: 'hb-link', onclick: () => { st.slot = null; st.slots = null; paint(); focusIn('.hb-title'); } }, 'להחליף שעה')),
      field('name', 'שם מלא', 'text', 'name'),
      h('div', { class: 'hb-pair' }, field('phone', 'טלפון לשיחה', 'tel', 'tel'), field('email', 'אימייל לאישור השיחה', 'email', 'email')),
      field('note', 'משהו שחשוב שאדע לפני השיחה? (לא חובה)', 'text', 'off', true),
      // the commitment of /meet and the consent in one box: fewer boxes to tick (Roei, 13.12)
      h('label', { class: 'coupon-consent' }, h('input', { type: 'checkbox', name: 'consent' }),
        h('span', {}, h('b', { text: 'אני מפנה חצי שעה שקטה לשיחה 🙂' }), ' ומאשר/ת שרועי יתקשר אליי בשעה שבחרתי, ושאקבל הודעה/תזכורת לשיחה. קראתי את ', h('a', { class: 'link', href: '/privacy', target: '_blank', text: 'מדיניות הפרטיות' }), ' ואת ', h('a', { class: 'link', href: '/disclosure', target: '_blank', text: 'הגילוי הנאות' }), '.')),
      h('label', { class: 'coupon-consent' }, h('input', { type: 'checkbox', name: 'marketing' }),
        h('span', { text: 'אשמח לקבל מרועי עדכונים חשובים וטיפים פיננסיים (אפשר להסיר בכל עת).' })),
      h('div', { class: 'visually-hidden', 'aria-hidden': 'true' }, h('label', {}, 'אתר ', h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' }))),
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
          : !/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(email) ? ['email', 'לכתובת הזו יישלח אישור השיחה. בדקו שהיא נכונה.']
            : !el.consent.checked ? ['consent', 'סמנו שתפנו חצי שעה לשיחה ושאפשר להתקשר אליכם.'] : null;
      ['name', 'phone', 'email'].forEach((k) => { if (bad && bad[0] === k) el[k].setAttribute('aria-invalid', 'true'); else el[k].removeAttribute('aria-invalid'); });
      err.hidden = !bad;
      if (bad) { err.textContent = bad[1]; el[bad[0]].focus(); return; }
      submit.disabled = true;
      submit.textContent = 'קובע ביומן…';
      const src = {};
      ['utm_source', 'utm_medium', 'utm_campaign'].forEach((k) => { const v = (params.get(k) || '').replace(/[^A-Za-z0-9_.\-]/g, '').slice(0, 60); if (v) src[k] = v; });
      const payload = { form: 'home', slot: st.slot, contact: { name, phone, email }, answers: Object.fromEntries(flow().map((q) => [q.key, st.answers[q.key]]).filter(([, v]) => v)), note: el.note.value.trim(), quiet: true, consent: true, wa: 'wa-2026-12-d', marketing: el.marketing.checked, website: el.website.value, ...REF, ...fromTag, ...src };
      const send = REAL
        ? (window.humanToken ? window.humanToken(f) : Promise.resolve('')).then((turnstile) => fetch('/api/booking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, turnstile }) })).then((r) => r.json().catch(() => ({ ok: false })))
        : new Promise((ok) => setTimeout(() => ok({ ok: true, start: st.slot, preview: true }), 600));
      const again = (msg) => { submit.disabled = false; submit.textContent = cta; err.hidden = false; err.textContent = msg; };
      send.then((j) => {
        if (j && j.ok) {
          st.booked = { start: j.start || st.slot, phone, email, preview: !!j.preview };
          if (window.keepContact) window.keepContact({ name, phone, email });
          count('booked');
          countLead();
          countFrom();
          if (LIVE && window.dataLayer) (function () { window.dataLayer.push(arguments); })('event', 'generate_lead', { lead_source: VIA + '_booking', ...(FROM ? { lead_from: FROM } : {}) });
          paint();
          focusIn('.hb-title');
          return;
        }
        const code = (j && j.error) || 'other';
        count('fail-' + (['taken', 'calendar', 'contact', 'rate'].includes(code) ? code : 'other'));
        if (code === 'taken') { again('השעה הזו נתפסה הרגע. בחרו שעה אחרת.'); st.slot = null; st.slots = null; setTimeout(paint, 1600); }
        else if (code === 'rate') again(`נשלחו כבר כמה בקשות מהחיבור הזה. אפשר להתקשר: ${PHONE}.`);
        else again(`הקביעה לא עברה. נסו שוב, או התקשרו: ${PHONE}.`);
      }).catch(() => { count('fail-other'); again('אין חיבור כרגע. נסו שוב בעוד רגע.'); });
    });
    return f;
  }

  function done() {
    const b = st.booked;
    const s = Date.parse(b.start);
    const z = (t) => new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const title = 'שיחה עם רועי רומנו, מתכנן פיננסי';
    const info = `רועי מתקשר מהמספר ${PHONE}.`;
    const gcal = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${z(s)}/${z(s + 1800000)}&details=${encodeURIComponent(info)}`;
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//romanoinvest.co.il//home//HE', 'BEGIN:VEVENT', `UID:home-${s}@romanoinvest.co.il`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(s)}`, `DTEND:${z(s + 1800000)}`, `SUMMARY:${title.replace(',', '\\,')}`, `DESCRIPTION:${info}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    return h('div', { class: 'hb-done' },
      h('h3', { class: 'hb-title', text: 'השיחה נקבעה.' }),
      h('p', { class: 'hb-when', text: whenText(b.start) }),
      h('p', { text: `אני מתקשר אליך ל-${b.phone} מהמספר ${PHONE}. אישור יגיע אליך עוד רגע, ואדאג לתזכר אותך לפני השיחה.` }),
      b.preview ? h('p', { class: 'hb-dry', text: 'תצוגה מקדימה: שום דבר לא נשלח ולא נקבע ביומן.' }) : null,
      h('div', { class: 'hb-actions' },
        h('a', { class: 'button', href: gcal, target: '_blank', rel: 'noopener', text: 'הוספה ליומן Google' }),
        h('a', { class: 'button button-line', href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: 'שיחה-עם-רועי.ics', text: 'הוספה ל-Outlook או לאייפון' })));
  }

  function paint() {
    paintTopic();
    if (st.booked) { stage.style.minHeight = ''; return stage.replaceChildren(done()); } // the card closes up to the confirmation (Roei, 6.12)
    if (st.q < flow().length) { setPhase('q'); return stage.replaceChildren(question(st.q)); }
    if (st.slots === null) {
      stage.replaceChildren(h('p', { class: 'hb-loading', text: 'פותח את היומן שלי…' }));
      loadSlots().then(() => { measureCal(); count(Array.isArray(st.slots) ? (st.slots.length ? 'slots-ok' : 'slots-empty') : 'slots-' + st.slots); paint(); });
      return;
    }
    // the calendar is off, failed or full: the old form, with the topic already marked
    if (!Array.isArray(st.slots) || !st.slots.length) {
      if (sayForm && Array.isArray(st.slots)) sayForm.textContent = 'השבועיים הקרובים ביומן שלי מלאים. השאירו פרטים ואחזור אליכם לקבוע שעה.';
      stage.replaceChildren();
      openForm(false);
      return;
    }
    setPhase('cal');
    stage.replaceChildren(st.request && window.bookingRequest ? request() : st.slot ? details() : picker());
  }

  if (CLIENT) {
    const say = document.querySelector('[data-say-booking]');
    if (say) say.textContent = 'בוחרים שעה פנויה ביומן שלי. תקבלו אישור ותזכורת לפני השיחה.';
    const title = document.getElementById('contact-title');
    if (title) title.textContent = 'קובעים שיחה';
    document.title = 'קובעים שיחה עם רועי רומנו';
  }
  // straight to the calendar (Roei, 1.1.2027): an answer at the top of the home page opens the free times with that topic,
  // and the top bar button ("לתיאום שיחת התאמה", here or from another page) opens them with no topic. No questions on the
  // way; who scrolls down and starts the card on their own still answers the short questions first.
  function direct(v, atLoad) {
    if (st.booked || (st.started && !st.direct && v === 'open')) return; // a card already under way keeps its answers
    st.direct = true;
    st.started = true;
    if (v !== 'open' || !st.answers.need) st.answers = { need: v };
    st.q = 1; // past the topic, so its line on top shows the topic chosen
    st.slot = null;
    st.request = false;
    if (sayBooking) sayBooking.textContent = 'בוחרים שעה פנויה ביומן שלי. אני מתקשר אליכם בשעה שבחרתם.'; // no questions on this way
    count('direct-' + v);
    if (!atLoad) paint();
  }
  if (VIA === 'home') {
    document.querySelectorAll('a[data-need]').forEach((a) => a.addEventListener('click', () => {
      if (NEED.opts.some(([key]) => key === a.dataset.need)) direct(a.dataset.need);
    }));
    document.querySelectorAll('a.bar-cta[href="#contact"]').forEach((a) => a.addEventListener('click', () => direct('open')));
    if (location.hash === '#contact' && /-bar$/.test(FROM) && FROM !== 'home-bar') direct('open', true); // the first paint below opens the calendar
  }
  if (VIA !== 'home') count('view');
  show(true);
  paint();
  fixHeight();
  let resizeTimer = 0;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(fixHeight, 150); });
})();

// ===== Calendar subscribe buttons =====
// webcal:// opens only on Apple devices (or where desktop Outlook is installed); elsewhere the click does
// nothing, so other devices get Outlook on the web instead. The markup keeps webcal for when scripting is off.
(() => {
  const FEED = 'https://romanoinvest.co.il/magazine/financial-calendar.ics';
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  const phone = /iPhone|iPod/.test(navigator.userAgent);
  document.querySelectorAll('a[data-subscribe="apple"]').forEach((a) => {
    if (apple) {
      a.textContent = phone ? 'ליומן אייפון' : 'ליומן Apple';
      return;
    }
    a.href = `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(FEED)}&name=${encodeURIComponent('לוח השנה הפיננסי')}`;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'ליומן Outlook';
    a.dataset.subscribe = 'outlook';
  });
})();

// ===== Home page: the photo tile is a slide show =====
// The first slide is Roei; the others point to a guide or a tool. Every 4 seconds (Roei, 2026-11-10) the slide moves to the
// right and the next comes in from the left. It stops while the pointer or the keyboard focus is on the
// tile, while the page is hidden, after the pause button, and never runs for visitors who asked their
// device for less motion (they change slides by hand). Arrows, dots and a swipe on phones move it too.
(() => {
  const hero = document.querySelector('[data-hero]');
  if (!hero) return;
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  hero.querySelectorAll('[data-slide][data-until]').forEach((slide) => { if (slide.dataset.until < todayIso) slide.remove(); });
  // a slide meant for one screen size (the market data slide is for phones only) leaves on the others
  hero.querySelectorAll('[data-slide][data-media]').forEach((slide) => { if (!matchMedia(slide.dataset.media).matches) slide.remove(); });
  const slides = [...hero.querySelectorAll('[data-slide]')];
  if (slides.length < 2) return;

  const INTERVAL = 3500;
  const FIRST_INTERVAL = 4000; // the first slide stays a little longer (Roei, 2026-11-22)
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let current = 0;
  let timer = 0;
  // on a phone the first screen stays put (Roei, 31.12): the slides move only by swipe, arrows, dots or the play button
  let paused = still.matches || matchMedia('(max-width: 700px)').matches;
  let held = false;
  let finishMove = null;

  hero.setAttribute('role', 'region');
  hero.setAttribute('aria-roledescription', 'מצגת');
  hero.setAttribute('aria-label', 'רועי רומנו, ומה חדש באתר');
  slides.forEach((slide, i) => {
    slide.setAttribute('role', 'group');
    slide.setAttribute('aria-roledescription', 'שקף');
    slide.setAttribute('aria-label', `${i + 1} מתוך ${slides.length}`);
    slide.hidden = i !== 0;
    slide.inert = i !== 0;
  });

  const icon = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
  const PLAY = 'M4 2.5v11l9-5.5z';
  const PAUSE = 'M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z';
  const nav = document.createElement('div');
  nav.className = 'hero-nav';
  nav.innerHTML = `<button type="button" class="hero-arrow" data-go="-1" aria-label="השקף הקודם">${icon('M5.6 1.6L4.2 3l5 5-5 5 1.4 1.4L12 8z')}</button>`
    + `<div class="hero-dots">${slides.map((_, i) => `<button type="button" class="hero-dot" data-to="${i}" aria-label="שקף ${i + 1} מתוך ${slides.length}"${i ? '' : ' aria-current="true"'}></button>`).join('')}</div>`
    + `<button type="button" class="hero-arrow" data-go="1" aria-label="השקף הבא">${icon('M10.4 1.6L11.8 3l-5 5 5 5-1.4 1.4L4 8z')}</button>`
    + `<button type="button" class="hero-pause" aria-pressed="false"></button>`;
  hero.append(nav);
  const dots = [...nav.querySelectorAll('.hero-dot')];
  const pauseButton = nav.querySelector('.hero-pause');
  function drawPause() {
    pauseButton.innerHTML = icon(paused ? PLAY : PAUSE);
    pauseButton.setAttribute('aria-label', paused ? 'הפעלת המצגת' : 'עצירת המצגת');
    pauseButton.setAttribute('aria-pressed', String(paused));
  }
  drawPause();

  // dir 1: the slide leaves to the right and the next comes in from the left; -1 the other way.
  // The slide coming in is always drawn above the one leaving, and the leaving one stays where the move took it
  // until it is hidden: from the last slide back to Roei the leaving slide came later in the page and stayed
  // on top, so a strip of its photo could show at the side of his (Roei, 2026-11-11).
  function show(next, dir) {
    if (next === current) return;
    if (finishMove) finishMove();
    const from = slides[current];
    const to = slides[next];
    current = next;
    dots.forEach((dot, i) => (i === next ? dot.setAttribute('aria-current', 'true') : dot.removeAttribute('aria-current')));
    to.hidden = false;
    to.inert = false;
    from.inert = true;
    let anims = [];
    let ended = false;
    const done = () => {
      if (ended) return;
      ended = true;
      from.hidden = true;
      from.classList.remove('is-moving');
      to.classList.remove('is-moving');
      from.style.zIndex = '';
      to.style.zIndex = '';
      anims.forEach((a) => a.cancel());
      if (finishMove === done) finishMove = null;
    };
    if (still.matches || !to.animate) { done(); return; }
    from.classList.add('is-moving');
    to.classList.add('is-moving');
    from.style.zIndex = '0';
    to.style.zIndex = '1';
    const timing = { duration: 650, easing: 'cubic-bezier(.2, .7, .2, 1)' };
    anims = [
      from.animate([{ transform: 'none' }, { transform: `translateX(${dir * 100}%)` }], { ...timing, fill: 'forwards' }),
      to.animate([{ transform: `translateX(${dir * -100}%)` }, { transform: 'none' }], timing),
    ];
    finishMove = done;
    anims[1].finished.then(done, done);
  }
  const step = (dir) => show((current + (dir > 0 ? 1 : -1) + slides.length) % slides.length, dir);

  function schedule() {
    clearTimeout(timer);
    // each slide stands still for the whole interval, and the move (650ms) comes on top (Roei)
    if (!paused && !held && !document.hidden) timer = setTimeout(() => { step(1); schedule(); }, (current === 0 ? FIRST_INTERVAL : INTERVAL) + (still.matches ? 0 : 650));
  }

  nav.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button === pauseButton) { paused = !paused; drawPause(); schedule(); return; }
    if (button.dataset.go) step(Number(button.dataset.go));
    if (button.dataset.to) { const to = Number(button.dataset.to); show(to, to > current ? 1 : -1); }
    schedule();
  });
  // hold while a mouse rests on the tile or the keyboard is inside it
  hero.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { held = true; schedule(); } });
  hero.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { held = false; schedule(); } });
  hero.addEventListener('focusin', () => { held = true; schedule(); });
  hero.addEventListener('focusout', (e) => { if (!hero.contains(e.relatedTarget)) { held = false; schedule(); } });
  document.addEventListener('visibilitychange', schedule);
  // arrow keys inside the tile: left is the next slide, as the slides come in from the left
  hero.addEventListener('keydown', (e) => {
    const dir = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
    if (!dir || !nav.contains(document.activeElement)) return;
    e.preventDefault();
    step(dir);
    schedule();
  });
  // a swipe on a touch screen: pulling to the right brings the next slide in from the left
  let startX = null;
  let startY = 0;
  // a finger on the tile is a phone visitor reading it: hold the slide there, as a resting mouse does on a computer,
  // so the three needs do not slide away under the finger (Roei, 2026-11-24). Arrows, dots and swipes still move it.
  hero.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; startY = e.touches[0].clientY; held = true; schedule(); }, { passive: true });
  hero.addEventListener('touchend', (e) => {
    if (startX === null) return;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    startX = null;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    step(dx > 0 ? 1 : -1);
    schedule();
  });
  schedule();
})();

// a link that leads to the contact form (a slide button, a path card) ticks the matching topic there
// from another page (a guide) the topic waits in this tab's session storage until the form is there
const tickGoal = (goal) => {
  const box = goal && [...document.querySelectorAll('input[name="מטרה"]')].find((input) => input.value === goal);
  if (box) box.checked = true;
  return Boolean(box);
};
document.addEventListener('click', (e) => {
  const goal = e.target.closest('a[data-goal]')?.dataset.goal;
  if (!goal || tickGoal(goal)) return;
  try { sessionStorage.setItem('lead-goal', goal); } catch { /* the topic is a convenience */ }
});
try {
  const waiting = sessionStorage.getItem('lead-goal');
  if (waiting && tickGoal(waiting)) sessionStorage.removeItem('lead-goal');
} catch { /* the topic is a convenience */ }

// ===== Home page: the savings policy slide counts its yields up each time it comes in =====
// The figures are written by the build; this only replays them from zero. Not for visitors who asked for less motion.
(() => {
  const slide = document.querySelector('.hero-slide-policy');
  if (!slide || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const figures = [...slide.querySelectorAll('.policy-bar span[dir="ltr"], .policy-proof b')];
  figures.forEach((el) => { el.dataset.final = el.textContent; });
  const show = (k) => figures.forEach((el) => {
    el.textContent = k >= 1 ? el.dataset.final : el.dataset.final.replace(/\d+(?:\.\d+)?/g, (n) => (parseFloat(n) * k).toFixed(n.includes('.') ? n.split('.')[1].length : 0));
  });
  let frame = 0;
  const run = () => {
    cancelAnimationFrame(frame);
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start - 300) / 1700);
      show(t <= 0 ? 0 : 1 - (1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };
  new MutationObserver(() => { if (!slide.hidden) run(); }).observe(slide, { attributes: true, attributeFilter: ['hidden'] });
})();

// ===== Opening hours: "open now", or when Roei will be back, by Israel time =====
// The hours are those of the Google Business Profile (Sunday to Thursday, 9:00–18:00). Holidays are not
// worked out here: on a holiday the line may say open. Change OPEN_DAYS and the hours together with Google.
(() => {
  const lines = document.querySelectorAll('[data-hours-now]');
  if (!lines.length) return;
  const OPEN_DAYS = [0, 1, 2, 3, 4];
  const OPEN = 9 * 60;
  const CLOSE = 18 * 60;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  const open = OPEN_DAYS.includes(day) && minute >= OPEN && minute < CLOSE;
  let text;
  if (open) text = 'פתוח עכשיו';
  else if (OPEN_DAYS.includes(day) && minute < OPEN) text = 'סגור עכשיו · אחזור אליכם היום מ־9:00';
  else {
    let next = (day + 1) % 7;
    while (!OPEN_DAYS.includes(next)) next = (next + 1) % 7;
    const name = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'][next];
    text = `סגור עכשיו · אחזור אליכם ${next === (day + 1) % 7 ? 'מחר' : `ביום ${name}`} מ־9:00`;
  }
  lines.forEach((line) => { line.textContent = text; line.classList.toggle('is-open', open); line.hidden = false; });
})();

// ===== The institutions board: one logo at a time lights up in its own colours, in a random order (Roei) =====
// Each round lights every logo once, in a new shuffled order; a round never starts with the logo that ended the last one.
// Runs only while the board is on screen and the tab is visible; pauses while the pointer is on the board;
// does not run at all with reduced motion (the colours still show on hover).
(() => {
  const board = document.querySelector('[data-logo-light]');
  if (!board || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const tiles = [...board.querySelectorAll('.logo-tile')];
  if (tiles.length < 2) return;
  const STEP = 900; // a new logo every 0.9s (Roei: a little faster again)
  const HOLD = 620; // each stays lit about 0.6s, then fades out as the next lights up
  let order = [], last = -1, timer = 0, offTimer = 0, inView = false, hovered = false;
  const tick = () => {
    if (!order.length) {
      order = tiles.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [order[i], order[k]] = [order[k], order[i]]; }
      if (order[0] === last) order.push(order.shift());
    }
    last = order.shift();
    const tile = tiles[last];
    tile.classList.add('is-lit');
    offTimer = setTimeout(() => tile.classList.remove('is-lit'), HOLD);
  };
  const stop = () => { clearInterval(timer); clearTimeout(offTimer); timer = 0; tiles.forEach((t) => t.classList.remove('is-lit')); };
  const sync = () => {
    const run = inView && !hovered && !document.hidden;
    if (run && !timer) { tick(); timer = setInterval(tick, STEP); }
    else if (!run && timer) stop();
  };
  new IntersectionObserver((entries) => { inView = entries[0].isIntersecting; sync(); }, { threshold: 0.4 }).observe(board);
  board.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hovered = true; sync(); } });
  board.addEventListener('pointerleave', () => { hovered = false; sync(); });
  document.addEventListener('visibilitychange', sync);
})();

// ===== Phones: a fixed WhatsApp button whose message names the page the visitor came from =====
// Shown on narrow screens only, after the first screen, and hidden while the contact form or the footer is in view,
// so it never sits on top of another way to reach Roei. Bottom right: the accessibility button owns bottom left.
(() => {
  const page = location.pathname.replace(/\.html$/, '').replace(/\/+$/, '') || '/';
  const pages = {
    '/': ['home', 'הגעתי מהאתר ואשמח לתאם שיחת התאמה.'],
    '/self-employed': ['self', 'הגעתי מהמדריך לעצמאים ואני רוצה לבדוק את ההפקדות שלי.'],
    '/investment-fund': ['invest', 'הגעתי מהמדריך לקופת גמל להשקעה ואני רוצה לבדוק אפשרות להפקיד.'],
    '/savings-policy': ['policy', 'הגעתי מהמדריך לפוליסת חיסכון ואני רוצה לבדוק אם זה מתאים לי.'],
    '/hachshara-policy': ['hachshara', 'הגעתי מעמוד פוליסת החיסכון באתר ויש לי שאלה.'],
    '/phoenix-apollo': ['policy', 'הגעתי מהכתבה על מסלול אפולו בהפניקס ויש לי שאלה.'],
    '/self-trading-or-managed': ['invest', 'קראתי באתר על מסחר עצמאי או ניהול מקצועי ואני רוצה לבדוק מה מתאים לי.'],
    '/study-fund': ['study', 'הגעתי מבדיקת קרן ההשתלמות באתר ואני רוצה לבדוק את הקרן שלי.'],
    '/severance': ['severance', 'הגעתי מעמוד הפיצויים באתר ויש לי שאלה על הכסף שלי.'],
    '/knowledge': ['knowledge', 'הגעתי מהמדריכים באתר ויש לי שאלה:'],
    '/market-data': ['market', 'הגעתי מעמוד התשואות באתר ויש לי שאלה על החיסכון שלי:'],
    '/about': ['about', 'הגעתי מעמוד האודות באתר ואשמח לתאם שיחת התאמה.'],
    '/pension-check': ['pension', 'הגעתי מעמוד בדיקת התיק הפנסיוני ואני רוצה לבדוק את הפנסיה שלי.'],
    '/financial-planning': ['planning', 'הגעתי מעמוד התכנון הפיננסי ואשמח לתאם שיחה.'],
    '/senior-financial-planning': ['senior', 'הגעתי מהעמוד על תכנון פיננסי לגיל השלישי ואשמח לתאם שיחה.'],
    '/givatayim': ['givatayim', 'הגעתי מהעמוד לתושבי גבעתיים והסביבה ואשמח לתאם שיחת התאמה.'],
    '/management-fees': ['guide', 'קראתי את המדריך באתר ויש לי שאלה:'],
    '/pension-fund-or-managers-insurance': ['guide', 'קראתי את המדריך באתר ויש לי שאלה:'],
    '/old-pension-funds': ['guide', 'קראתי את המדריך באתר ויש לי שאלה:'],
    '/cash-in-bank-account': ['invest', 'קראתי באתר על כסף פנוי בעו״ש ואני רוצה לבדוק מה לעשות עם הכסף שלי.'],
    '/first-100k': ['guide', 'קראתי את המדריך על 100 אלף ש״ח הראשונים ואשמח להתייעץ.'],
    '/study-fund-withdraw': ['study', 'קראתי באתר על קרן השתלמות נזילה ואני רוצה לבדוק את הקרן שלי.'],
    '/pension-monthly-amount': ['pension', 'קראתי באתר על חישוב הקצבה ואני רוצה לבדוק כמה פנסיה אקבל.'],
    '/compass': ['compass', 'הגעתי מהמצפן הפיננסי באתר ואשמח לעבור איתך על מה שיצא לי.'],
  };
  const [id, text] = pages[page] || (page.startsWith('/magazine/') ? ['magazine', 'קראתי מאמר באתר ויש לי שאלה:'] : []);
  if (!id) return;
  const a = document.createElement('a');
  a.className = 'wa-float';
  a.href = `https://wa.me/972552316188?text=${encodeURIComponent(`שלום רועי, ${text}`)}`;
  a.target = '_blank';
  a.rel = 'noopener';
  a.dataset.float = `wa-${id}`;
  a.setAttribute('aria-label', 'כתבו לרועי בוואטסאפ (נפתח בלשונית חדשה)');
  a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3Z"/></svg>';
  document.body.append(a);
  const hiders = new Set();
  const update = () => a.classList.toggle('is-on', window.scrollY > window.innerHeight * 0.6 && !hiders.size);
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) e.isIntersecting ? hiders.add(e.target) : hiders.delete(e.target);
      update();
    });
    document.querySelectorAll('#contact, footer').forEach((el) => io.observe(el));
  }
  window.addEventListener('scroll', update, { passive: true });
  update();
})();
