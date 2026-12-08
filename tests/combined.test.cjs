// "Self-employed and salaried": each scenario states the hand calculation, then compares it with the engine.
// 2026 numbers: brackets 10% to 84,120, 14% to 120,720, 20% to 228,000, 31% to 301,200, 35% to 560,280.
// Credit point 2,904 a year; 2.25 points = 6,534. Unless stated, payroll deposits are given explicitly.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.CALCULATOR_TEST_ROOT || path.join(__dirname, '..');
const E = require(path.join(root, 'combined-engine.js'));
const S = require(path.join(root, 'tax-settings.js'));
const near = (actual, expected, tolerance = 0.01) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
const base = { year: 2026, creditPoints: 2.25 };
const run = input => { const r = E.calculate({ ...base, ...input }); assert.ok(r.ok, JSON.stringify(r.errors)); return r; };
// Tax with 2.25 credit points, by brackets (hand formula, independent of the engine).
const tax = income => {
  const b = [[84120, .10], [120720, .14], [228000, .20], [301200, .31], [560280, .35], [721560, .47], [Infinity, .50]];
  let lower = 0, t = 0; for (const [upper, rate] of b) { t += Math.max(0, Math.min(income, upper) - lower) * rate; lower = upper; }
  return t;
};

test('settings: every 2026 parameter has a value, a source and a verification date', () => {
  for (const [key, item] of Object.entries(S.TAX_SETTINGS[2026])) {
    assert.ok(item.value !== undefined && item.name && item.source && /^\d{4}-\d{2}-\d{2}$/.test(item.verified), key);
  }
  for (const year of [2024, 2025, 2026]) assert.equal(typeof S.settings(year).firstTier, 'number');
});

test('settings match the tables of the self-employed-only calculation', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const core = html.slice(html.indexOf('const TAX_DATA'), html.indexOf('function renderParameters'));
  const api = vm.runInNewContext(core + '\n;({TAX_DATA,STUDY_DATA})', { Intl, console });
  for (const year of [2024, 2025, 2026]) {
    const s = S.settings(year), t = api.TAX_DATA[year], st = api.STUDY_DATA[year];
    assert.equal(JSON.stringify(s.brackets), JSON.stringify(t.brackets.map(([u, r]) => [u, r])), 'brackets ' + year);
    for (const key of ['averageMonthlyWage', 'mutavThreshold', 'incomeCeiling', 'firstTier', 'regularCeiling']) assert.equal(s[key], t[key], key + ' ' + year);
    assert.equal(s.studyExemptCeiling, st.ceiling); assert.equal(s.studyIncomeCeiling, st.taxableIncome); assert.equal(s.studyMaxDeduction, st.maxDeductible);
  }
});

test('page: the choice is at the top, self-employed only is the default, and no amount reaches analytics', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /<form id="calculator" novalidate>\n<fieldset class="mode-choice">[\s\S]*?value="self" checked/);
  assert.match(html, /if\(window\.CombinedUI\?\.active\(\)\)return window\.CombinedUI\.submit/);
  assert.ok(html.includes('המחשבון נועד להמחשה ולהערכת הטבות המס בהתאם לנתונים שהוזנו ולהוראות הדין הרלוונטיות.'));
  const ui = fs.readFileSync(path.join(root, 'combined-ui.js'), 'utf8');
  // The only network calls: a label-only counter, and WhatsApp opened from the visitor's click.
  assert.deepEqual([...ui.matchAll(/sendBeacon\(([^)]*)\)/g)].map(m => m[1]), ["'/api/count', 'contact:summary-combined'"]);
  assert.ok(!/gtag|dataLayer|fetch\(/.test(ui));
  assert.match(ui, /\$\('cb-send'\)\.addEventListener\('click', sendSummary\)/);
});

test('1. self-employed only (no salary): 200,000 from the business', () => {
  // Study: 200,000 × 4.5% = 9,000; saving 9,000 × 20% = 1,800. T' = 191,000.
  // A = 116,400, E = 74,600. Deduction 116,400 × 11% + 74,600 × 11% = 12,804 + 8,206 = 21,010.
  // Deposit for the full benefit: second tier needs 16% × 74,600 = 11,936 above 26,436 -> 38,372.
  // Credit cap 5.5% × 191,000 = 10,505; credit saving 3,676.75; deduction saving 21,010 × 20% = 4,202.
  // Duty: 82,614 × 4.45% + 82,614 × 12.55% = 14,044.38 -> 14,045.
  const r = run({ business: 200000, salary: 0 });
  near(r.study.deduction, 9000); near(r.study.saving, 1800);
  assert.equal(r.bases.A, 116400); near(r.bases.E, 74600);
  assert.equal(r.full.deposit, 38372);
  near(r.pension.deduction, 21010); near(r.pension.credit, 10505);
  near(r.pension.deductionSaving, 4202); near(r.pension.creditSaving, 3676.75);
  assert.equal(r.duty.rawRounded, 14045); assert.equal(r.duty.remaining, 14045);
  // The duty is inside the 38,372, not added to it.
  assert.equal(r.summary.additional, 38372 + 20566);
});

test('2. salaried without pension deposits from salary: salary counts as non-insured income', () => {
  // Salary 120,000 (no pension, no study fund), business 100,000. Study 4,500; T' = 215,500, I = 0.
  // A = 116,400, E = min(215,500, 116,400, 215,500 − 116,400) = 99,100.
  // Deduction 12,804 + 10,901 = 23,705. Mutav needs 26,436 from the business alone; second tier 15,856 -> 42,292.
  // Credit cap 5% × 215,500 + 0.5% × 95,500 = 10,775 + 477.50 = 11,252.50.
  const r = run({ business: 100000, salary: 120000, pensionFromSalary: false, studyFromSalary: false });
  near(r.study.deduction, 4500); near(r.study.saving, 900);
  assert.equal(r.bases.I, 0); near(r.bases.E, 99100);
  assert.equal(r.full.deposit, 42292);
  near(r.pension.deduction, 23705); near(r.pension.credit, 11252.5);
  near(r.pension.deductionSaving, 23705 * .2); near(r.pension.creditSaving, 11252.5 * .35);
  // Duty on 100,000: 3,676.32 + 17,386 × 12.55% = 5,858.26 -> 5,859, nothing to offset.
  assert.equal(r.duty.remaining, 5859); assert.equal(r.duty.offset, 0);
});

test('3. deposits from salary cover the duty (your scenario, employee share at least 8,148)', () => {
  // Salary 250,000 all insured, study fund on salary, business 60,000, salary deposits 22,500.
  // Duty 60,000 × 4.45% = 2,670, less 22,500 -> 0.
  // Study: base min(60,000, 293,397 − 188,544) = 60,000 -> 2,700 at 35% = 945. Exempt only: 17,866.
  // Pension: A = 0; E = min(57,300, 116,400, 291,000 − 250,000) = 41,000; deduction 41,000 × 11% = 4,510.
  // Mutav route: 26,436 − 22,500 = 3,936 without benefit + 16% × 41,000 = 10,496 for a 4,510 deduction.
  // Single route is better: 164,400 − 116,400 = 48,000; deduction 48,000 × 11% = 5,280, no threshold to pass.
  // Credit: 7% room 8,148 − 8,200 = 0; 5% × 57,300 = 2,865 (preferred member after the deposit); no 0.5%.
  // Full deposit 5,280 + 2,865 = 8,145. Saving 945 + 5,280 × 35% + 2,865 × 35% = 945 + 1,848 + 1,002.75 = 3,795.75.
  // Deposits 8,145 + 20,566 = 28,711. pensuni.com/?p=7291 gives 8,280 (its 5% credit is on 60,000, no study fund).
  const r = run({ business: 60000, salary: 250000, employeeDeposit: 8200, employerDeposit: 7000, severanceDeposit: 7300 });
  assert.equal(r.duty.rawRounded, 2670); assert.equal(r.duty.remaining, 0); assert.ok(r.duty.coveredBySalary);
  near(r.study.base, 60000); near(r.study.deduction, 2700); near(r.study.saving, 945); near(r.study.exemptOnly, 17866);
  assert.equal(r.bases.A, 0); near(r.bases.E, 41000);
  near(r.bases.regular, 48000); assert.equal(r.pension.route, 'regular');
  assert.equal(r.full.deposit, 8145);
  near(r.pension.deduction, 5280); near(r.pension.credit, 2865);
  near(r.summary.taxSaving, 3795.75); assert.equal(r.summary.additional, 28711);
  near(r.ni.pension, 891, 1);
  near(r.summary.effectiveCost, 28711 - 3795.75 - r.summary.niSaving);
});

test('your scenario when the 22,500 split is unknown: the employee share changes the credit ceiling', () => {
  // Employee 0: room 8,148 + 2,865 = 11,013; full deposit = 5,280 (single route) + 11,013 = 16,293.
  const zero = run({ business: 60000, salary: 250000, employeeDeposit: 0, employerDeposit: 22500, severanceDeposit: 0 });
  near(zero.pension.creditCap.cap, 11013); assert.equal(zero.full.deposit, 16293);
  // Split by the statutory rates (6 / 6.5 / 6 of 18.5): employee 7,297.30 -> room 850.70, cap 3,715.70.
  const split = run({ business: 60000, salary: 250000, employeeDeposit: 22500 * 6 / 18.5, employerDeposit: 22500 * 6.5 / 18.5, severanceDeposit: 22500 * 6 / 18.5 });
  near(split.pension.creditCap.cap, 8148 - 22500 * 6 / 18.5 + 2865);
  assert.equal(split.full.deposit, 8996);
});

test('comparison with pensuni.com/?p=7291: salary 300,000 insured, business 100,000, 6 / 6.5 / 8.33', () => {
  // pensuni: deduction 5,280 (single route, 48,000 × 11%), credit 5,000, income tax 3,598, national insurance and health 891.
  // Here the study-fund expense of 4,500 lowers the credit base to 95,500: credit 4,775, deposit 10,055.
  const ins = 300000;
  const r = run({ business: 100000, salary: ins, employeeDeposit: ins * .06, employerDeposit: ins * .065, severanceDeposit: ins * .0833, studyFromSalary: false });
  assert.equal(r.pension.route, 'regular'); near(r.pension.deduction, 5280); near(r.pension.credit, 4775);
  assert.equal(r.full.deposit, 10055); near(r.pension.saving, 5280 * .35 + 4775 * .35);
  near(r.ni.pension, 891, 1);
  // pensuni's figures before and after the deduction: 16,874 and 15,983 on business income of 100,000.
  const n = E.normalize({ ...base, business: 100000, salary: ins, insured: ins });
  const total = c => c.national + c.health;
  near(total(E.insurance(n, 100000)), 16874, 1); near(total(E.insurance(n, 100000 - 5280)), 15983, 1);
});

test('lower alternative: every shekel gets a benefit (pensuni scenario: salary 120,000, 96,000 insured, business 150,000)', () => {
  // Full benefit 27,300 (pensuni's "maximum" 27,301) needs a part with no direct benefit to pass the threshold.
  // The alternative keeps the 10,392 deduction (pensuni: 10,392) and the credit; NI and health 1,754 as pensuni.
  const r = run({ business: 150000, salary: 120000, insuredSalary: 96000 });
  assert.equal(r.pensionTotal, 27300);
  assert.ok(r.alternative); near(r.alternative.result.deduction, 10392);
  near(r.alternative.deposit, r.alternative.result.deduction + r.alternative.result.credit, 0.5);
  near(r.alternative.niPension, 1754, 1); near(r.ni.pension, 2540, 1);
  // No alternative when the full benefit has no part without one.
  assert.equal(run({ business: 50000, salary: 180000 }).alternative, null);
});

test('where to deposit: pension only or study fund only, as in the self-employed calculation', () => {
  const both = run({ business: 100000, salary: 150000 });
  const pension = run({ business: 100000, salary: 150000, scope: 'pension' });
  const study = run({ business: 100000, salary: 150000, scope: 'study' });
  assert.equal(pension.studyTotal, 0); assert.equal(pension.studyAdditional, 0); assert.ok(pension.pensionTotal > 0);
  // Without the study-fund expense the pension base is larger.
  assert.ok(pension.bases.N > both.bases.N);
  assert.equal(study.pensionTotal, 0); assert.equal(study.pensionAdditional, 0); assert.equal(study.studyTotal, 20566);
  assert.equal(study.summary.additional, 20566); assert.equal(study.alternative, null);
});

test('4. salaried who still has to complete the duty', () => {
  // Salary 60,000 insured, deposits 3,600 + 3,900 + 3,600 = 11,100. Business 150,000.
  // Duty 82,614 × 4.45% + 67,386 × 12.55% = 3,676.32 + 8,456.94 = 12,133.26; less 11,100 = 1,033.26 -> 1,034.
  const r = run({ business: 150000, salary: 60000, employeeDeposit: 3600, employerDeposit: 3900, severanceDeposit: 3600 });
  near(r.duty.raw, 12133.257); assert.equal(r.duty.afterOffset, 1034); assert.equal(r.duty.remaining, 1034);
  // The duty is part of the pension recommendation and is not counted twice.
  assert.ok(r.pensionAdditional >= 1034); assert.equal(r.summary.additional, r.pensionAdditional + r.studyAdditional);
});

test('5. high insured salary and low business income: deduction only in the single route', () => {
  // Salary 300,000 insured (18,000 / 19,500 / 18,000), business 30,000.
  // Study: base min(30,000, 293,397 − 188,544) = 30,000 -> 1,350. T' = 328,650, N = 28,650.
  // I ≥ 291,000: A = 0, E = 0. Single route: min(28,650, 164,400 − 116,400) × 11% = 3,151.50.
  // Credit: 7% room 8,148 − 18,000 -> 0; 5% × 28,650 = 1,432.50; no 0.5%. Full deposit 4,584.
  // pensuni.com/?p=7291 gives 4,800 on the same data (no study fund: 30,000 × 16%).
  const r = run({ business: 30000, salary: 300000, employeeDeposit: 18000, employerDeposit: 19500, severanceDeposit: 18000 });
  assert.equal(r.bases.A, 0); assert.equal(r.bases.E, 0);
  near(r.pension.creditCap.cap, 1432.5); assert.equal(r.full.deposit, 4584); near(r.pension.deduction, 3151.5);
  near(r.pension.creditSaving, 1432.5 * .35); assert.equal(r.pension.route, 'regular');
  assert.ok(!r.warnings.includes('insured-above-additional-ceiling')); assert.ok(r.warnings.includes('regular-route-estimate'));
  assert.equal(r.duty.remaining, 0);
});

test('6. low insured salary and high business income (preferred member)', () => {
  // Salary 60,000 insured (3,600 / 3,900 / 3,600), study fund on it. Business 300,000.
  // Study base min(300,000, 293,397 − 60,000 = 233,397) -> 10,502.865. T' = 349,497.135, N = 289,497.135.
  // A = 116,400 − 60,000 = 56,400 -> 6,204. E = min(N, 116,400, 291,000 − 116,400) = 116,400 -> 12,804.
  // Mutav needs 26,436 − 11,100 = 15,336; second tier full needs 15,336 + 18,624 = 33,960.
  // Credit: room 4,200 − 3,600 = 600; 5% × 172,800 = 8,640; 0.5% × 172,800 = 864 -> 10,104.
  // Everything at 35%: (19,008 + 10,104) × 35% = 10,189.20. Duty 14,044.38 − 11,100 -> 2,945.
  const r = run({ business: 300000, salary: 60000, employeeDeposit: 3600, employerDeposit: 3900, severanceDeposit: 3600 });
  near(r.study.deduction, 10502.865);
  near(r.bases.A, 56400); near(r.bases.E, 116400);
  assert.equal(r.pension.route, 'mutav'); assert.equal(r.full.deposit, 33960);
  near(r.pension.deduction, 19008); near(r.pension.credit, 10104); near(r.pension.saving, 10189.2);
  assert.equal(r.duty.remaining, 2945);
});

test('7. no study fund as an employee: the salary does not reduce the study-fund base', () => {
  const r = run({ business: 200000, salary: 120000, studyFromSalary: false, employeeDeposit: 7200, employerDeposit: 7800, severanceDeposit: 7200 });
  near(r.study.baseCeiling, 293397); near(r.study.base, 200000); near(r.study.deduction, 9000);
});

test('8. study fund on a salary below the salary cap', () => {
  // 120,000 a year (10,000 a month, under 15,712): base min(200,000, 293,397 − 120,000 = 173,397) -> 7,802.865.
  const r = run({ business: 200000, salary: 120000, employeeDeposit: 7200, employerDeposit: 7800, severanceDeposit: 7200 });
  near(r.study.base, 173397); near(r.study.deduction, 7802.865);
  assert.ok(!r.warnings.includes('study-salary-capped'));
});

test('9. study fund on a salary above the salary cap', () => {
  // 300,000 a year -> capped at 15,712 × 12 = 188,544: base min(200,000, 104,853) -> 4,718.385.
  const r = run({ business: 200000, salary: 300000, employeeDeposit: 18000, employerDeposit: 19500, severanceDeposit: 18000 });
  near(r.input.studySalary, 188544); near(r.study.base, 104853); near(r.study.deduction, 4718.385);
  assert.ok(r.warnings.includes('study-salary-capped'));
  // The exempt ceiling stays 20,566 whatever the salary.
  assert.equal(r.study.exemptCeiling, 20566); near(r.study.exemptOnly, 20566 - 4718.385);
});

test('10. not a preferred member: a small deposit uses the regular route', () => {
  // Business 100,000, no salary, deposit 5,000: below 26,436, so the regular route.
  // Regular base min(100,000, 164,400) = 100,000: limit min(5,000, 7% × 100,000 + …) = 5,000.
  const n = E.normalize({ ...base, business: 100000, salary: 0 });
  const b = E.pensionBases(n, 0);
  assert.equal(E.deductionLimit(n, b, 5000, 'mutav'), null);
  near(E.deductionLimit(n, b, 5000, 'regular').limit, 5000);
});

test('11. preferred member through salary deposits', () => {
  // Salary deposits 26,436 or more alone make the person a preferred member: no self threshold left.
  const r = run({ business: 100000, salary: 150000, employeeDeposit: 9000, employerDeposit: 9750, severanceDeposit: 9000 });
  assert.equal(Math.max(0, 26436 - r.input.salaryDeposits), 0);
  const lim = E.deductionLimit(r.input, r.bases, 1000, 'mutav');
  assert.ok(lim !== null);
});

test('12. an extra deposit turns the user into a preferred member', () => {
  // Salary deposits 7,200 + 7,800 + 7,200 = 22,200: 4,236 more makes 26,436.
  const n = E.normalize({ ...base, business: 80000, salary: 120000, employeeDeposit: 7200, employerDeposit: 7800, severanceDeposit: 7200 });
  const b = E.pensionBases(n, 0);
  assert.equal(E.deductionLimit(n, b, 4235, 'mutav'), null);
  assert.ok(E.deductionLimit(n, b, 4236, 'mutav') !== null);
});

test('13. benefits already maximized: nothing more to deposit', () => {
  const first = run({ business: 200000, salary: 0 });
  const r = run({ business: 200000, salary: 0, paidPension: first.full.deposit, paidStudy: 20566 });
  assert.equal(r.summary.additional, 0); assert.equal(r.pensionAdditional, 0); assert.equal(r.studyAdditional, 0);
  near(r.summary.alreadySaving, r.summary.totalSaving); assert.equal(r.summary.moreSaving, 0);
});

test('14. not enough tax: no benefit is shown beyond the tax actually payable', () => {
  // Salary 60,000 + business 30,000 = 90,000: tax 8,412 + 5,880 × 14% = 9,235.20; 10 credit points = 29,040 -> 0.
  const r = run({ business: 30000, salary: 60000, creditPoints: 10, employeeDeposit: 3600, employerDeposit: 3900, severanceDeposit: 3600 });
  assert.equal(r.taxWithoutDeposits, 0);
  assert.equal(r.summary.taxSaving, 0); assert.equal(r.full.deposit, 0);
  assert.equal(r.duty.remaining, 0);
  for (const value of Object.values(r.summary)) assert.ok(value >= 0);
});

test('15. a deduction that crosses a tax bracket is priced bracket by bracket', () => {
  // Business 130,000, no salary. Study 5,850 -> T' = 124,150. Deduction 12,804 + 11% × 7,750 = 13,656.50.
  // 124,150 -> 110,493.50: 3,430 × 20% + 10,226.50 × 14% = 686 + 1,431.71 = 2,117.71 (not 13,656.50 × 20%).
  const r = run({ business: 130000, salary: 0 });
  near(r.pension.deduction, 13656.5);
  near(r.pension.deductionSaving, tax(124150) - tax(124150 - 13656.5));
  near(r.pension.deductionSaving, 2117.71);
});

test('16. boundaries around every ceiling', () => {
  const bases = (salary, business, insured = salary) => E.pensionBases(E.normalize({ ...base, business, salary, insuredSalary: insured }), 0);
  // First tier 116,400.
  assert.equal(bases(116400, 50000).A, 0); assert.equal(bases(116399, 50000).A, 1);
  // Additional income ceiling 291,000.
  assert.equal(bases(291000, 50000).E, 0); assert.equal(bases(290000, 50000).E, 1000);
  // Study-fund salary cap 15,712 a month.
  const study = monthly => E.calculate({ ...base, business: 300000, salary: monthly * 12, employeeDeposit: 0, employerDeposit: 0, severanceDeposit: 0 }).study.base;
  near(study(15712), 293397 - 188544); near(study(15713), 293397 - 188544); near(study(15711), 293397 - 188532);
  // Preferred-member threshold exactly 26,436.
  const n = E.normalize({ ...base, business: 100000, salary: 0 }), b = E.pensionBases(n, 0);
  assert.equal(E.deductionLimit(n, b, 26435, 'mutav'), null); assert.ok(E.deductionLimit(n, b, 26436, 'mutav'));
  // Duty: half the average wage (82,614) and the average wage (165,228).
  const duty = business => E.mandatory(E.normalize({ ...base, business, salary: 0 }));
  near(duty(82614).raw, 3676.323); near(duty(165228).raw, 14044.38); near(duty(400000).raw, 14044.38);
  // Duty ages: 21 to 60, and 55 or older on 1.1.2017.
  const age = birthYear => E.mandatory(E.normalize({ ...base, business: 100000, salary: 0, birthYear })).exemptReason;
  assert.equal(age(2006), 'under-age'); assert.equal(age(2005), ''); assert.equal(age(1967), ''); assert.equal(age(1966), 'over-age'); assert.equal(age(1961), 'age-2017');
  // Credit ceilings: the 0.5% stops where the insured salary reaches 232,800.
  const cap = salary => { const n2 = E.normalize({ ...base, business: 50000, salary, employeeDeposit: 0, employerDeposit: 0, severanceDeposit: 0 }); return E.creditCap(n2, E.pensionBases(n2, 0), 'mutav').extraBase; };
  assert.equal(cap(232800), 0); assert.equal(cap(232000), 800);
});

test('invalid input is refused, never turned into a negative or misleading result', () => {
  assert.equal(E.calculate({ ...base, business: -1, salary: 0 }).ok, false);
  assert.equal(E.calculate({ ...base, business: 1000, salary: 100, insuredSalary: 200 }).ok, false);
  assert.equal(E.calculate({ ...base, business: 1000, salary: 100, birthYear: 3000 }).ok, false);
  const r = run({ business: 0, salary: 100000, employeeDeposit: 6000, employerDeposit: 6500, severanceDeposit: 6000 });
  assert.equal(r.summary.additional, 0); assert.equal(r.duty.applies, false);
});

test('single route: 5% deduction on salary not insured for pension (pensuni.com/?p=7291, study fund and 0.5% aligned)', () => {
  // pensuni, salary 250,000, insured 120,000, business 120,000: deduction 11,100 = 11% × (164,400 − 116,400) + 5% × 116,400.
  // Salary 200,000 with the same insured salary: 9,280. Insured 100,000: deduction 11,100 and credit 7,640.
  const one = (salary, insuredSalary) => run({ business: 120000, salary, insuredSalary, scope: 'pension', disability: true,
    employeeDeposit: insuredSalary * .06, employerDeposit: insuredSalary * .065, severanceDeposit: insuredSalary * .0833 });
  // pensuni's recommended deposit is our lower alternative (every shekel gets a benefit).
  const alt = (salary, insuredSalary) => one(salary, insuredSalary).alternative;
  const a = alt(250000, 120000);
  assert.equal(a.result.route, 'regular'); near(a.result.deduction, 11100, 1); assert.equal(a.deposit, 17868);
  const b = alt(200000, 120000); near(b.result.deduction, 9280, 1); assert.equal(b.deposit, 16048);
  const c = alt(250000, 100000); near(c.result.deduction, 11100, 1); near(c.result.credit, 7640, 1); assert.equal(c.deposit, 18740);
  // The 5% part only covers income up to 291,000: salary 350,000 with 200,000 insured leaves 91,000, so the
  // mutav route (91,000 × 11% = 10,010) wins, as in pensuni: deposit 15,830. With 220,000 insured: 14,650.
  const e = one(350000, 200000); assert.equal(e.alternative, null);
  assert.equal(e.pension.route, 'mutav'); near(e.pension.deduction, 10010, 1); assert.equal(e.pensionTotal, 15830);
  const f = one(350000, 220000); assert.equal(f.alternative ? f.alternative.deposit : f.pensionTotal, 14650);
  // Insured salary at or above 291,000: no salary part.
  const d = one(320000, 300000); assert.equal(d.bases.regularSalary, 0);
});
