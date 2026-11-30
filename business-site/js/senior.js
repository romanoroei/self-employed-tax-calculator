// Senior financial planning (/senior-financial-planning): the example chart and the "how long will the money last" calculator.
// Everything runs in the browser. Nothing typed is stored or sent: only an anonymous "senior:calc" count goes to /api/count.
// Both use the same projection: real terms (income and spending rise with the index), monthly steps, the chosen real return.
(() => {
  const count = (label) => { try { navigator.sendBeacon('/api/count', label); } catch { /* optional */ } };
  const ils = (v) => Math.round(v).toLocaleString('he-IL') + ' ₪';
  const short = (v) => v >= 1e6 ? (v / 1e6).toLocaleString('he-IL', { maximumFractionDigits: 1 }) + ' מ׳' : Math.round(v / 1000) + ' אל׳';

  // capital month by month; extra = { from: month, add: ₪ per month } for a later cost such as care
  function project(capital, gap, rate, months, extra) {
    const rm = Math.pow(1 + rate, 1 / 12) - 1;
    const points = [capital];
    let c = capital, endsAt = null;
    for (let m = 1; m <= months; m++) {
      c = c * (1 + rm) - gap - (extra && m > extra.from ? extra.add : 0);
      if (c <= 0) { points.push(0); endsAt = m / 12; break; }
      points.push(c);
    }
    return { points, endsAt };
  }

  const NS = 'http://www.w3.org/2000/svg';
  const el = (name, attrs, text) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  };

  // lines: [{ points (monthly), color, dash }] ; x axis in years from startAge
  function chart(box, lines, startAge, years, legend) {
    const W = Math.round(Math.max(300, Math.min(900, box.clientWidth || 900))), H = W < 600 ? 240 : 320, L = 58, R = 14, T = 16, B = 36;
    const max = Math.max(...lines.flatMap((l) => l.points)) * 1.08 || 1;
    const x = (m) => L + (m / (years * 12)) * (W - L - R);
    const y = (v) => T + (1 - v / max) * (H - T - B);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, direction: 'ltr', 'aria-hidden': 'true', focusable: 'false' });
    const step = max > 3e6 ? 1e6 : max > 1.2e6 ? 5e5 : max > 4e5 ? 2e5 : 1e5;
    for (let v = 0; v <= max; v += step) {
      svg.append(el('line', { class: 'ax', x1: L, x2: W - R, y1: y(v), y2: y(v) }));
      svg.append(el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'start', direction: 'rtl' }, v ? short(v) : '0'));
    }
    const tick = years > 30 || W < 600 ? 10 : 5;
    for (let t = 0; t <= years; t += tick) {
      svg.append(el('text', { x: x(t * 12), y: H - 10, 'text-anchor': 'middle', direction: 'rtl' }, startAge ? 'גיל ' + (startAge + t) : 'שנה ' + t));
    }
    for (const l of lines) {
      const d = l.points.map((v, m) => `${m ? 'L' : 'M'}${x(m).toFixed(1)},${y(v).toFixed(1)}`).join('');
      if (l.area) svg.append(el('path', { class: 'area', d: `${d}L${x(l.points.length - 1)},${y(0)}L${x(0)},${y(0)}Z`, fill: l.color }));
      svg.append(el('path', { class: 'ln', d, stroke: l.color, 'stroke-dasharray': l.dash ? '7 6' : 'none' }));
      if (l.points.length - 1 < years * 12 && l.mark) {
        const m = l.points.length - 1;
        svg.append(el('circle', { cx: x(m), cy: y(0), r: 5, fill: l.color }));
      }
    }
    box.replaceChildren(svg);
    if (legend) {
      const lg = document.createElement('p');
      lg.className = 'sn-legend';
      lg.setAttribute('aria-hidden', 'true');
      for (const l of legend) {
        const s = document.createElement('span');
        if (l.dash) s.className = 'dash';
        s.style.color = l.color;
        s.innerHTML = '<i></i>';
        s.append(Object.assign(document.createElement('em'), { textContent: l.label, style: 'font-style:normal;color:inherit' }));
        lg.append(s);
      }
      box.append(lg);
    }
  }

  // ===== the example: three options for a couple aged 76 and 73 (figures as in the text) =====
  const ex = document.getElementById('sn-example-chart');
  if (ex) {
    const AGE = 73, YEARS = 27, RATE = 0.01, CARE = { from: 12 * 12, add: 6000 };
    const opts = [
      { capital: 800000, gap: 1400, color: '#F1F1EE', label: 'נשארים בבית' },
      { capital: 1800000, gap: 2900, color: '#C9B772', label: 'מוכרים, מסלול פיקדון' },
      { capital: 800000, gap: 4100, color: '#8FB3D1', label: 'משכירים, מסלול שכירות' },
    ];
    const lines = [];
    for (const o of opts) {
      lines.push({ points: project(o.capital, o.gap, RATE, YEARS * 12).points, color: o.color, mark: true });
      lines.push({ points: project(o.capital, o.gap, RATE, YEARS * 12, CARE).points, color: o.color, dash: true, mark: true });
    }
    chart(ex, lines, AGE, YEARS, [...opts, { label: 'קו מקווקו: עם טיפול מגיל 85', color: '#AFC0CF', dash: true }]);
  }

  // ===== the calculator =====
  const form = document.getElementById('sn-calc');
  if (!form) return;
  const ids = ['sn-pension', 'sn-btl', 'sn-other', 'sn-spend', 'sn-capital', 'sn-once'];
  const num = (id) => {
    const v = parseFloat(String(document.getElementById(id).value).replace(/[^\d.]/g, ''));
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  for (const id of ids) {
    const input = document.getElementById(id);
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 10);
      input.value = digits ? Number(digits).toLocaleString('he-IL') : '';
    });
  }
  const age = document.getElementById('sn-age');
  age.addEventListener('input', () => { age.value = age.value.replace(/\D/g, '').slice(0, 3); });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const income = num('sn-pension') + num('sn-btl') + num('sn-other');
    const spend = num('sn-spend');
    const capital = Math.max(0, num('sn-capital') - num('sn-once'));
    const rate = Number(document.getElementById('sn-rate').value) || 0;
    const a = parseInt(age.value, 10);
    const startAge = a >= 40 && a <= 110 ? a : 0;
    const error = document.getElementById('sn-error');
    const box = document.getElementById('sn-result');
    if (!spend || (!income && !capital)) { error.hidden = false; box.hidden = true; return; }
    error.hidden = true;

    const gap = spend - income;
    const years = startAge ? Math.max(10, Math.min(40, 100 - startAge)) : 40;
    const run = project(capital, Math.max(gap, 0), rate, years * 12);
    const gapEl = document.getElementById('sn-gap');
    const yearsEl = document.getElementById('sn-years');
    const how = document.getElementById('sn-how');
    document.getElementById('sn-gap-label').textContent = gap > 0 ? 'פער חודשי' : 'עודף חודשי';
    gapEl.textContent = ils(Math.abs(gap));
    const once = num('sn-once') ? ` אחרי תשלום חד־פעמי של ${ils(Math.min(num('sn-once'), num('sn-capital')))}` : '';
    if (gap <= 0) {
      yearsEl.textContent = 'אין פער';
      how.textContent = `ההכנסות הקבועות (${ils(income)}) מכסות את ההוצאות (${ils(spend)}). ההון הנזיל${once} נשאר רזרבה להוצאות לא צפויות ולעתיד.`;
    } else if (!capital) {
      yearsEl.textContent = 'אין הון';
      how.textContent = `ההוצאות (${ils(spend)}) גבוהות מההכנסות הקבועות (${ils(income)}), ואין הון נזיל שיכסה את הפער.`;
    } else if (run.endsAt == null) {
      yearsEl.textContent = startAge ? `מעבר לגיל ${startAge + years}` : `מעל ${years} שנה`;
      how.textContent = `ההוצאות (${ils(spend)}) גבוהות מההכנסות הקבועות (${ils(income)}) ב־${ils(gap)} בחודש. לפי ההנחות, ההון הנזיל${once} מכסה את הפער לאורך כל התקופה.`;
    } else {
      const y = run.endsAt;
      const yTxt = y < 1 ? 'פחות משנה' : `${Math.floor(y)} שנים`;
      yearsEl.textContent = startAge ? `עד גיל ${startAge + Math.floor(y)}` : yTxt;
      how.textContent = `ההוצאות (${ils(spend)}) גבוהות מההכנסות הקבועות (${ils(income)}) ב־${ils(gap)} בחודש. לפי ההנחות, ההון הנזיל${once} מכסה את הפער כ־${yTxt}${startAge ? `, עד גיל ${startAge + Math.floor(y)} בערך` : ''}.`;
    }
    box.hidden = false;
    const chartBox = document.getElementById('sn-chart');
    if (capital) {
      chartBox.hidden = false;
      chart(chartBox, [{ points: run.points, color: '#0C2134', area: true, mark: true }], startAge, years);
      chartBox.setAttribute('aria-label', 'גרף ההון הנזיל לאורך השנים. ' + how.textContent);
    } else chartBox.hidden = true;
    box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
    count('senior:calc');
  });
})();
