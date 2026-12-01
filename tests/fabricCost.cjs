const assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const cache={}
function load(file){if(cache[file])return cache[file].exports;const mod=cache[file]={exports:{}};const c=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});assert.equal(c.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);vm.runInNewContext(c.outputText,{exports:mod.exports,module:mod,require:s=>load(path.join(path.dirname(file),s+'.ts'))});return mod.exports}
const o=load('src/objectCost.ts'),w=load('src/warehouse.ts'),p=load('src/pricing.ts'),b=load('src/businessMath.ts')
const catalog=p.effectiveCatalog([{id:'fabric-msd',name:'Полотно MSD Premium',category:'Полотна',unit:'м²',purchasePrice:'200',price:'700'},{id:'custom-fabric',name:'Інше полотно',category:'Полотна',unit:'м²',purchasePrice:'300',price:'800'},{id:'profile',name:'Профіль',category:'Профілі',unit:'м',purchasePrice:'100',price:'500'}].map(v=>({stockLength:'',cornerPrice:'0',freeCorners:'0',description:'',...v})))
const need=(itemId,label,quantity,unit,fabric=false)=>({roomId:'r',room:'r',itemId,label,quantity,unit,priceUnit:unit,field:'purchasePrice',...(fabric?{fabric:true}:{})})
const needs=[need('fabric-msd','MSD',10,'м²',true),need('custom-fabric','Інше полотно',5,'м²',true),need('profile','Профіль',10,'м')]
const old=o.costLines(needs,catalog),snapshot={at:'2026-12-01',signature:o.costSignature(needs),lines:old},original=JSON.stringify(snapshot)
const v={fabricCost:'6200',wages:'5000',extra:'0'}
let s=o.projectMaterialLines(needs,catalog,[],{})
assert.equal(s.awaitingFabric,true);assert.equal(s.lines.length,2);assert.equal(o.summarizeCosts(s.lines,28000,'5000','0',true).profit,null)
s=o.projectMaterialLines(needs,catalog,[],v)
assert.equal(s.awaitingFabric,false);assert.equal(s.lines.length,2)
assert.equal(o.summarizeCosts(s.lines,28000,'5000','0',true).known,7200)
assert.equal(o.summarizeCosts(s.lines,28000,'5000','0',true).profit,15800)
const withSnapshot=o.projectMaterialLines(needs,catalog,[],{...v,snapshot})
assert.equal(o.summarizeCosts(withSnapshot.lines,28000,'5000','0',true).known,7200)
assert.equal(JSON.stringify(snapshot),original)
const newSnap={...snapshot,lines:withSnapshot.current}
assert.equal(o.projectMaterialLines(needs,catalog,[],{...v,fabricCost:'7000',snapshot:newSnap}).lines.reduce((n,l)=>n+(l.amount||0),0),8000)
assert.equal(o.projectMaterialLines(needs,catalog,[],{fabricCost:'0'}).awaitingFabric,false)
assert.equal(o.projectMaterialLines([needs[2]],catalog,[],{}).hasFabric,false)
const data={entries:[]},projects=[{id:'p',label:'p',status:'В роботі',needs,warnings:[]}]
const rows=w.stockRows(catalog,[],data,projects,'all')
assert.ok(rows.find(r=>r.itemId==='fabric-msd').excluded)
assert.ok(rows.find(r=>r.itemId==='custom-fabric').excluded)
assert.ok(!rows.find(r=>r.itemId==='profile').excluded)
assert.equal(b.projectBusinessCost(needs,[],v,catalog,[],data,'p').material,720000)
assert.equal(b.projectBusinessCost(needs,[],{},catalog,[],data,'p').materialComplete,false)
assert.ok(b.projectBusinessCost(needs,[],{},catalog,[],data,'p').reason.includes('Очікує собівартості полотен'))
console.log('Fabric invoice: one amount per project, no double count, missing invoice blocks profit, stock excluded, frozen data preserved')
