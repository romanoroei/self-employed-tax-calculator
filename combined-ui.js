// UI for "self-employed and salaried": fields, results and the WhatsApp summary. The numbers come from combined-engine.js.
// Uses el, set, money, moneyFormatter and parseIncome from the calculator's main script.
// No amount is sent anywhere: not to analytics, not to the counter. WhatsApp opens only when the visitor clicks.
(function () {
  'use strict';
  const Engine = window.CombinedEngine, Settings = window.TaxSettings;
  if (!Engine || !Settings) return;
  const $ = id => document.getElementById(id);
  const n0 = value => moneyFormatter.format(Math.round(value));
  const pct = value => new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 }).format(value * 100) + '%';
  const MAX = 10000000;
  // An amount taken off, kept left-to-right so the minus stays in front of the shekel sign.
  const minus = value => '\u2066−\u00a0₪\u00a0' + moneyFormatter.format(Math.round(value)) + '\u2069';
  // Formulas mix numbers and Hebrew: every run with digits is isolated left-to-right inside the right-to-left cell.
  const bidi = text => text.replace(/[^\u0590-\u05FF]+/g, run => /\d/.test(run) ? run.replace(/^(\s*)(.*?)(\s*)$/, (_, a, b, c) => a + '\u2066' + b + '\u2069' + c) : run);
  const modeInputs = [...document.querySelectorAll('input[name="calc-mode"]')];
  const periodInputs = [...document.querySelectorAll('input[name="cb-period"]')];
  const periodic = [...document.querySelectorAll('#salary-panel input[data-periodic]')];
  const moneyIds = ['cb-salary', 'cb-insured', 'cb-study-salary', 'cb-employee', 'cb-employer', 'cb-severance', 'cb-paid-pension', 'cb-paid-study'];
  // Payroll deposits can be typed as a percentage of the insured salary (8.33% severance, for example) or in shekels.
  const payrollIds = ['cb-employee', 'cb-employer', 'cb-severance'];
  const PAYROLL_PCT = { 'cb-employee': '6', 'cb-employer': '6.5', 'cb-severance': '6' };
  const PAYROLL_ILS = { 'cb-employee': '6% מהשכר', 'cb-employer': '6.5% מהשכר', 'cb-severance': '6% מהשכר' };
  const depUnitInputs = [...document.querySelectorAll('input[name="cb-dep-unit"]')];
  const depPercent = () => depUnitInputs.find(input => input.checked)?.value !== 'ils';
  const isPercentField = id => payrollIds.includes(id) && depPercent();
  let last = null;

  const active = () => modeInputs.find(input => input.checked)?.value === 'combined';
  const period = () => periodInputs.find(input => input.checked)?.value || 'month';
  const months = () => Number($('cb-months').value) || 12;
  // Annual amount from what was typed: monthly × 12, yearly as is, year-to-date scaled to a full year.
  const annual = value => period() === 'month' ? value * 12 : period() === 'ytd' ? value / months() * 12 : value;

  function hideResults() {
    $('combined-results').hidden = true;
    $('cb-notes').hidden = true;
  }
  function syncMode() {
    const on = active();
    document.body.classList.toggle('is-combined', on);
    $('salary-panel').hidden = !on;
    $('paid-panel').hidden = !on;
    $('income-help').textContent = on ? 'הרווח מהעסק אחרי הוצאות, לפני הפקדות לפנסיה ולקרן השתלמות. בלי המשכורת.' : 'הרווח השנתי אחרי הוצאות העסק, לפני ניכויי פנסיה וקרן השתלמות.';
    document.querySelector('label[for="income"]').textContent = on ? 'הכנסה שנתית חייבת מהעסק' : 'הכנסה שנתית חייבת';
    // A result of the other mode no longer matches the form.
    $('results').hidden = true; hideResults();
    for (const id of ['calculation-notes', 'summary-send', 'contact-card', 'closing-cta', 'share-calculator']) $(id).hidden = true;
    document.body.classList.remove('has-calculation');
    set('error', '');
  }
  function syncPeriod() {
    const label = { month: 'לחודש', year: 'לשנה', ytd: 'מתחילת השנה, ' + months() + ' חודשים' }[period()];
    document.querySelectorAll('#salary-panel [data-unit]').forEach(node => { node.textContent = label; });
    for (const id of payrollIds) {
      const input = $(id), pct = depPercent();
      input.nextElementSibling.textContent = pct ? '%' : '₪';
      input.placeholder = pct ? PAYROLL_PCT[id] : PAYROLL_ILS[id];
      input.closest('.cb-field').querySelector('[data-unit]').textContent = pct ? 'מהשכר המבוטח, כפי שבתלוש' : label;
    }
    $('cb-months').hidden = period() !== 'ytd';
  }
  const paidYes = () => document.querySelector('input[name="cb-paid"]:checked')?.value === 'yes';
  function syncToggles() {
    $('cb-paid-fields').hidden = !paidYes(); $('cb-paid-note').hidden = !paidYes();
    $('cb-insured-field').hidden = !$('cb-pension').checked;
    $('cb-dep-unit-field').hidden = !$('cb-pension').checked;
    $('cb-study-salary-field').hidden = !$('cb-study').checked;
    for (const id of ['cb-employee', 'cb-employer', 'cb-severance']) $(id + '-field').hidden = !$('cb-pension').checked;
  }
  function formatMoneyInput(input) {
    if (isPercentField(input.id)) { input.value = input.value.replace(/[^\d.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1'); return; }
    const raw = input.value.replace(/[^\d.]/g, '');
    const [whole, decimal] = raw.split('.');
    const grouped = (whole || '').replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    input.value = grouped + (decimal === undefined ? '' : '.' + decimal.slice(0, 2));
  }
  // Empty is "not given" (the engine uses its default); anything else must be a valid amount.
  function readMoney(id) {
    const input = $(id), text = input.value.trim();
    input.removeAttribute('aria-invalid');
    if (!text) return { value: null };
    const value = parseIncome(text);
    if (isPercentField(id)) {
      if (!Number.isFinite(value) || value < 0 || value > 30) { input.setAttribute('aria-invalid', 'true'); return { error: true, percent: true }; }
      return { value, percent: true };
    }
    if (!Number.isFinite(value) || value < 0 || value > MAX) { input.setAttribute('aria-invalid', 'true'); return { error: true }; }
    return { value };
  }
  function fail(id, message) {
    set('error', message);
    if (id) { const details = $(id).closest('details'); if (details) details.open = true; $(id).setAttribute('aria-invalid', 'true'); $(id).focus(); }
    hideResults();
  }

  function submit(event, navigate = true) {
    const year = Number($('year').value);
    const business = parseIncome($('income').value);
    if (!Number.isFinite(business) || business < 0 || business > MAX) { fail('income', 'יש להזין הכנסה מהעסק בין 0 ל־10,000,000 ₪.'); return; }
    $('income').removeAttribute('aria-invalid');
    const read = {};
    for (const id of moneyIds) {
      const result = readMoney(id);
      if (result.error) { fail(id, result.percent ? 'יש להזין אחוז בין 0 ל־30, למשל 8.33.' : 'יש להזין סכום תקין, בלי סימן מינוס.'); return; }
      read[id] = result.value;
    }
    if (read['cb-salary'] === null) { fail('cb-salary', 'יש להזין משכורת ברוטו. בלי משכורת? בחרו "עצמאי בלבד".'); return; }
    const toAnnual = id => read[id] === null ? null : annual(read[id]);
    const salary = toAnnual('cb-salary');
    const pensionFromSalary = $('cb-pension').checked, studyFromSalary = $('cb-study').checked;
    const insured = pensionFromSalary ? (toAnnual('cb-insured') ?? salary) : 0;
    if (insured > salary + 0.5) { fail('cb-insured', 'השכר שעליו מפרישים לפנסיה לא יכול להיות גבוה מהמשכורת.'); return; }
    const studySalary = studyFromSalary ? (toAnnual('cb-study-salary') ?? salary) : 0;
    if (studySalary > salary + 0.5) { fail('cb-study-salary', 'השכר שעליו מפקידים לקרן השתלמות לא יכול להיות גבוה מהמשכורת.'); return; }
    // A percentage applies to the annual insured salary; an amount follows the chosen period.
    const payroll = id => read[id] === null ? null : depPercent() ? read[id] / 100 * insured : annual(read[id]);
    const birthText = $('cb-birth').value.trim();
    $('cb-birth').removeAttribute('aria-invalid');
    const birthYear = birthText ? Number(birthText) : null;
    if (birthText && (!/^\d{4}$/.test(birthText) || birthYear < 1920 || birthYear > year)) { fail('cb-birth', 'יש להזין שנת לידה בת ארבע ספרות.'); return; }
    const pointsText = $('cb-points').value.trim();
    $('cb-points').removeAttribute('aria-invalid');
    const points = pointsText ? Number(pointsText) : null;
    if (pointsText && (!/^\d{1,2}(\.\d{1,2})?$/.test(pointsText) || points > 20)) { fail('cb-points', 'יש להזין מספר נקודות זיכוי, למשל 2.25.'); return; }
    const input = {
      year, business, salary, pensionFromSalary, insuredSalary: insured, studyFromSalary, studySalary,
      employeeDeposit: payroll('cb-employee'), employerDeposit: payroll('cb-employer'), severanceDeposit: payroll('cb-severance'),
      creditPoints: points, birthYear, paidPension: paidYes() ? read['cb-paid-pension'] ?? 0 : 0, paidStudy: paidYes() ? read['cb-paid-study'] ?? 0 : 0,
      disability: $('disability-deduction').checked,
      scope: document.querySelector('input[name="maximum-scope"]:checked')?.value || 'both'
    };
    const result = Engine.calculate(input);
    if (!result.ok) { fail(null, 'אחד הנתונים אינו תקין. בדקו את השדות המסומנים.'); return; }
    set('error', '');
    last = result;
    render(result);
    document.body.classList.add('has-calculation');
    $('results').hidden = true;
    $('combined-results').hidden = false;
    $('cb-notes').hidden = false;
    for (const id of ['contact-card', 'closing-cta', 'share-calculator']) $(id).hidden = true;
    $('share-calculator').hidden = false;
    // The same event as the self-employed calculation, without any amount.
    document.dispatchEvent(new Event('pension:calculated'));
    if (navigate) {
      $('cb-title').focus({ preventScroll: true });
      const bar = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 68;
      const top = $('combined-results').getBoundingClientRect().top + window.scrollY - bar - 24;
      window.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }

  // Next to each big amount, the monthly equivalent in small print: (כ־1,155 ₪ לחודש).
  function monthly(id, amount) {
    const big = $(id).parentElement;
    let note = big.querySelector('.cb-month');
    if (!note) { note = document.createElement('span'); note.className = 'cb-month'; big.append(note); }
    const month = Math.round(amount / 12);
    note.hidden = !(month >= 1);
    note.textContent = month >= 1 ? `(כ־${money(month)} לחודש)` : '';
  }
  function lines(id, rows) {
    $(id).replaceChildren(...rows.filter(Boolean).map(([label, value]) => {
      const div = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd'), b = document.createElement('bdi');
      // Saving rows are highlighted (gold on the dark cards, a navy band on the gold card).
      if (/חיסכון/.test(label)) div.className = label.startsWith('סך החיסכון') ? 'cb-save cb-total' : 'cb-save';
      dt.textContent = label; b.textContent = value; dd.append(b); div.append(dt, dd); return div;
    }));
  }
  const EXEMPT = {
    'no-business': 'אין הכנסה מהעסק, ולכן אין חובת הפקדה כעצמאים.',
    'age-2017': 'מי שהיה בן 55 ומעלה ב־1.1.2017 פטור מחובת ההפקדה.',
    'under-age': 'עד גיל 21 אין חובת הפקדה כעצמאים.',
    'over-age': 'מגיל 60 בסוף שנת המס אין חובת הפקדה כעצמאים.'
  };
  const WARNINGS = {
    'salary-deposits-high': 'ההפקדות מהשכר שהוזנו גבוהות מ־30% מהשכר המבוטח. כדאי לבדוק את המספרים בתלוש.',
    'insured-above-additional-ceiling': 'השכר המבוטח גבוה מ־291,000 ₪ בשנה, ולכן אין ניכוי לפי סעיף 47 על הפקדה כעצמאים. נשאר רק הזיכוי.',
    'regular-route-estimate': r => `הניכוי חושב במסלול "יחיד": 11% מההכנסה מהעסק עד ${n0(r.bases.regular)} ₪ (תקרה של ${n0(r.settings.regularCeiling)} ₪ פחות ${n0(Math.min(r.input.salary, r.settings.firstTier))} ₪ שהמשכורת כבר מנצלת)${r.bases.regularSalary > 0 ? `, ועוד 5% מהמשכורת שלא מבוטחת, עד ${n0(r.bases.regularSalary)} ₪` : ''}. זו פרשנות מקובלת, וכדאי לאמת אותה מול רו"ח.`,
    'age-unknown': 'לא הוזנה שנת לידה, ולכן המחשבון מניח שחובת ההפקדה חלה עליכם.',
    'study-salary-capped': 'השכר לקרן השתלמות הוגבל לתקרה של 15,712 ₪ לחודש.',
    'severance-counted': r => `הפקדות המעסיק לפיצויים, ${money(r.input.severance)} בשנה (${pct(r.input.severance / r.input.insured)} מהשכר המבוטח), נספרות לקיזוז חובת ההפקדה ולסף עמית מוטב. כך כותבים חשבים 360 לגבי הסף; לגבי החובה סעיף 2ב לא מזכיר פיצויים במפורש, ולכן כדאי לאמת מול רו"ח. הפיצויים עצמם לא נותנים זיכוי או ניכוי.`,
    'payroll-defaults': 'ההפקדות מהמשכורת חושבו לפי שיעורי החובה (6% עובד, 6.5% מעסיק, 6% פיצויים). עם המספרים מהתלוש התוצאה מדויקת יותר.',
    'credit-points-default': 'החישוב מניח 2.25 נקודות זיכוי.',
    'deposit-without-direct-benefit': 'חלק מההפקדה לפנסיה לא מקבל ניכוי או זיכוי בעצמו. הוא נדרש כדי לעבור את סף עמית מוטב או את סף ה־12% שפותח את התוספת ברובד השני.'
  };

  // 31.12 of the calculated year; the year is written only when it is not the current one
  function yearEnd(r) { return '31.12' + (r.year === new Date().getFullYear() ? '' : '.' + r.year); }

  function render(r) {
    const n = r.input, s = r.settings, d = r.duty, st = r.study, p = r.pension;
    set('cb-meta', `הכנסה מהעסק ${money(n.business)} · משכורת ${money(n.salary)} בשנה · שנת מס ${r.year}`);
    // Card 1: the duty
    if (!d.applies) {
      set('cb-duty-big', 'אין חובה'); monthly('cb-duty-big', 0); set('cb-duty-sub', ''); lines('cb-duty-lines', []);
      set('cb-duty-note', EXEMPT[d.exemptReason] || '');
    } else {
      set('cb-duty-big', d.remaining > 0 ? money(d.remaining) : money(0)); monthly('cb-duty-big', d.remaining);
      set('cb-duty-sub', d.remaining > 0 ? 'נשאר להפקיד עד 31 בדצמבר' + (r.year === new Date().getFullYear() ? '' : ' ' + r.year) : d.coveredBySalary ? 'ההפקדות מהמשכורת מכסות את החובה' : 'החובה כבר מולאה');
      lines('cb-duty-lines', [['חובה לפני קיזוז', money(d.rawRounded)], d.offset > 0 && ['מקוזז: הפקדות לפנסיה מהמשכורת', minus(d.offset)], Math.min(n.paidPension, d.afterOffset) > 0 && ['כבר הפקדתם כעצמאים', minus(Math.min(n.paidPension, d.afterOffset))]]);
      set('cb-duty-note', 'החובה מחושבת על ההכנסה מהעסק בלבד. לקרן השתלמות אין חובה.');
    }
    // Where to deposit: the pension card is hidden for "study fund only", the study card for "pension only".
    const maxCard = $('cb-max-title').closest('article'), studyCard = $('cb-study-title').closest('article');
    maxCard.hidden = r.scope === 'study'; studyCard.hidden = r.scope === 'pension';
    maxCard.parentElement.classList.toggle('cb-two', r.scope !== 'both');
    // Card 2: maximizing the pension benefit. Every line says which amount it is part of.
    const dutyPart = d.applies ? d.remaining : 0;
    const noBenefit = Math.max(0, r.pensionTotal - p.deduction - p.credit);
    const ofTotal = n.paidPension > 0 ? `מתוך ${n0(r.pensionTotal)}: ` : '';
    const pensionNi = r.ni.pension, curPension = r.current.pension.saving + r.current.ni.pension;
    const morePension = Math.max(0, p.saving + pensionNi - curPension);
    set('cb-max-big', money(r.pensionAdditional)); monthly('cb-max-big', r.pensionAdditional);
    set('cb-max-sub', r.pensionAdditional > 0 ? (n.paidPension > 0 ? 'השלמה כעצמאים עד ' + yearEnd(r) : 'להפקדה כעצמאים עד ' + yearEnd(r)) : 'כבר מיציתם את הטבת המס בפנסיה');
    lines('cb-max-lines', [
      n.paidPension > 0 && ['ההפקדה השנתית שממצה את ההטבה', money(r.pensionTotal)],
      n.paidPension > 0 && ['כבר הפקדתם', minus(n.paidPension)],
      [ofTotal + 'מוכר כניכוי מההכנסה', money(p.deduction)],
      [ofTotal + 'מזכה בזיכוי של 35%', money(p.credit)],
      noBenefit >= 1 && [ofTotal + 'סכום ללא הטבה שנדרש לעמית מוטב', money(noBenefit)],
      [n.paidPension > 0 ? `החיסכון במס הכנסה על ${n0(r.pensionTotal)}` : 'החיסכון במס הכנסה', money(p.saving)],
      pensionNi >= 1 && ['החיסכון בביטוח לאומי ובריאות', money(pensionNi)],
      ['סך החיסכון', money(p.saving + pensionNi)],
      n.paidPension > 0 && r.pensionAdditional > 0 && ['מהחיסכון, בזכות ההשלמה', money(morePension)]
    ]);
    const deductionBase = p.route === 'mutav' ? r.bases.A + r.bases.E : r.bases.regular;
    const cap = p.creditCap;
    const explain = [];
    if (p.deduction > 0) explain.push(p.route === 'mutav'
      ? `ניכוי: עד 11% מ־${n0(deductionBase)} ₪ הכנסה שלא מבוטחת בפנסיה דרך העבודה.`
      : `ניכוי: עד 11% מ־${n0(deductionBase)} ₪ מההכנסה מהעסק${r.bases.regularSalary > 0 ? ` ועד 5% מ־${n0(r.bases.regularSalary)} ₪ משכורת שלא מבוטחת בפנסיה` : ''}.`);
    else if (n.insured >= s.additionalIncomeCeiling) explain.push('ניכוי: אין, כי המשכורת המבוטחת גבוהה מ־291,000 ₪ בשנה.');
    if (p.credit > 0) explain.push(`זיכוי: עד ${n0(cap.cap)} ₪, ו־35% ממנו יורדים מהמס.`);
    if (dutyPart > 0 && r.pensionAdditional > 0) explain.push(`הסכום כולל את ה־${money(Math.min(dutyPart, r.pensionAdditional))} של חובת ההפקדה.`);
    set('cb-max-note', explain.join(' '));
    // A lower deposit in which every shekel gets a deduction or a credit, when the full benefit needs a part without one.
    const alt = r.alternative;
    $('cb-max-alt').hidden = !alt;
    $('cb-alt-why').hidden = !alt;
    $('cb-max-label').hidden = !alt;
    $('cb-max-main').parentElement.classList.toggle('has-alt', !!alt);
    // With two options, the card title already says "as self-employed": the deadline line is kept only for a top-up after a deposit.
    $('cb-max-sub').hidden = !!alt && !(n.paidPension > 0);
    $('cb-alt-sub').hidden = !(n.paidPension > 0);
    if (alt) {
      const altSaving = alt.result.saving + alt.niPension, fullSaving = p.saving + pensionNi;
      const extra = r.pensionTotal - alt.deposit, extraSaving = Math.max(0, fullSaving - altSaving);
      set('cb-alt-head', 'אפשרות 1: כל שקל מוריד מס');
      set('cb-max-label', 'אפשרות 2: מיצוי מלא של ההטבה');
      set('cb-alt-big', money(alt.additional)); monthly('cb-alt-big', alt.additional);
      set('cb-alt-sub', n.paidPension > 0 ? 'השלמה כעצמאים עד ' + yearEnd(r) : 'להפקדה כעצמאים עד ' + yearEnd(r));
      lines('cb-alt-lines', [
        n.paidPension > 0 && ['ההפקדה השנתית', money(alt.deposit)],
        ['מוכר כניכוי מההכנסה', money(alt.result.deduction)],
        ['מזכה בזיכוי של 35%', money(alt.result.credit)],
        ['החיסכון במס הכנסה', money(alt.result.saving)],
        alt.niPension >= 1 && ['החיסכון בביטוח לאומי ובריאות', money(alt.niPension)],
        ['סך החיסכון', money(alt.result.saving + alt.niPension)]
      ]);
      set('cb-alt-why', `יש לכם שתי אפשרויות. באפשרות 1 כל שקל שתפקידו מוריד לכם מס. באפשרות 2 מפקידים יותר וחוסכים יותר בסך הכול, אבל ${n0(noBenefit)} ₪ ממנה לא מורידים מס בעצמם. הם רק פותחים את ההטבה הגדולה.`);
      set('cb-alt-note', `ההפרש בין האפשרויות הוא ${n0(extra)} ₪ הפקדה, והוא חוסך עוד ${n0(extraSaving)} ₪, כלומר כ־${Math.round(extra > 0 ? extraSaving / extra * 100 : 0)}% ממנו. כדאי לבחור לפי היכולת להפקיד, לא רק לפי המס.`);
    }
    // Card 3: the study fund. Like the pension cards, the big number is what is left to deposit after what was paid.
    const paidStudy = n.paidStudy > 0;
    set('cb-study-big', money(r.studyAdditional)); monthly('cb-study-big', r.studyAdditional);
    set('cb-study-sub', !paidStudy ? 'פטור ממס על הרווחים' : r.studyAdditional > 0 ? 'השלמה כעצמאים עד ' + yearEnd(r) + ', פטור ממס על הרווחים' : 'מיציתם את תקרת הפטור ממס על הרווחים');
    lines('cb-study-lines', [
      paidStudy && ['תקרת הפקדה פטורה ממס', money(Math.min(r.studyTotal, st.exemptCeiling))],
      paidStudy && ['כבר הפקדתם', minus(n.paidStudy)],
      [paidStudy ? 'מתוך ההפקדה, מוכרים כהוצאה' : 'מתוכם מוכרים כהוצאה', money(st.deduction)],
      ['חיסכון במס הכנסה בזכות ההוצאה', money(st.saving)],
      r.ni.study >= 1 && ['חיסכון בביטוח לאומי ובריאות', money(r.ni.study)],
      ['סך החיסכון', money(st.saving + r.ni.study)],
      st.aboveCeiling > 0 && ['מעבר לתקרה, בלי הטבה', money(st.aboveCeiling)]
    ]);
    // The deduction alone: depositing only the recognized expense keeps the same tax benefit, but not the exemption on the rest.
    // Not shown once what was already deposited covers the whole recognized expense.
    const studyOnly = st.deduction >= 1 && r.studyTotal - st.deduction >= 1 && n.paidStudy < st.deduction;
    $('cb-study-only').hidden = !studyOnly;
    if (studyOnly) set('cb-study-only', `רוצים רק את הטבת המס של הוצאה מוכרת? מספיק להפקיד ${money(st.deduction)}${paidStudy ? ' בסך הכול' : ''}. רוצים למקסם את כל תקרת הפטור ממס על הרווחים העתידיים? תפקידו ${money(Math.min(r.studyTotal, st.exemptCeiling))}${paidStudy ? ' בסך הכול' : ''}.`);
    set('cb-study-note', st.base <= 0 && n.business > 0 ? 'אין הוצאה מוכרת: המשכורת שעליה המעסיק מפקיד לקרן כבר ממצה את תקרת ההכנסה. הפטור על הרווחים עד ' + money(st.exemptCeiling) + ' נשאר, בנפרד מהקרן כשכירים.' : 'תקרת הפטור של ' + money(st.exemptCeiling) + ' כעצמאים נפרדת מקרן ההשתלמות שלכם כשכירים.');
    // Summary
    set('cb-sum-additional', money(r.summary.additional));
    set('cb-sum-saving', money(r.summary.totalSaving));
    set('cb-sum-cost', money(Math.max(0, r.summary.effectiveCost)));
    set('cb-sum-savings', money(r.summary.toSavings));
    set('cb-sum-note', `החיסכון והעלות מחושבים על כל ההפקדות כעצמאים השנה, כולל מה שכבר הפקדתם. מתוך החיסכון: ${money(r.summary.taxSaving)} במס הכנסה ו־${money(r.summary.niSaving)} בביטוח לאומי ובריאות (אומדן לעצמאי עד גיל הפרישה, כשהמשכורת מנצלת קודם את המדרגה המופחתת ואת התקרה). הזיכוי מוגבל למס שנשאר לתשלום.` + (r.summary.alreadySaving > 0 ? ` מתוך החיסכון, ${money(r.summary.alreadySaving)} כבר מגיעים לכם מההפקדות שביצעתם.` : ''));
    const warnings = r.warnings.map(key => typeof WARNINGS[key] === 'function' ? WARNINGS[key](r) : WARNINGS[key]).filter(Boolean);
    $('cb-warning-list').replaceChildren(...warnings.map(text => { const li = document.createElement('li'); li.textContent = text; return li; }));
    $('cb-warnings').hidden = !warnings.length;
    renderDetail(r);
  }

  function table(title, rows, cls = '') {
    const wrap = document.createElement('section'), h = document.createElement('h4'), t = document.createElement('table');
    h.textContent = title; t.className = 'cb-table ' + cls;
    const body = document.createElement('tbody');
    for (const [label, formula, value] of rows.filter(Boolean)) {
      const tr = document.createElement('tr'), th = document.createElement('th'), f = document.createElement('td'), v = document.createElement('td');
      th.scope = 'row'; th.textContent = label; f.className = 'cb-f'; f.textContent = bidi(formula || ''); v.className = 'cb-v'; v.textContent = value ?? '';
      tr.append(th, f, v); body.append(tr);
    }
    t.append(body); wrap.append(h, t); return wrap;
  }

  function renderDetail(r) {
    const n = r.input, s = r.settings, d = r.duty, st = r.study, b = r.bases, p = r.pension;
    const half = s.averageMonthlyWage * 6, cap = p.creditCap, lim = p.limit;
    const parts = [];
    parts.push(table('הנתונים לשנה', [
      ['הכנסה מהעסק', '', money(n.business)],
      ['משכורת', '', money(n.salary)],
      ['מתוכה מבוטחת בפנסיה', '', money(n.insured)],
      ['מתוכה לא מבוטחת', `${n0(n.salary)} − ${n0(n.insured)}`, money(n.uninsuredSalary)],
      ['שכר לקרן השתלמות כשכירים', n.studySalaryCapped ? `עד ${n0(s.studySalaryCap)} × 12` : '', money(n.studySalary)],
      ['הפקדות לפנסיה מהמשכורת', `${n0(n.employee)} + ${n0(n.employer)} + ${n0(n.severance)}`, money(n.salaryDeposits)],
      ['מס הכנסה לפני הפקדות כעצמאים', `${n0(r.grossTax)} − ${n0(r.personalCredits)} נקודות זיכוי וזיכוי מהתלוש`, money(r.taxWithoutDeposits)]
    ]));
    parts.push(table('חובת ההפקדה: חוק פנסיה חובה לעצמאים', [
      ['עד מחצית השכר הממוצע', `${n0(d.first)} × 4.45%`, money(d.first * s.mandatoryLowRate)],
      ['עד השכר הממוצע', `${n0(d.second)} × 12.55%`, money(d.second * s.mandatoryHighRate)],
      ['חובה לפני קיזוז', `מחצית השכר הממוצע היא ${n0(half)}`, money(d.rawRounded)],
      ['קיזוז הפקדות מהמשכורת', 'עובד + מעסיק + פיצויים (סעיף 2ב)', money(d.offset)],
      ['כבר הופקד כעצמאים', '', money(n.paidPension)],
      ['יתרה', d.applies ? '' : (EXEMPT[d.exemptReason] || ''), money(d.applies ? d.remaining : 0)]
    ]));
    parts.push(table('קרן השתלמות: סעיפים 17(5א) ו־9(16ב)', [
      ['תקרת ההכנסה אחרי המשכורת', `${n0(s.studyIncomeCeiling)} − ${n0(n.studySalary)}`, money(st.baseCeiling)],
      ['בסיס לניכוי', `min(${n0(n.business)}, ${n0(st.baseCeiling)})`, money(st.base)],
      ['הוצאה מוכרת מרבית', `min(${n0(st.base)} × 4.5%, ${n0(s.studyMaxDeduction)})`, money(st.maxDeduction)],
      ['חיסכון במס', `${n0(st.taxBefore)} − ${n0(st.taxAfter)}`, money(st.saving)],
      ['מעבר לתקרה', '', money(st.aboveCeiling)]
    ]));
    parts.push(table('פנסיה: ניכוי לפי סעיף 47', [
      ['כל ההכנסה החייבת (T)', `${n0(n.business + n.salary)} − ${n0(st.deduction)} השתלמות`, money(b.T)],
      ['הכנסה שאינה מבוטחת (N)', `${n0(b.T)} − ${n0(b.I)}`, money(b.N)],
      ['רובד ראשון (A)', `min(N, min(T, ${n0(s.firstTier)}) − ${n0(b.I)})`, money(b.A)],
      ['הכנסה נוספת (E)', `min(N, ${n0(s.firstTier)}, min(T, ${n0(s.additionalIncomeCeiling)}) − max(${n0(b.I)}, ${n0(s.firstTier)}))`, money(b.E)],
      ['סף עמית מוטב', `${n0(s.mutavThreshold)} − ${n0(n.salaryDeposits)} מהמשכורת`, money(Math.max(0, s.mutavThreshold - n.salaryDeposits))],
      ['מסלול', p.route === 'mutav' ? 'עמית מוטב' : 'עמית שאינו מוטב (אומדן)', ''],
      p.route === 'mutav' && ['ניכוי ברובד הראשון', `min(${n0(r.pensionTotal)}, ${n0(b.A)} × 11%)`, money(lim.first)],
      ['ניכוי ברובד השני', `${n0(p.route === 'mutav' ? b.E : b.regular)} × 7% + עד 4% מעל 12%`, money(lim.second)],
      p.route === 'regular' && b.regularSalary > 0 && ['ניכוי על משכורת לא מבוטחת', `${n0(b.regularSalary)} × 5%`, money(lim.salaryPart)],
      ['תקרת הניכוי בהפקדה הזו', '', money(lim.limit)],
      ['ניכוי שנבחר', 'החלוקה שנותנת את החיסכון הגדול ביותר', money(p.deduction)],
      ['חיסכון בזכות הניכוי', `${n0(p.taxBefore)} − ${n0(p.taxBefore - p.deductionSaving)}`, money(p.deductionSaving)]
    ]));
    parts.push(table('פנסיה: זיכוי לפי סעיף 45א', [
      ['השלמה ל־7% מהשכר המבוטח', `${n0(Math.min(n.insured, s.firstTier))} × 7% − ${n0(n.employee)}`, money(cap.insuredRoom)],
      ['5% מההכנסה שאינה מבוטחת', `${n0(cap.otherBase)} × 5%`, money(s.creditOtherRate * cap.otherBase)],
      ['0.5% לעצמאים', n.disability ? 'נוכתה הוצאה לאובדן כושר' : `${n0(cap.extraBase)} × 0.5%`, money(s.creditSelfExtraRate * cap.extraBase)],
      ['תקרת ההפקדה לזיכוי', '', money(cap.cap)],
      ['הפקדה לזיכוי', `min(${n0(r.pensionTotal)} − ${n0(p.deduction)}, ${n0(cap.cap)})`, money(p.credit)],
      ['חיסכון בזכות הזיכוי', `${n0(p.credit)} × 35%, עד המס שנשאר`, money(p.creditSaving)]
    ]));
    const niB = r.ni.before, niA = r.ni.after;
    parts.push(table('ביטוח לאומי ובריאות על ההכנסה מהעסק (אומדן)', [
      ['לפני ההפקדות כעצמאים', 'ההכנסה מהעסק, אחרי ניכוי 52% מדמי הביטוח הלאומי', money(niB.national + niB.health)],
      ['אחרי ההוצאה להשתלמות והניכוי לפנסיה', `${n0(n.business)} − ${n0(st.deduction)} − ${n0(p.deduction)}`, money(niA.national + niA.health)],
      ['חיסכון בזכות קרן ההשתלמות', '', money(r.ni.study)],
      ['חיסכון בזכות הפנסיה', '', money(r.ni.pension)]
    ]));
    parts.push(table('סיכום', [
      ['להשלמה עד ' + yearEnd(r), `${n0(r.pensionAdditional)} פנסיה + ${n0(r.studyAdditional)} השתלמות`, money(r.summary.additional)],
      ['חיסכון במס הכנסה', `${n0(st.saving)} + ${n0(p.saving)}`, money(r.summary.taxSaving)],
      ['חיסכון בביטוח לאומי ובריאות', `${n0(r.ni.study)} + ${n0(r.ni.pension)}`, money(r.summary.niSaving)],
      ['עלות בפועל', `${n0(r.summary.selfDeposits)} − ${n0(r.summary.taxSaving)} − ${n0(r.summary.niSaving)}`, money(Math.max(0, r.summary.effectiveCost))]
    ]));
    const entry = Settings.TAX_SETTINGS[r.year];
    const params = ['averageMonthlyWage', 'mutavThreshold', 'firstTier', 'incomeCeiling', 'regularCeiling', 'additionalIncomeCeiling', 'studyIncomeCeiling', 'studyExemptCeiling', 'studySalaryCap', 'creditPointValue']
      .map(key => [entry[key].name, entry[key].source + ' · נבדק ' + entry[key].verified.split('-').reverse().join('.'), n0(entry[key].value)]);
    parts.push(table('הנתונים לשנת ' + r.year + ' ומקורותיהם', params, 'cb-params'));
    $('cb-detail-body').replaceChildren(...parts);
  }

  function reset() {
    hideResults(); last = null;
    $('cb-detail').open = false;
    $('cb-optional').open = false;
    for (const id of [...moneyIds, 'cb-birth', 'cb-points']) $(id)?.removeAttribute('aria-invalid');
    setTimeout(() => { syncMode(); syncPeriod(); syncToggles(); });
  }

  function sendSummary() {
    if (!last) return;
    const r = last, n = r.input;
    try { navigator.sendBeacon('/api/count', 'contact:summary-combined'); } catch (_) { /* counting is optional */ }
    const message = [
      'שלום רועי, הגעתי ממחשבון ההטבות (עצמאי וגם שכיר). זה הסיכום שלי לשנת ' + r.year + ':',
      'הכנסה מהעסק ' + money(n.business) + ', משכורת ' + money(n.salary) + ' בשנה',
      'פנסיה, חובת הפקדה שנשארה: ' + money(r.duty.applies ? r.duty.remaining : 0),
      r.scope !== 'study' && 'פנסיה, השלמה כעצמאים עד ' + yearEnd(r) + ' למיצוי ההטבות: ' + money(r.pensionAdditional),
      r.scope !== 'study' && r.alternative && 'או אפשרות נמוכה יותר, שבה כל שקל מקבל הטבה: ' + money(r.alternative.additional),
      r.scope !== 'pension' && 'קרן השתלמות, השלמה כעצמאים עד ' + yearEnd(r) + ': ' + money(r.studyAdditional) + ' (מוכר כהוצאה ' + money(r.study.deduction) + ')',
      'חיסכון משוער במס הכנסה: ' + money(r.summary.taxSaving),
      'חיסכון משוער בביטוח לאומי ובריאות: ' + money(r.summary.niSaving),
      'אשמח לתאם שיחת התאמה.'
    ].filter(Boolean).join('\n').replace(/[⁦-⁩]/g, '');
    const address = 'https://wa.me/972552316188?text=' + encodeURIComponent(message);
    const opened = window.open(address, '_blank');
    if (opened) opened.opener = null; else window.location.href = address;
  }

  // Switching mode puts the cursor back in the income field, as when the page opens.
  modeInputs.forEach(input => input.addEventListener('change', () => { syncMode(); $('income').focus({ preventScroll: true }); }));
  periodInputs.forEach(input => input.addEventListener('change', () => { syncPeriod(); hideResults(); }));
  depUnitInputs.forEach(input => input.addEventListener('change', () => { for (const id of payrollIds) $(id).value = ''; syncPeriod(); hideResults(); }));
  $('cb-months').addEventListener('change', () => { syncPeriod(); hideResults(); });
  document.querySelectorAll('input[name="cb-paid"]').forEach(input => input.addEventListener('change', () => { syncToggles(); hideResults(); if (paidYes()) $('cb-paid-pension').focus(); }));
  for (const id of ['cb-pension', 'cb-study']) $(id).addEventListener('change', () => { syncToggles(); hideResults(); });
  for (const id of moneyIds) {
    const input = $(id);
    input.addEventListener('input', () => { formatMoneyInput(input); input.removeAttribute('aria-invalid'); hideResults(); set('error', ''); });
    input.addEventListener('blur', () => { if (isPercentField(id)) return; const value = parseIncome(input.value); if (Number.isFinite(value)) input.value = moneyFormatter.format(Math.round(value)); });
  }
  for (const id of ['cb-birth', 'cb-points']) $(id).addEventListener('input', () => { $(id).removeAttribute('aria-invalid'); hideResults(); set('error', ''); });
  $('disability-deduction').addEventListener('change', () => { if (active()) hideResults(); });
  document.querySelectorAll('input[name="maximum-scope"]').forEach(input => input.addEventListener('change', () => { if (active()) hideResults(); }));
  $('income').addEventListener('input', () => { if (active()) hideResults(); });
  document.querySelectorAll('#salary-panel .cb-info').forEach(button => button.addEventListener('click', () => {
    const help = $(button.getAttribute('aria-controls')), open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open)); help.hidden = !open;
  }));
  $('cb-send').addEventListener('click', sendSummary);
  // In combined mode, Enter or Tab on the business income moves on to the salary instead of calculating.
  $('income').addEventListener('keydown', event => {
    if (!active()) return;
    if ((event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) || (event.key === 'Enter' && !event.isComposing)) {
      event.preventDefault(); event.stopImmediatePropagation(); $('cb-salary').focus({ preventScroll: window.matchMedia('(pointer: coarse)').matches });
    }
  }, true);
  // Tab on the salary calculates, as the "חשבו את ההטבה" button does (the payslip boxes stay optional).
  $('cb-salary').addEventListener('keydown', event => {
    if (!active() || event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    const form = $('calculator');
    if (form.requestSubmit) form.requestSubmit(); else form.querySelector('button[type="submit"]').click();
  });
  // Phones: when a field gets the focus, bring it up near the top so the keyboard does not cover it.
  $('calculator').addEventListener('focusin', event => {
    const input = event.target;
    if (!input.matches('input[type="text"], select') || !window.matchMedia('(pointer: coarse)').matches) return;
    // Move only as far as needed: the field and its label stay just above the keyboard, the rest of the form in view.
    setTimeout(() => {
      const bar = document.querySelector('.topbar');
      const top = (bar ? bar.offsetHeight : 0) + 12;
      const vv = window.visualViewport;
      let visible = vv ? vv.height : window.innerHeight;
      // no keyboard measured (some phones report it late): assume it takes the lower ~45% of the screen
      if (visible > window.innerHeight * 0.8) visible = window.innerHeight * 0.55;
      const box = (input.closest('.cb-field, .field-tile') || input).getBoundingClientRect();
      let shift = 0;
      if (input.id === 'cb-salary') {
        // the salary opens its section: "המשכורת שלי" sits at the top of the window, the field under it
        shift = $('salary-panel').getBoundingClientRect().top - top;
      } else {
        if (box.bottom > visible - 20) shift = box.bottom - (visible - 20);
        if (box.top - shift < top) shift = box.top - top;
      }
      if (Math.abs(shift) > 4) window.scrollTo({ top: Math.max(0, window.scrollY + shift), behavior: 'smooth' });
    }, 350);
  });
  // "מכירים עצמאי..." comes before the notes and the footer, as in the self-employed results.
  $('share-calculator').after($('cb-notes'));
  // A link to ?mode=combined (from the guides page) opens straight on "עצמאי וגם שכיר".
  if (new URLSearchParams(location.search).get('mode') === 'combined' || location.hash === '#combined') {
    const combined = modeInputs.find(input => input.value === 'combined');
    if (combined) combined.checked = true;
  }
  syncMode(); syncPeriod(); syncToggles();
  window.CombinedUI = { active, submit, reset };
})();
