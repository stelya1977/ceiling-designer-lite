const a=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm')
function load(path){const m={exports:{}};const t=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});a.equal(t.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);vm.runInNewContext(t.outputText,{exports:m.exports,module:m});return m.exports}
const {payment}=load('src/projectWorkflow.ts'),{jobAmounts,workerAmounts}=load('src/payrollMath.ts')
const base=104982,p={status:'Новий',created:'2026-12-10',deposit:'27000'}
a.equal(payment(base,p).total,104982)
a.equal(payment(base,{...p,discountMode:'amount',discountAmount:'2018'}).total,102964)
const mark={...p,adjustmentDirection:'markup',discountMode:'amount',discountAmount:'2018',adjustmentReason:'Складність'}
const m=payment(base,mark);a.equal(m.total,107000);a.equal(m.markup,2018);a.equal(m.discount,0);a.equal(m.balance,80000)
a.equal(payment(base,{...p,adjustmentDirection:'markup',discountPercent:'10'}).total,115480)
a.equal(payment(base,{...mark,discountAmount:'2100',roundedEstimate:true}).total,107000)
const lines=[{label:'Виключено',amount:5000,quantity:1,unit:'шт.',payrollKey:'catalog:x'}]
const r=jobAmounts({total:m.total,lines},[{key:'catalog:x',prefix:'Виключено',mode:'exclude',rate:0}]);a.equal(r.base_cents,10200000)
a.equal(workerAmounts(r.base_cents,0,['a'],'a',10,2,3).percent_cents,680000)
console.log('Estimate adjustments: discounts, markups, rounding, balance and payroll passed')
