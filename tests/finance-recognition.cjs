const a=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm')
const mod={exports:{}}
const t=ts.transpileModule(fs.readFileSync('src/financeMath.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true})
a.equal(t.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0)
vm.runInNewContext(t.outputText,{exports:mod.exports,module:mod})
const {financeSummary}=mod.exports
const project=(id,deposit,day,done,final,total)=>({id,client:id,created:'2026-11-01',status:done?'Виконано':'В роботі',completedAt:done,deposit,depositParts:day?[{day,cents:deposit*100}]:undefined,final,finalParts:final?[{day:'2026-12-03',cents:final*100}]:undefined,total})
const ps=[project('a',9300,'2026-12-01','2026-12-03',53000,62300),project('b',14200,'2026-11-29','2026-12-01',10000,24200),project('c',7000,null,'2026-12-02',12800,19800),project('d',5000,'2026-11-29','2026-12-01',18500,23500),project('future',25000,'2026-11-29',undefined,0,50000)]
const rec=[{project_id:'a',amount:53000,final_total:53000,collected_at:'2026-12-03T19:54:43Z',handed_at:'2026-12-03T21:01:12Z',client_name:'a'}]
const dec=financeSummary(ps,rec,[],[],'2026-12');a.equal(dec.deposit,3550000);a.equal(dec.final,9430000);a.equal(dec.received,12980000);a.equal(dec.turnover,12980000);a.equal(dec.pendingDepositTotal,2500000);a.equal(dec.unknownTotal,700000);a.equal(dec.completedDebt,0)
const nov=financeSummary(ps,rec,[],[],'2026-11');a.equal(nov.deposit,0);a.equal(nov.received,0)
a.equal(dec.cash.filter(r=>r.kind==='deposit'&&r.day==='2026-11-29').reduce((n,r)=>n+r.cents,0),4420000)
const reopened=financeSummary([{...ps[0],completedAt:undefined,status:'В роботі'}],[],[],[],'2026-12');a.equal(reopened.deposit,0);a.equal(reopened.pendingDepositTotal,930000)
const done=financeSummary([ps[4]],[],[{project_id:'future',completed_at:'2026-12-04T00:00:00Z'}],[],'2026-12-04','2026-12-04');a.equal(done.deposit,2500000);a.equal(done.pendingDepositTotal,0);a.equal(done.completedDebt,2500000)
console.log('Finance deposit recognition assertions passed')
