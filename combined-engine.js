// Calculation engine for people who are self-employed and also salaried. No DOM access: index.html renders the result.
// Every number comes from tax-settings.js. All amounts are annual shekels.
// Income tax only: national insurance and health are not estimated in this mode until they are professionally verified.
(function (root) {
  'use strict';
  const Settings = typeof module === 'object' && module.exports ? require('./tax-settings.js') : root.TaxSettings;
  const EPS = 1e-7;
  const finite = value => Number.isFinite(value) && value >= 0;

  function bracketTax(income, s) {
    let lower = 0, tax = 0;
    for (const [upper, rate] of s.brackets) {
      tax += Math.max(0, Math.min(income, upper) - lower) * rate;
      lower = upper;
      if (income <= upper) break;
    }
    return tax;
  }

  // Validates and completes the input. Payroll deposits left empty follow the statutory minimum rates.
  function normalize(raw) {
    const s = Settings.settings(raw.year);
    const errors = [];
    const num = (key, fallback = 0) => {
      const value = raw[key] === undefined || raw[key] === null || raw[key] === '' ? fallback : Number(raw[key]);
      if (!finite(value)) errors.push(key);
      return value;
    };
    const business = num('business');
    const salary = num('salary');
    const pensionFromSalary = raw.pensionFromSalary !== false;
    const insured = pensionFromSalary ? num('insuredSalary', salary) : 0;
    if (insured > salary + EPS) errors.push('insuredSalary');
    const studyFromSalary = raw.studyFromSalary !== false;
    const studyCap = s.studySalaryCap * 12;
    const studySalaryInput = studyFromSalary ? num('studySalary', salary) : 0;
    if (studySalaryInput > salary + EPS) errors.push('studySalary');
    const studySalary = Math.min(studySalaryInput, studyCap);
    const employee = pensionFromSalary ? num('employeeDeposit', insured * s.employeeRate) : 0;
    const employer = pensionFromSalary ? num('employerDeposit', insured * s.employerRate) : 0;
    const severance = pensionFromSalary ? num('severanceDeposit', insured * s.severanceRate) : 0;
    const creditPoints = num('creditPoints', s.defaultCreditPoints);
    const paidPension = num('paidPension');
    const paidStudy = num('paidStudy');
    const birthYear = raw.birthYear === undefined || raw.birthYear === null || raw.birthYear === '' ? null : Number(raw.birthYear);
    if (birthYear !== null && (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > raw.year)) errors.push('birthYear');
    const defaults = {
      employeeDeposit: pensionFromSalary && (raw.employeeDeposit === undefined || raw.employeeDeposit === null || raw.employeeDeposit === ''),
      employerDeposit: pensionFromSalary && (raw.employerDeposit === undefined || raw.employerDeposit === null || raw.employerDeposit === ''),
      severanceDeposit: pensionFromSalary && (raw.severanceDeposit === undefined || raw.severanceDeposit === null || raw.severanceDeposit === ''),
      creditPoints: raw.creditPoints === undefined || raw.creditPoints === null || raw.creditPoints === ''
    };
    return {
      s, errors, year: raw.year, business, salary, pensionFromSalary, insured, uninsuredSalary: salary - insured,
      studyFromSalary, studySalaryInput, studySalary, studySalaryCapped: studySalaryInput > studyCap + EPS,
      employee, employer, severance, salaryDeposits: employee + employer + severance,
      creditPoints, paidPension, paidStudy, birthYear, disability: Boolean(raw.disability), defaults,
      scope: ['pension', 'study'].includes(raw.scope) ? raw.scope : 'both'
    };
  }

  // Tax after credit points and after the 35% credit the employee already gets through payroll.
  function taxContext(n) {
    const s = n.s;
    const payrollCreditBase = Math.min(n.employee, s.creditInsuredRate * Math.min(n.insured, s.firstTier));
    const personalCredits = n.creditPoints * s.creditPointValue + s.creditRate * payrollCreditBase;
    const netTax = income => Math.max(0, bracketTax(income, s) - personalCredits);
    return { netTax, personalCredits, payrollCreditBase };
  }

  // Section 2b of the mandatory pension law: duty on business income, less deposits made for the insured salary.
  function mandatory(n) {
    const s = n.s, half = s.averageMonthlyWage * 6;
    const first = Math.min(n.business, half), second = Math.min(Math.max(0, n.business - half), half);
    const raw = first * s.mandatoryLowRate + second * s.mandatoryHighRate;
    const age = n.birthYear === null ? null : n.year - n.birthYear;
    let exemptReason = '';
    if (n.business <= 0) exemptReason = 'no-business';
    else if (n.birthYear !== null && n.birthYear <= s.mandatoryExemptBirthYear) exemptReason = 'age-2017';
    else if (age !== null && age < s.mandatoryMinAge) exemptReason = 'under-age';
    else if (age !== null && age >= s.mandatoryMaxAge) exemptReason = 'over-age';
    const applies = !exemptReason;
    const offset = n.salaryDeposits;
    const afterOffset = applies ? Math.max(0, Math.ceil(raw - offset - EPS)) : 0;
    return {
      first, second, raw, rawRounded: Math.ceil(raw - EPS), applies, exemptReason, ageKnown: n.birthYear !== null,
      offset, afterOffset, paid: n.paidPension, remaining: Math.max(0, afterOffset - n.paidPension),
      coveredBySalary: applies && raw > 0 && afterOffset === 0 && offset > 0
    };
  }

  // Sections 17(5a) and 9(16b): base = business income up to the ceiling less salary with an employer study fund.
  function studyFund(n, ctx, totalDeposit) {
    const s = n.s, total = n.business + n.salary;
    const baseCeiling = Math.max(0, s.studyIncomeCeiling - n.studySalary);
    const base = Math.min(n.business, baseCeiling);
    const maxDeduction = Math.min(base * s.studyDeductionRate, s.studyMaxDeduction);
    const deduction = Math.min(totalDeposit, maxDeduction);
    const exemptTotal = Math.min(totalDeposit, s.studyExemptCeiling);
    const taxBefore = ctx.netTax(total), taxAfter = ctx.netTax(total - deduction);
    return {
      baseCeiling, base, maxDeduction, deposit: totalDeposit, deduction,
      exemptOnly: Math.max(0, exemptTotal - deduction), aboveCeiling: Math.max(0, totalDeposit - s.studyExemptCeiling),
      exemptCeiling: s.studyExemptCeiling, saving: taxBefore - taxAfter, taxBefore, taxAfter
    };
  }

  // Section 47 bases with an insured salary (I), all taxable income (T) and non-insured income (N).
  function pensionBases(n, studyDeduction) {
    const s = n.s, T = n.business + n.salary - studyDeduction, I = n.insured, N = Math.max(0, T - I);
    const A = Math.min(N, Math.max(0, Math.min(T, s.firstTier) - I));
    const E = Math.min(N, s.firstTier, Math.max(0, Math.min(T, s.additionalIncomeCeiling) - Math.max(I, s.firstTier)));
    // Single (not preferred-member) route: the regular ceiling less the first tier the insured salary already uses,
    // as in the credit ceiling below and in pensuni's calculator (pensuni.com/?p=7291).
    // Business income up to the regular ceiling less the first tier the salary already fills, at 11%;
    // uninsured salary at 5% up to the first tier, only while the insured salary is below the additional-income
    // ceiling (291,000). As in pensuni's calculator and TheMarker's summary of section 47 for 2026.
    const business = Math.max(0, n.business - studyDeduction);
    const regular = Math.min(business, Math.max(0, s.regularCeiling - Math.min(n.salary, s.firstTier)));
    // 5% on salary not insured for pension, only on income up to the 291,000 ceiling (insured + this part).
  const regularSalary = Math.max(0, Math.min(n.uninsuredSalary, s.firstTier, s.additionalIncomeCeiling - I));
    return { T, I, N, A, E, regular, regularSalary, business };
  }

  function tier(s, base, available) {
    return Math.min(available, s.secondTierRate * base + Math.min(s.secondTierExtraRate * base, Math.max(0, available - s.secondTierExtraFrom * base)));
  }

  function deductionLimit(n, b, deposit, route) {
    const s = n.s;
    if (route === 'regular') {
      const second = tier(s, b.regular, deposit);
      const salaryPart = Math.min(Math.max(0, deposit - second), s.creditOtherRate * b.regularSalary);
      return { limit: second + salaryPart, first: 0, second, salaryPart, available: deposit };
    }
    // Deposits from salary (employee, employer and severance) count towards the preferred-member threshold.
    if (deposit + n.salaryDeposits < s.mutavThreshold - EPS) return null;
    const first = Math.min(deposit, s.firstTierRate * b.A);
    const available = Math.max(0, Math.min(deposit + n.salaryDeposits - s.mutavThreshold, deposit - first));
    const second = tier(s, b.E, available);
    return { limit: first + second, first, second, available };
  }

  // Section 45a ceiling: what is left of 7% of the insured salary after the employee's own deposits, 5% of the
  // non-insured income up to the ceiling less the insured salary, and 0.5% on business income for the self-employed.
  function creditCap(n, b, route, deposit = Infinity) {
    // A preferred member (salary deposits plus this deposit reach the threshold) keeps the higher credit ceiling,
    // whichever route the deduction takes.
    const s = n.s, isMutav = deposit + n.salaryDeposits >= s.mutavThreshold - EPS;
    const ceiling = route === 'regular' && !isMutav ? s.regularCeiling : s.incomeCeiling;
    const insuredRoom = Math.max(0, s.creditInsuredRate * Math.min(n.insured, s.firstTier) - n.employee);
    const otherBase = Math.min(b.N, Math.max(0, ceiling - Math.min(n.insured, s.firstTier)));
    const extraBase = n.disability ? 0 : Math.min(b.business, Math.max(0, s.incomeCeiling - n.insured));
    return {
      insuredRoom, otherBase, extraBase,
      cap: insuredRoom + s.creditOtherRate * otherBase + s.creditSelfExtraRate * extraBase
    };
  }

  // Best split of one deposit between deduction and credit. The same shekel is never used for both.
  function evaluate(n, ctx, b, deposit) {
    const s = n.s, taxBefore = ctx.netTax(b.T);
    let best = null;
    for (const route of ['mutav', 'regular']) {
      const lim = deductionLimit(n, b, deposit, route);
      if (!lim) continue;
      const cap = creditCap(n, b, route, deposit);
      const xs = new Set([0, lim.limit, Math.max(0, Math.min(lim.limit, deposit - cap.cap))]);
      for (let x = 0; x < lim.limit; x += 1) xs.add(x);
      for (const x of xs) {
        const credit = Math.min(Math.max(0, deposit - x), cap.cap);
        const afterDeduction = ctx.netTax(b.T - x);
        const creditSaving = Math.min(s.creditRate * credit, afterDeduction);
        const saving = taxBefore - afterDeduction + creditSaving;
        const candidate = { route, deposit, deduction: x, credit, creditCap: cap, limit: lim, deductionSaving: taxBefore - afterDeduction, creditSaving, saving, taxBefore, taxAfter: afterDeduction - creditSaving };
        if (!best || saving > best.saving + EPS || (Math.abs(saving - best.saving) <= EPS && route === 'mutav' && best.route !== 'mutav')) best = candidate;
      }
    }
    return best;
  }

  // The lowest whole-shekel deposit that gives the full benefit. The search starts from a bound at which every
  // deduction tier, the credit ceiling and the preferred-member threshold are surely covered; no 16.5% assumption.
  function fullBenefit(n, ctx, b) {
    const s = n.s;
    const bound = Math.ceil(Math.max(0, s.mutavThreshold - n.salaryDeposits) + (s.firstTierRate + s.secondTierExtraFrom + s.secondTierExtraRate) * (b.A + b.E + b.regular) + s.creditOtherRate * b.regularSalary + creditCap(n, b, 'mutav').cap + creditCap(n, b, 'regular').cap) + 1;
    const top = evaluate(n, ctx, b, bound);
    let lower = 0, upper = bound;
    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2);
      if (evaluate(n, ctx, b, middle).saving >= top.saving - 0.005) upper = middle; else lower = middle + 1;
    }
    return { deposit: lower, result: evaluate(n, ctx, b, lower), bound };
  }

  // National insurance and health tax on business income. The salary uses the reduced band and the ceiling first.
  // The base solves base + 52% of national insurance = business income, as in the self-employed calculation.
  function insurance(n, income) {
    const s = n.s, bandRoom = Math.max(0, s.niBand * 12 - n.salary), capRoom = Math.max(0, s.niCap * 12 - n.salary);
    const charges = x => {
      const base = Math.min(x, capRoom), low = Math.min(base, bandRoom), high = base - low;
      return { national: low * s.niLowRate + high * s.niHighRate, health: low * s.healthLowRate + high * s.healthHighRate, base };
    };
    if (!(income > 0)) return charges(0);
    let lo = 0, hi = income;
    for (let i = 0; i < 80; i += 1) {
      const mid = (lo + hi) / 2;
      if (mid + s.niDeductibleShare * charges(mid).national > income) hi = mid; else lo = mid;
    }
    return charges(lo);
  }
  function insuranceSaving(n, studyDeduction, pensionDeduction) {
    const total = c => c.national + c.health;
    const before = insurance(n, n.business), afterStudy = insurance(n, Math.max(0, n.business - studyDeduction));
    const after = insurance(n, Math.max(0, n.business - studyDeduction - pensionDeduction));
    return { study: total(before) - total(afterStudy), pension: total(afterStudy) - total(after), before, after };
  }

  // The most a deposit can have attributed to a deduction or a credit, over both routes.
  function attributable(n, b, deposit) {
    let best = 0;
    for (const route of ['mutav', 'regular']) {
      const lim = deductionLimit(n, b, deposit, route);
      if (lim) best = Math.max(best, Math.min(deposit, lim.limit + creditCap(n, b, route, deposit).cap));
    }
    return best;
  }
  // When the full benefit needs a part with no direct benefit (to reach the preferred-member threshold or the 12%
  // that opens the second-tier extra), the highest lower deposit in which every shekel gets a deduction or a credit.
  function lowerAlternative(n, ctx, b, pension, pensionTotal, duty) {
    if (pensionTotal - pension.deduction - pension.credit < 1) return null;
    let best = -1;
    for (let d = 0; d < pensionTotal; d += 1) if (d - attributable(n, b, d) < 0.5) best = d;
    const floor = Math.max(duty.afterOffset, n.paidPension);
    if (best < floor || best >= pensionTotal - 0.5 || best <= 0) return null;
    const result = evaluate(n, ctx, b, best);
    const ni = insuranceSaving(n, n.business + n.salary - b.T, result.deduction);
    return { deposit: best, result, niPension: ni.pension, additional: Math.max(0, best - n.paidPension) };
  }

  function calculate(raw) {
    const n = normalize(raw);
    if (n.errors.length) return { ok: false, errors: n.errors };
    const s = n.s, ctx = taxContext(n);
    const duty = mandatory(n);
    // Where to deposit: both (default), pension only or study fund only, as in the self-employed calculation.
    const studyTotal = Math.max(n.paidStudy, n.business > 0 && n.scope !== 'pension' ? s.studyExemptCeiling : 0);
    const study = studyFund(n, ctx, studyTotal);
    const bases = pensionBases(n, study.deduction);
    const full = n.business > 0 ? fullBenefit(n, ctx, bases) : { deposit: 0, result: evaluate(n, ctx, bases, 0) };
    // The recommendation covers the full benefit and the remaining duty together: the duty is never added twice.
    // Study fund only: no pension recommendation; the duty card still shows what the law requires.
    const pensionTotal = n.scope === 'study' ? n.paidPension : Math.max(full.deposit, duty.afterOffset, n.paidPension);
    const pension = evaluate(n, ctx, bases, pensionTotal);
    const pensionAdditional = Math.max(0, pensionTotal - n.paidPension);
    const studyAdditional = Math.max(0, studyTotal - n.paidStudy);
    const selfDeposits = pensionTotal + studyTotal;
    const taxSaving = study.saving + pension.saving;
    const ni = insuranceSaving(n, study.deduction, pension.deduction);
    const niSaving = ni.study + ni.pension;
    const current = (() => {
      const st = studyFund(n, ctx, n.paidStudy);
      const pe = evaluate(n, ctx, pensionBases(n, st.deduction), n.paidPension);
      const cni = insuranceSaving(n, st.deduction, pe.deduction);
      return { study: st, pension: pe, ni: cni, saving: st.saving + pe.saving + cni.study + cni.pension };
    })();
    const alternative = lowerAlternative(n, ctx, bases, pension, pensionTotal, duty);
    const warnings = [];
    if (n.insured > 0 && n.salaryDeposits > .3 * n.insured) warnings.push('salary-deposits-high');
    if (n.insured >= s.additionalIncomeCeiling && pension.deduction < 0.5) warnings.push('insured-above-additional-ceiling');
    if (pension.route === 'regular' && pension.deduction > 0) warnings.push('regular-route-estimate');
    if (!duty.ageKnown) warnings.push('age-unknown');
    if (n.studySalaryCapped) warnings.push('study-salary-capped');
    if (n.insured > 0 && (n.defaults.employeeDeposit || n.defaults.employerDeposit || n.defaults.severanceDeposit)) warnings.push('payroll-defaults');
    if (n.severance > 0) warnings.push('severance-counted');
    if (n.defaults.creditPoints) warnings.push('credit-points-default');
    if (n.business > 0 && pensionTotal > pension.deduction + pension.credit + 0.5) warnings.push('deposit-without-direct-benefit');
    return {
      ok: true, input: n, year: n.year, settings: s, personalCredits: ctx.personalCredits,
      taxWithoutDeposits: ctx.netTax(n.business + n.salary), grossTax: bracketTax(n.business + n.salary, s),
      duty, study, bases, full, pension, pensionTotal, pensionAdditional, studyTotal, studyAdditional, ni, alternative, scope: n.scope,
      summary: { additional: pensionAdditional + studyAdditional, selfDeposits, taxSaving, niSaving, totalSaving: taxSaving + niSaving, effectiveCost: selfDeposits - taxSaving - niSaving, toSavings: selfDeposits, alreadySaving: current.saving, moreSaving: Math.max(0, taxSaving + niSaving - current.saving) },
      current, warnings
    };
  }

  const api = { calculate, normalize, bracketTax, mandatory, pensionBases, deductionLimit, creditCap, evaluate, insurance, insuranceSaving };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CombinedEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
