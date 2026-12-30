// Until 31.12 the calculator leads the self-employed topic on the "ארביטראז' של ידע" page (/knowledge), with a year-end tag.
(() => {
  if (new Date() >= new Date('2027-01-01T00:00:00+02:00')) return;
  const card = document.querySelector('.kn-row[href^="/self-employed-tax-calculator/"]');
  if (!card) return;
  const item = card.closest('li');
  item.parentElement.prepend(item);
  card.classList.add('is-yearend');
  const k = card.querySelector('.kn-k');
  if (k) k.insertAdjacentHTML('beforeend', ' <span class="ye-tag">סוף שנה</span>');
})();
// The new tax year on the guides: a figure that changes carries data-2027 with its new text, and a note for the new year
// carries data-from (hidden until then). Both switch on their own; the next yearly edit writes the figures into the pages.
(() => {
  const now = new Date();
  if (now >= new Date('2027-01-01T00:00:00+02:00')) {
    document.querySelectorAll('[data-2027]').forEach(el => { el.textContent = el.getAttribute('data-2027'); });
  }
  document.querySelectorAll('[data-from]').forEach(el => {
    if (now >= new Date(el.getAttribute('data-from'))) el.hidden = false;
  });
})();
// Year-end offers (e.g. the Hachshara fee offer) carry data-until and disappear on their own once that moment passes.
(() => {
  const now = new Date();
  document.querySelectorAll('[data-until]').forEach(el => {
    const until = new Date(el.getAttribute('data-until'));
    if (!isNaN(until) && now >= until) el.remove();
  });
})();
