// Tax-year settings for the "self-employed and salaried" calculation (combined-engine.js).
// One entry per parameter: value, what it is, source and the date it was last checked.
// To add a tax year, copy the latest year, update every value, source and date, and run the tests.
// The self-employed-only calculation in index.html keeps its own tables (TAX_DATA, STUDY_DATA, INSURANCE_DATA);
// tests/combined.test.cjs checks that the shared values here match them.
(function (root) {
  'use strict';
  const MORE = 'מור, תקרות וסכומים 2026: moreinvest.co.il/media/ob5nzn0o';
  const HASHAVIM_PENSION = 'חשבים 360, הטבות מס בהפקדות לקופת גמל לקצבה 2026: hashavim.co.il/articles/finance/pension-contributions-tax-benefits-2026/';
  const HASHAVIM_STUDY = 'חשבים 360, הפרשות לקרן השתלמות לעצמאים ושכירים: hashavim.co.il/articles/taxation/training-fund-contributions-2025/';
  const OS = 'קורס הסמכה בתכנון פרישה, הפקדות סוף שנה (os-experts)';
  const BIZ_STUDY = 'ביזפורטל, שתי קרנות השתלמות וסל פטור: bizportal.co.il/longtermsavings/news/article/20046770';
  const KOL = 'כל זכות, נקודות זיכוי ממס הכנסה: kolzchut.org.il';
  const PENSUNI = 'פנסיוני, עצמאי שהוא גם שכיר (סעיף 2ב לחוק): pensuni.com/?p=4382';
  const BTL = 'ביטוח לאומי, דמי ביטוח לעצמאים 2026 (כפי שבמחשבון הקיים, INSURANCE_DATA): btl.gov.il';
  const CHECKED = '2026-12-07';
  const p = (value, name, source, verified = CHECKED) => Object.freeze({ value, name, source, verified });
  const brackets2026 = [[84120, .10], [120720, .14], [228000, .20], [301200, .31], [560280, .35], [721560, .47], [Infinity, .50]];
  const TAX_SETTINGS = Object.freeze({
    2026: Object.freeze({
      brackets: p(brackets2026, 'מדרגות מס הכנסה על הכנסה מיגיעה אישית (כולל מס יסף 3% מעל 721,560)', MORE),
      creditPointValue: p(2904, 'שווי נקודת זיכוי לשנה (242 ש"ח לחודש)', KOL),
      defaultCreditPoints: p(2.25, 'ברירת מחדל לנקודות זיכוי (תושב ישראל)', KOL),
      averageMonthlyWage: p(13769, 'שכר ממוצע במשק לחוק פנסיה חובה לעצמאים, לחודש', MORE),
      mandatoryLowRate: p(.0445, 'חובת הפקדה עד מחצית השכר הממוצע', MORE),
      mandatoryHighRate: p(.1255, 'חובת הפקדה ממחצית השכר הממוצע ועד השכר הממוצע', MORE),
      mandatoryMinAge: p(21, 'גיל תחילת חובת ההפקדה', PENSUNI),
      mandatoryMaxAge: p(60, 'גיל סיום חובת ההפקדה (בסוף שנת המס)', PENSUNI),
      mandatoryExemptBirthYear: p(1961, 'מי שנולד עד שנה זו היה בן 55 ב־1.1.2017 ופטור מהחובה', PENSUNI),
      mutavThreshold: p(26436, 'סף עמית מוטב: 16% מהשכר הממוצע, הפקדות לשנה', MORE + '; ' + HASHAVIM_PENSION),
      firstTier: p(116400, 'הכנסה מזכה, רובד ראשון (9,700 ש"ח לחודש)', MORE),
      incomeCeiling: p(232800, 'תקרת הכנסה לעמית מוטב לזיכוי', MORE),
      regularCeiling: p(164400, 'תקרת הכנסה לעמית שאינו מוטב', MORE),
      additionalIncomeCeiling: p(291000, 'תקרת "הכנסה נוספת" לסעיף 47 (פי 2.5 מהרובד)', HASHAVIM_PENSION),
      firstTierRate: p(.11, 'ניכוי ברובד הראשון, סעיף 47', HASHAVIM_PENSION),
      secondTierRate: p(.07, 'ניכוי בסיסי ברובד השני, סעיף 47', HASHAVIM_PENSION),
      secondTierExtraRate: p(.04, 'תוספת ניכוי ברובד השני על הפקדה מעבר ל־12%', HASHAVIM_PENSION),
      secondTierExtraFrom: p(.12, 'התוספת ברובד השני חלה על הפקדה מעבר לשיעור זה', HASHAVIM_PENSION),
      creditRate: p(.35, 'שיעור הזיכוי לפי סעיף 45א', HASHAVIM_PENSION),
      creditInsuredRate: p(.07, 'תקרת הפקדה לזיכוי מהשכר המבוטח', HASHAVIM_PENSION),
      creditOtherRate: p(.05, 'תקרת הפקדה לזיכוי מהכנסה שאינה מבוטחת', HASHAVIM_PENSION),
      creditSelfExtraRate: p(.005, 'תוספת זיכוי לעצמאי שלא ניכה הוצאה לאובדן כושר', HASHAVIM_PENSION),
      studyIncomeCeiling: p(293397, 'הכנסה קובעת לקרן השתלמות לעצמאי', MORE + '; ' + HASHAVIM_STUDY),
      studyDeductionRate: p(.045, 'ניכוי לקרן השתלמות לעצמאי, סעיף 17(5א)', HASHAVIM_STUDY),
      studyMaxDeduction: p(13203, 'ניכוי מרבי לקרן השתלמות לעצמאי', MORE),
      studyExemptCeiling: p(20566, 'תקרת הפקדה לפטור ממס רווחים לעצמאי, נפרדת מזו של השכיר', MORE + '; ' + BIZ_STUDY),
      studySalaryCap: p(15712, 'תקרת שכר חודשית לקרן השתלמות כשכיר', MORE + '; ' + OS),
      employeeRate: p(.06, 'הפקדת עובד לפנסיה, ברירת מחדל כשלא הוזן סכום', 'צו ההרחבה לפנסיה חובה'),
      employerRate: p(.065, 'הפקדת מעסיק לתגמולים, ברירת מחדל', 'צו ההרחבה לפנסיה חובה'),
      severanceRate: p(.06, 'הפקדת מעסיק לפיצויים, ברירת מחדל', 'צו ההרחבה לפנסיה חובה'),
      niBand: p(7703, 'ביטוח לאומי: סף המדרגה המופחתת, לחודש (60% מהשכר הממוצע)', BTL),
      niCap: p(51910, 'ביטוח לאומי: תקרת ההכנסה, לחודש', BTL),
      niLowRate: p(.0447, 'ביטוח לאומי לעצמאי, מדרגה מופחתת', BTL),
      niHighRate: p(.1283, 'ביטוח לאומי לעצמאי, מדרגה מלאה', BTL),
      healthLowRate: p(.0323, 'מס בריאות, מדרגה מופחתת', BTL),
      healthHighRate: p(.0517, 'מס בריאות, מדרגה מלאה', BTL),
      niDeductibleShare: p(.52, 'החלק מדמי הביטוח הלאומי של עצמאי שמותר בניכוי מההכנסה', BTL)
    })
  });
  // 2024 and 2025: the same frozen ceilings; values that changed are overridden with their own sources.
  const derive = (base, changes) => Object.freeze({ ...base, ...changes });
  const brackets2025 = [[84120, .10], [120720, .14], [193800, .20], [269280, .31], [560280, .35], [721560, .47], [Infinity, .50]];
  const y2025 = derive(TAX_SETTINGS[2026], {
    brackets: p(brackets2025, 'מדרגות מס הכנסה 2025', 'רשות המסים, מדרגות 2025 (כפי שבמחשבון הקיים)'),
    averageMonthlyWage: p(12536, 'שכר ממוצע במשק לחוק פנסיה חובה, לחודש', 'כפי שבמחשבון הקיים (TAX_DATA 2025)'),
    mutavThreshold: p(24069, 'סף עמית מוטב 2025', 'כפי שבמחשבון הקיים (TAX_DATA 2025)'),
    studyExemptCeiling: p(20520, 'תקרת פטור לעצמאי 2025', 'כפי שבמחשבון הקיים (STUDY_DATA 2025)'),
    niBand: p(7522, 'ביטוח לאומי: סף המדרגה המופחתת 2025, לחודש', 'כפי שבמחשבון הקיים (INSURANCE_DATA 2025)'),
    niCap: p(50695, 'ביטוח לאומי: תקרת ההכנסה 2025, לחודש', 'כפי שבמחשבון הקיים (INSURANCE_DATA 2025)'),
    healthHighRate: p((.0516 + 11 * .0517) / 12, 'מס בריאות 2025, מדרגה מלאה (5.16% בינואר, 5.17% אחר כך)', 'כפי שבמחשבון הקיים (INSURANCE_DATA 2025)')
  });
  const y2024 = derive(y2025, {
    brackets: p(brackets2025, 'מדרגות מס הכנסה 2024', 'כפי שבמחשבון הקיים (TAX_DATA 2024)'),
    studyExemptCeiling: p(20520, 'תקרת פטור לעצמאי 2024', 'כפי שבמחשבון הקיים (STUDY_DATA 2024)'),
    niCap: p(49030, 'ביטוח לאומי: תקרת ההכנסה 2024, לחודש', 'כפי שבמחשבון הקיים (INSURANCE_DATA 2024)'),
    niLowRate: p(.0287, 'ביטוח לאומי לעצמאי 2024, מדרגה מופחתת', 'כפי שבמחשבון הקיים (INSURANCE_DATA 2024)'),
    healthLowRate: p(.031, 'מס בריאות 2024, מדרגה מופחתת', 'כפי שבמחשבון הקיים (INSURANCE_DATA 2024)'),
    healthHighRate: p(.05, 'מס בריאות 2024, מדרגה מלאה', 'כפי שבמחשבון הקיים (INSURANCE_DATA 2024)')
  });
  const all = Object.freeze({ 2026: TAX_SETTINGS[2026], 2025: y2025, 2024: y2024 });
  // Plain numbers for the engine: settings(year).firstTier === 116400.
  function settings(year) {
    const entry = all[year];
    if (!entry) throw new RangeError('No tax settings for ' + year);
    return Object.freeze(Object.fromEntries(Object.entries(entry).map(([key, item]) => [key, item.value])));
  }
  const api = { TAX_SETTINGS: all, settings };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TaxSettings = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
