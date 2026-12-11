const a=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm');const mod={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/financeMath.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:mod.exports,module:mod});const {wagesForPeriod}=mod.exports;
const payments=[{id:'p',worker_name:'I',amount:1000.01,paid_on:'2026-12-03',period_start:'2026-11-30',period_end:'2026-12-03'}];
const data={allocations:[{payment_id:'p',project_id:'a',day:'2026-11-30',cents:20001},{payment_id:'p',project_id:'b',day:'2026-12-03',cents:80000}],pending:[{project_id:'c',day:'2026-12-02'}]};
const nov=wagesForPeriod(payments,data,'2026-11'),dec=wagesForPeriod(payments,data,'2026-12');a.equal(nov.total,20001);a.equal(nov.paid,0);a.equal(dec.total,80000);a.equal(dec.paid,100001);a.equal(dec.pending.length,1);a.equal(nov.total+dec.total,dec.paid);a.equal(wagesForPeriod(payments,{...data,allocations:[data.allocations[0]]},'2026-12').unallocated.length,1);a.equal(wagesForPeriod(payments,data,'2026-12-01','2026-12-02').total,0);console.log('Payroll allocation assertions passed');

const accrued={payment_id:'accrued:worker',project_id:'c',day:'2026-12-02',cents:2470000,client:'C',worker_name:'Worker'};
const next=wagesForPeriod(payments,{...data,accrued:[accrued],accrualMissing:[]},'2026-12');
a.equal(next.total,80000);a.equal(next.costTotal,2550000);a.equal(next.accrued.length,1);a.equal(next.pending.length,0);a.equal(next.paid,100001);
const later=wagesForPeriod([...payments,{id:'p2',amount:24700,paid_on:'2026-12-10'}],{...data,allocations:[...data.allocations,{...accrued,payment_id:'p2'}],accrued:[],accrualMissing:[]},'2026-12');
a.equal(later.costTotal,next.costTotal);a.equal(later.total,2550000);
console.log('Accrued salary is an expense before payment and is counted once after payment');

const debtMod={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/payrollDebt.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:debtMod.exports,module:debtMod});
const {payrollDebt}=debtMod.exports;
const debtData={allocations:data.allocations,pending:[],accrued:[{...accrued,payment_id:'accrued:ivan',worker_name:'Іван',cents:951800},{...accrued,payment_id:'accrued:denys',worker_name:'Денис',cents:698000},{...accrued,payment_id:'accrued:kolya',worker_name:'Коля',cents:820200}],accrualMissing:[]};
const debt=payrollDebt(debtData);a.equal(debt.total,2470000);a.equal(debt.objects,1);a.equal(debt.people.length,3);a.equal(debt.complete,true);a.equal(payrollDebt({...debtData,accrued:[]}).total,0);a.equal(payrollDebt({...debtData,accrualMissing:[{project_id:'missing'}]}).complete,false);a.equal(payrollDebt(data).complete,false);console.log('Payroll debt independent of cash dates assertions passed');
