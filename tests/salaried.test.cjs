// The calculator for salaried people who also have business income (/salaried-self-employed-calculator/).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const load=(file,names='TAX_DATA,setSalaryContext,calculateMaximumPlan,calculateMandatoryDeposit,createDepositPlan,evaluateDeposit,comparePensionBenefits,selfBases,insuranceEstimate')=>{
  const html=fs.readFileSync(file,'utf8');
  const core=html.slice(html.indexOf('const TAX_DATA'),html.indexOf('function renderParameters'));
  return {html,api:vm.runInNewContext(core+'\n;({'+names+'})',{Intl})};
};
const root=process.env.SALARIED_TEST_ROOT || path.join(__dirname,'..','salaried-self-employed-calculator');
const {html,api}=load(path.join(root,'index.html'));
const original=load(path.join(process.env.CALCULATOR_TEST_ROOT || path.join(__dirname,'..'),'index.html'),'calculateMaximumPlan,calculateMandatoryDeposit').api;
const near=(actual,expected,tolerance=1e-6)=>assert.ok(Math.abs(actual-expected)<tolerance,`${actual} != ${expected}`);
test('with no salary every benefit matches the self-employed calculator',()=>{
  for(const year of [2024,2025,2026])for(const extra of [true,false])for(const income of [0,50000,116400,120000,164400,200000,232800,300000,500000,1000000])for(const scope of ['both','pension','study']){
    api.setSalaryContext(0,year);
    const a=api.calculateMaximumPlan(income,year,extra,scope),b=original.calculateMaximumPlan(income,year,extra,scope);
    assert.equal(a.minimumDeposit,b.minimumDeposit,`${year} ${income} ${scope}`);
    assert.equal(a.study.deposit,b.study.deposit);
    near(a.grandTotal,b.grandTotal);
    near(api.calculateMandatoryDeposit(income,year).deposit,original.calculateMandatoryDeposit(income,year).deposit);
  }
});
test('insured salary of 15,000 a month: tiers, credit ceiling and study-fund base shrink',()=>{
  api.setSalaryContext(15000,2026,true,true);
  const r=api.calculateMaximumPlan(120000,2026,true,'both');
  // study fund: 4.5% of (293,397 - 15,000 x 12)
  near(r.study.deduction,(293397-180000)*.045);
  assert.equal(r.study.deposit,20566);
  const bases=api.selfBases(r.income,r.data);
  assert.equal(bases.A,0);
  near(bases.B,291000-180000);
  assert.equal(r.route,'mutav');
  near(r.deduction,.11*111000);
  // no room left in 7% of the salary; 5% of the non-insured income and 0.5% of business income up to 232,800 - 180,000
  near(r.creditCap,.05*r.income+.005*52800);
  assert.equal(r.minimumDeposit,Math.ceil(r.deduction+r.creditCap-1e-8));
  // deposits from salary (18.5%) cover the legal duty
  assert.equal(api.calculateMandatoryDeposit(120000,2026).deposit,0);
});
test('insured salary above 291,000 a year leaves no section 47 deduction',()=>{
  api.setSalaryContext(25000,2026,true,true);
  const r=api.calculateMaximumPlan(60000,2026,true,'pension');
  assert.equal(r.deduction,0);
  near(r.creditCap,.05*60000);
});
test('salary deposits count towards the preferred-member threshold; the rest is completed privately',()=>{
  api.setSalaryContext(8000,2026,true,false);
  const r=api.calculateMaximumPlan(200000,2026,true,'pension');
  assert.equal(r.route,'mutav');
  near(r.deduction,.11*(116400-96000)+.11*116400);
  // 7% of the insured salary less the employee's 6%, then 5% and 0.5% up to 232,800 less the insured salary
  near(r.creditCap,(.07-.06)*96000+.05*136800+.005*136800);
  assert.ok(r.minimumDeposit+96000*.185>=r.data.mutavThreshold);
});
test('uninsured salary is qualifying income and does not offset the legal duty',()=>{
  api.setSalaryContext(12000,2026,false,false);
  const r=api.calculateMaximumPlan(80000,2026,true,'pension');
  near(api.selfBases(80000,r.data).nonInsured,224000);
  assert.equal(api.calculateMandatoryDeposit(80000,2026).deposit,Math.ceil(80000*.0445-1e-8));
});
test('salary takes the national-insurance band and ceiling first',()=>{
  api.setSalaryContext(60000,2026,true,true);
  const i=api.insuranceEstimate(300000,20000,2026);
  assert.equal(i.national,0);assert.equal(i.health,0);
  api.setSalaryContext(5000,2026,true,true);
  // 7,703 band less 5,000 salary: business income above 2,703 a month pays the high rate
  const j=api.insuranceEstimate(150000,10000,2026);
  assert.ok(j.national>10000*.1283*0.9);
});
test('the minimum deposit keeps the full benefit and one shekel less loses some',()=>{
  for(const [monthly,business,pension,study] of [[15000,120000,true,true],[8000,200000,true,false],[12000,80000,false,false],[6000,40000,true,true],[20000,250000,true,true]]){
    api.setSalaryContext(monthly,2026,pension,study);
    const r=api.calculateMaximumPlan(business,2026,true,'pension');
    const best=p=>['regular','mutav'].map(route=>api.evaluateDeposit(r.income,p,r.data,route,true,0,2026)).filter(Boolean).sort(api.comparePensionBenefits)[0];
    near(best(r.minimumDeposit).combinedBenefit,r.combinedBenefit);
    near(best(r.minimumDeposit+5000).combinedBenefit,r.combinedBenefit);
    if(r.minimumDeposit>0)assert.ok(best(r.minimumDeposit-1).combinedBenefit<r.combinedBenefit-1e-7);
  }
});
test('page asks for the salary and points business-only visitors to the self-employed calculator',()=>{
  assert.match(html,/<input id="salary" type="text"/);
  assert.match(html,/id="salary-pension" type="checkbox" checked/);
  assert.match(html,/id="salary-study" type="checkbox" checked/);
  assert.match(html,/rel="canonical" href="https:\/\/romanoinvest\.co\.il\/salaried-self-employed-calculator\/"/);
  assert.match(html,/href="\/self-employed-tax-calculator\/"/);
  for(const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(m[1]);
});
