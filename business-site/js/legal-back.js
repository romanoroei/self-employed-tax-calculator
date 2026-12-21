// The legal pages opened from /meet lead back to /meet, not to the business site (Roei, 21.12).
// js/meet.js adds ?back=meet and the source of the visit to its links; without it nothing changes here.
(function () {
  'use strict';
  var given = new URLSearchParams(location.search);
  if (given.get('back') !== 'meet') return;
  var keep = new URLSearchParams();
  ['ref', 'utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
    var v = (given.get(k) || '').replace(/[^A-Za-z0-9_.\-]/g, '').slice(0, 60);
    if (v) keep.set(k, v);
  });
  var home = '/meet' + (keep.toString() ? '?' + keep : '');
  var back = document.querySelector('.legal-back');
  if (back) { back.href = home; back.textContent = '→ חזרה לדף הקודם'; }
  var brand = document.querySelector('.site-header .brand');
  if (brand) brand.href = home;
  // from one legal page to another the way back stays
  keep.set('back', 'meet');
  document.querySelectorAll('.site-footer a').forEach(function (a) {
    if (/^\/(privacy|disclosure|terms|accessibility)$/.test(a.getAttribute('href') || '')) a.href = a.getAttribute('href') + '?' + keep;
  });
})();
