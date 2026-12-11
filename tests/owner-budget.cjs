const a=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm');const mod={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/ownerBudgetMath.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:mod.exports,module:mod});const {accrue,ownerTotals,recordWithdrawal}=mod.exports;
const initial={start:'2026-12-01',rates:[{day:'2026-12-01',percent:20}],accruals:[],withdrawals:[]};
const p={id:'lov',client:'Lovchuk',eligible:true,day:'2026-12-10',estimatedDay:false,baseCents:9600000};
const s=accrue(initial,[p,p,{...p,id:'unpaid',eligible:false},{...p,id:'old',day:'2026-11-30'}]);
a.equal(s.accruals.length,1);a.equal(s.accruals[0].cents,1920000);a.equal(accrue(s,[p]),s);
const paid=recordWithdrawal(s,1000000,'2026-12-12','p1');a.equal(ownerTotals(paid,'2026-12-07','2026-12-12').balance,920000);a.equal(recordWithdrawal(paid,1000000,'2026-12-12','p1'),paid);a.throws(()=>recordWithdrawal(paid,920001,'2026-12-12','p2'));
const later=accrue({...paid,rates:[...paid.rates,{day:'2026-12-14',percent:25}]},[{...p,baseCents:10000000},{...p,id:'next',day:'2026-12-14',baseCents:4000000}]);
a.equal(later.accruals[0].cents,1920000);a.equal(later.accruals[1].cents,1000000);const t=ownerTotals(later,'2026-12-14','2026-12-14');a.equal(t.balance,1920000);a.equal(t.weekAccrued,1000000);a.equal(t.weekPaid,0);a.equal(t.monthPaid,1000000);
console.log('Owner budget: eligible projects, frozen rates, unique accrual, partial withdrawals and carryover passed');