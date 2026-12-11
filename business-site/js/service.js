// Report sample on /financial-planning (9.12.2026): the first three parts show, the rest open with one button.
// Counts anonymously when the sample is seen (sample:view) and opened (sample:open); nothing about the visitor is sent.
(() => {
  const box = document.querySelector('[data-sample]');
  if (!box) return;
  const beacon = (label) => { try { navigator.sendBeacon('/api/count', label); } catch { /* counting is optional */ } };
  const more = box.querySelector('[data-sample-more]');
  const parts = [...box.querySelectorAll('.smp-part')];
  const SHOW = 3;
  if (more && parts.length > SHOW) {
    box.classList.add('smp-folded');
    parts.slice(SHOW).forEach((p) => { p.hidden = true; });
    more.hidden = false;
    more.addEventListener('click', () => {
      parts.forEach((p) => { p.hidden = false; });
      box.classList.remove('smp-folded');
      more.hidden = true;
      more.setAttribute('aria-expanded', 'true');
      beacon('sample:open');
      const next = parts[SHOW].querySelector('h4');
      if (next) { next.setAttribute('tabindex', '-1'); next.focus({ preventScroll: true }); }
    });
  }
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((list) => {
      if (list.some((x) => x.isIntersecting)) { beacon('sample:view'); io.disconnect(); }
    }, { threshold: 0.4 });
    io.observe(box);
  }
})();
