const a=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm')
const modules={}
function load(name){if(modules[name])return modules[name].exports;const mod={exports:{}};modules[name]=mod;const t=ts.transpileModule(fs.readFileSync('src/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});a.equal(t.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);vm.runInNewContext(t.outputText,{exports:mod.exports,module:mod,require:n=>load(n.replace('./',''))});return mod.exports}
const {ownerCashEstimate}=load('ownerCashMath')
const project=(id,deposit,day,done,final,total)=>({id,client:id,created:'2026-11-01',status:done?'Виконано':'В роботі',completedAt:done,deposit,depositParts:day?[{day,cents:deposit*100}]:undefined,final,finalParts:final?[{day:'2026-12-03',cents:final*100}]:undefined,total})
const input={projects:[project('a',1000,'2026-12-01','2026-12-03',4000,5000),project('b',500,'2026-12-02',undefined,0,3000),project('old',900,'2026-11-29','2026-11-30',0,900)],receipts:[{project_id:'a',amount:4000,final_total:4000,collected_at:'2026-12-03T12:00:00Z',handed_at:null,client_name:'a'}],jobs:[],payroll:[{id:'1',worker_name:'A',amount:1000,paid_on:'2026-12-04'},{id:'old',worker_name:'A',amount:200,paid_on:'2026-11-30'}],costs:{a:{material:100000,materialComplete:true,fuel:20000,extra:10000,reason:[],wages:100000},b:{material:50000,materialComplete:true,fuel:0,extra:0,reason:[]}}}
const state={withdrawals:[{id:'advance',day:'2026-12-01',cents:5000,kind:'advance'},{id:'salary',day:'2026-12-04',cents:45000,kind:'settlement'},{id:'old',day:'2026-11-30',cents:10000}]}
const r=ownerCashEstimate(input,state,'2026-12-01','2026-12-05')
a.equal(r.customer,550000);a.equal(r.objectCosts,130000);a.equal(r.payroll,100000);a.equal(r.ownerPaid,50000);a.equal(r.balance,270000);a.equal(r.incomplete.length,0)
const missing=ownerCashEstimate({...input,costs:{}},state,'2026-12-01','2026-12-05');a.equal(missing.incomplete.length,1)
console.log('Owner remainder: client receipts, direct object costs, paid wages and owner withdrawals only — passed')
