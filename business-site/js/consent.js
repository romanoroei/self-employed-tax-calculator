// Roei Romano — shared on every page: skip link, cookie notice, accessibility menu, Google Analytics.
// Choices are kept in localStorage. Google Analytics (G-9GFDYS61G9) loads only after "אישור" and only on the live site. Pages set data-root on the script tag
// ("" on the home page, "../" one folder down) so links to the policy pages resolve.

(() => {
  const script = document.currentScript;
  const root = (script && script.dataset.root) || '';
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: settings last for this visit */ } },
  };
  const html = document.documentElement;

  // ===== Skip link =====
  const main = document.querySelector('main');
  if (main) {
    if (!main.id) main.id = 'main';
    const skip = document.createElement('a');
    skip.className = 'skip-link';
    skip.href = '#' + main.id;
    skip.textContent = 'דילוג לתוכן הראשי';
    document.body.prepend(skip);
  }

  // ===== A refresh always starts at the top of the page =====
  const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
  if (nav && nav.type === 'reload') {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    const top = () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    top();
    window.addEventListener('load', top);
  }

  // ===== Back-to-top arrow, shown once the visitor has scrolled =====
  const up = document.createElement('button');
  up.type = 'button';
  up.className = 'to-top';
  up.setAttribute('aria-label', 'חזרה לראש העמוד');
  up.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5l-7 7 1.4 1.4L11 8.8V20h2V8.8l4.6 4.6L19 12z"/></svg>';
  up.addEventListener('click', () => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || html.classList.contains('a11y-still');
    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    const first = document.querySelector('.bar-brand, .brand');
    if (first) first.focus({ preventScroll: true });
  });
  document.body.append(up);
  const showUp = () => up.classList.toggle('is-on', window.scrollY > 400);
  window.addEventListener('scroll', showUp, { passive: true });
  showUp();

  // ===== Accessibility menu =====
  const OPTIONS = [
    ['a11y-text', 'הגדלת טקסט'],
    ['a11y-contrast', 'ניגודיות גבוהה'],
    ['a11y-gray', 'גווני אפור'],
    ['a11y-links', 'הדגשת קישורים'],
    ['a11y-font', 'גופן קריא'],
    ['a11y-still', 'עצירת אנימציות'],
  ];
  const saved = new Set((store.get('rr-a11y') || '').split(' ').filter(Boolean));
  const apply = () => {
    OPTIONS.forEach(([cls]) => html.classList.toggle(cls, saved.has(cls)));
    // animations drawn inside SVG images cannot be paused from the page: swap to the still version
    document.querySelectorAll('[data-still]').forEach((el) => {
      if (!el.dataset.moving) el.dataset.moving = el.getAttribute(el.tagName === 'SOURCE' ? 'srcset' : 'src');
      const src = saved.has('a11y-still') ? el.dataset.still : el.dataset.moving;
      el.setAttribute(el.tagName === 'SOURCE' ? 'srcset' : 'src', src);
    });
    store.set('rr-a11y', [...saved].join(' '));
  };

  const wrap = document.createElement('div');
  wrap.className = 'a11y';
  wrap.innerHTML = `
    <button type="button" class="a11y-toggle" aria-label="תפריט נגישות" aria-expanded="false" aria-controls="a11y-panel">
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="4.5" r="2.2"/><path d="M4 8.2l8 1.6 8-1.6.5 2-5.6 1.4v3.2l2.3 6.6-1.9.7-2.7-6.3h-1.2l-2.7 6.3-1.9-.7 2.3-6.6v-3.2L3.5 10.2z"/></svg>
      <span>נגישות</span>
    </button>
    <div class="a11y-panel" id="a11y-panel" role="group" aria-label="תפריט נגישות" hidden>
      ${OPTIONS.map(([cls, label]) => `<button type="button" data-a11y="${cls}" aria-pressed="false">${label}</button>`).join('')}
      <button type="button" data-a11y-reset>איפוס הגדרות</button>
      <a href="/accessibility">הצהרת נגישות</a>
    </div>`;
  document.body.append(wrap);
  const toggle = wrap.querySelector('.a11y-toggle');
  const panel = wrap.querySelector('.a11y-panel');
  const sync = () => wrap.querySelectorAll('[data-a11y]').forEach((b) => b.setAttribute('aria-pressed', String(saved.has(b.dataset.a11y))));
  const close = () => { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); };
  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a11y]');
    if (b) { saved.has(b.dataset.a11y) ? saved.delete(b.dataset.a11y) : saved.add(b.dataset.a11y); apply(); sync(); }
    if (e.target.closest('[data-a11y-reset]')) { saved.clear(); apply(); sync(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { close(); toggle.focus(); } });
  document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) close(); });
  apply(); sync();

  // ===== Google Analytics: every page, only after "אישור", only on the live site (Roei, 29.11.2026) =====
  // Same property and cookie names as the tax calculator (analytics.js), so a visitor keeps one id across the site.
  // The address is sent without query or hash apart from utm_* tags, the referrer as its origin only, no ads signals.
  const GA = 'G-9GFDYS61G9';
  const CONSENT = 'rr-consent-v2';
  const live = ['romanoinvest.co.il', 'www.romanoinvest.co.il'].includes(location.hostname);
  let gaStarted = false;
  function gtag() { window.dataLayer.push(arguments); }
  const pageLocation = () => {
    const clean = new URL(location.origin + location.pathname);
    const current = new URLSearchParams(location.search);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const value = current.get(key);
      if (value && /^[a-zA-Z0-9_-]{1,80}$/.test(value)) clean.searchParams.set(key, value);
    }
    return clean.href;
  };
  const startAnalytics = () => {
    window['ga-disable-' + GA] = false;
    if (!live) return;
    if (gaStarted) { gtag('consent', 'update', { analytics_storage: 'granted' }); return; }
    gaStarted = true;
    window.dataLayer = window.dataLayer || [];
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    let referrer = '';
    try { referrer = new URL(document.referrer).origin + '/'; } catch { /* no referrer */ }
    gtag('js', new Date());
    gtag('config', GA, {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      page_location: pageLocation(),
      page_referrer: referrer,
      cookie_prefix: 'pensioncalc',
      cookie_domain: 'none',
      cookie_expires: 180 * 24 * 60 * 60,
    });
    const tag = document.createElement('script');
    tag.async = true;
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA;
    tag.referrerPolicy = 'origin';
    document.head.append(tag);
  };
  const stopAnalytics = () => {
    window['ga-disable-' + GA] = true;
    if (gaStarted) gtag('consent', 'update', { analytics_storage: 'denied' });
    for (const part of document.cookie.split(';')) {
      const name = part.trim().split('=')[0];
      if (name.startsWith('pensioncalc')) document.cookie = name + '=; Max-Age=0; Path=/; SameSite=Lax; Secure';
    }
  };

  // ===== Cookie notice =====
  const banner = document.createElement('div');
  banner.className = 'cookie';
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'הודעה על עוגיות');
  banner.innerHTML = `
    <p><strong class="cookie-title">מאשרים עוגיות?</strong> <span class="cookie-text">זה עוזר לי לשפר את האתר בשבילכם.</span> <a href="/privacy#cookies">מדיניות הפרטיות</a></p>
    <div class="cookie-actions">
      <button type="button" data-consent="all">אישור</button>
      <button type="button" data-consent="essential">הכרחיות בלבד</button>
    </div>`;
  const updateNoticeOffset = () => {
    html.style.setProperty('--cookie-notice-height', `${Math.ceil(banner.getBoundingClientRect().height / (document.body ? (document.body.getBoundingClientRect().width / document.body.offsetWidth || 1) : 1))}px`);
  };
  const noticeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(updateNoticeOffset) : null;
  const showBanner = () => {
    if (banner.isConnected) return;
    document.body.append(banner);
    document.body.classList.add('has-cookie-notice');
    if (noticeObserver) noticeObserver.observe(banner);
    updateNoticeOffset();
    // slide up from the bottom edge: movement is what makes the eye notice it (Roei, 5.12.2026)
    requestAnimationFrame(() => requestAnimationFrame(() => banner.classList.add('is-in')));
    nudge();
  };
  // No choice 5 seconds after it lands: one shake. Still none 8 seconds later: it folds into a slim strip at the
  // bottom that stays until a choice; the next page view brings the full card again (Roei, 6.12.2026).
  // To drop the strip, set FOLD_AFTER_SHAKE to false.
  const SHAKE_AFTER = 5000, FOLD_AFTER = 8000, FOLD_AFTER_SHAKE = true;
  let nudgeTimers = [];
  const stopNudge = () => { nudgeTimers.forEach(clearTimeout); nudgeTimers = []; };
  const unfold = () => { banner.classList.remove('is-strip'); document.body.classList.remove('has-cookie-strip'); };
  function nudge() {
    stopNudge();
    unfold();
    nudgeTimers.push(setTimeout(() => {
      if (!banner.isConnected) return;
      banner.classList.remove('is-shaking');
      void banner.offsetWidth;
      banner.classList.add('is-shaking');
      if (!FOLD_AFTER_SHAKE) return;
      nudgeTimers.push(setTimeout(() => {
        if (!banner.isConnected || banner.contains(document.activeElement)) return;
        banner.classList.remove('is-shaking');
        banner.classList.add('is-strip');
        document.body.classList.add('has-cookie-strip');
        updateNoticeOffset();
      }, FOLD_AFTER));
    }, SHAKE_AFTER));
  }
  banner.addEventListener('animationend', () => banner.classList.remove('is-shaking'));
  let cancelArrival = () => {};
  banner.addEventListener('click', (e) => {
    const b = e.target.closest('[data-consent]');
    if (!b) return;
    cancelArrival();
    stopNudge();
    unfold();
    banner.classList.remove('is-in', 'is-shaking');
    store.set(CONSENT, b.dataset.consent);
    if (b.dataset.consent === 'all') startAnalytics(); else stopAnalytics();
    banner.remove();
    document.body.classList.remove('has-cookie-notice');
    if (noticeObserver) noticeObserver.disconnect();
  });
  // the earlier notice promised no tracking cookies, so everyone is asked again under the new wording (rr-consent-v2)
  const choice = store.get(CONSENT);
  if (choice === 'all') startAnalytics(); else window['ga-disable-' + GA] = true;
  // first visit: a notice that is there before the page is even read gets skipped, so it arrives
  // after a few seconds or on the first scroll, whichever comes first (Roei, 5.12.2026)
  if (!choice) {
    let timer = 0;
    const arrive = () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
      showBanner();
    };
    const onScroll = () => { if (window.scrollY > 120) arrive(); };
    timer = setTimeout(arrive, 3500);
    window.addEventListener('scroll', onScroll, { passive: true });
    cancelArrival = () => { clearTimeout(timer); window.removeEventListener('scroll', onScroll); };
  }
  // any element with data-cookie-settings reopens the notice
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-cookie-settings]')) return;
    e.preventDefault();
    if (!banner.isConnected) showBanner(); else { stopNudge(); unfold(); updateNoticeOffset(); }
    banner.querySelector('button').focus();
  });
})();
