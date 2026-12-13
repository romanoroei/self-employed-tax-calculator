/* "בעמוד הזה": builds a table of contents from the article's headings and marks the section being read. Styles: css/toc.css
   Every guide, magazine article and market review loads it (scripts/check-site.mjs enforces this).
   Headings: the h2s, plus a review's section h3s and the topic groups of a grouped FAQ (/financial-planning); a Q&A guide without h2s lists its questions. Pages with fewer than 4 stay without it. */
(() => {
  const article = document.querySelector('main article');
  if (!article) return;
  const pick = (sel) => [...article.querySelectorAll(sel)].filter((h) => h.textContent.trim() && !h.closest('.rv-related, .art-cta, [data-toc-skip]'));
  let heads = pick('h2, .rv-sec h3, .art-faq-group-title');
  if (heads.length < 4) heads = pick('h2, .faq-item summary h3');
  if (heads.length < 4) return;

  heads.forEach((h, i) => { if (!h.id) h.id = 'part-' + (i + 1); h.setAttribute('data-toc-target', ''); });
  const nav = document.createElement('nav');
  nav.className = 'toc';
  nav.setAttribute('aria-label', 'בעמוד הזה');
  nav.innerHTML =
    '<button class="toc-toggle" type="button" aria-expanded="false"><small>בעמוד הזה</small><strong></strong><em class="toc-count">' + heads.length + ' נושאים</em>' +
    '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 5l5 5 5-5"/></svg></button>' +
    '<div class="toc-meter" aria-hidden="true"><span></span></div>' +
    '<div class="toc-panel"><p class="toc-label">בעמוד הזה</p><ol class="toc-list"></ol></div>';
  const list = nav.querySelector('.toc-list');
  const links = heads.map((h) => {
    const li = document.createElement('li');
    if (h.closest('.rv-sec') || h.matches('.art-faq-group-title')) li.className = 'toc-sub';
    const a = document.createElement('a');
    a.href = '#' + h.id;
    a.textContent = h.textContent.trim();
    li.append(a);
    list.append(li);
    return a;
  });
  // desktop: meter sits under the list
  const meter = nav.querySelector('.toc-meter');
  const panel = nav.querySelector('.toc-panel');
  const current = nav.querySelector('.toc-toggle strong');
  const toggle = nav.querySelector('.toc-toggle');
  const head = article.querySelector('.art-head');
  (head || article.firstElementChild).after(nav);
  document.body.classList.add('has-toc');

  const wide = matchMedia('(min-width: 1180px)');
  const placeMeter = () => (wide.matches ? panel.append(meter) : toggle.after(meter));
  placeMeter();
  wide.addEventListener('change', placeMeter);

  const setOpen = (open) => { nav.classList.toggle('is-open', open); document.body.classList.toggle('toc-open', open); toggle.setAttribute('aria-expanded', String(open)); };
  toggle.addEventListener('click', () => setOpen(!nav.classList.contains('is-open')));
  links.forEach((a) => a.addEventListener('click', () => setOpen(false)));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });

  const fill = meter.querySelector('span');
  const isReview = article.classList.contains('rv');
  let active = -1;
  const update = () => {
    const line = innerHeight * (wide.matches ? 0.3 : 0.4);
    let i = 0;
    heads.forEach((h, n) => { if (h.getBoundingClientRect().top <= line) i = n; });
    if (i !== active) {
      active = i;
      links.forEach((a, n) => (n === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
      current.textContent = heads[i].textContent.trim();
      if (wide.matches && nav.scrollHeight > nav.clientHeight) nav.scrollTop = links[i].offsetTop - nav.clientHeight / 2;
    }
    if (!wide.matches) nav.classList.toggle('is-stuck', nav.getBoundingClientRect().top <= parseFloat(getComputedStyle(nav).top) + 1);
    const box = article.getBoundingClientRect();
    const done = Math.min(1, Math.max(0, (line - box.top) / (box.height - line)));
    fill.style.width = (done * 100).toFixed(1) + '%';
    // desktop: show while the guide's sections are on screen; in a market review, from the top of the page (Roei, 2026-12-13)
    const first = heads[0].getBoundingClientRect().top;
    nav.classList.toggle('is-shown', (isReview || first < innerHeight * 0.75) && box.bottom > innerHeight * 0.5);
  };
  let queued = false;
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } };
  addEventListener('scroll', onScroll, { passive: true });
  // desktop: line the column up with the "מדריכים וכלים" button in the site bar
  const tools = document.querySelector('.bar-tools');
  const align = () => {
    const r = tools && tools.getBoundingClientRect();
    // on desktop the page is zoomed to 90% (site.css): measured pixels are on-screen ones, the CSS value is in page pixels
    const z = document.body.getBoundingClientRect().width / document.body.offsetWidth || 1;
    if (r && r.width) document.body.style.setProperty('--toc-right', Math.round((document.documentElement.clientWidth - r.right) / z) + 'px');
    else document.body.style.removeProperty('--toc-right');
  };
  align();
  addEventListener('resize', () => { align(); onScroll(); });
  update();
})();
