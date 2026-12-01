const assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm')
function load(path){const mod={exports:{}};const c=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});assert.equal(c.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);vm.runInNewContext(c.outputText,{exports:mod.exports,module:mod});return mod.exports}
const m=load('src/payrollMath.ts'),p=load('src/pricing.ts')
const catalog=p.effectiveCatalog([{id:'new-profile',category:'Профілі',name:'Новий профіль',price:'600',unit:'м',stockLength:'',cornerPrice:'0',freeCorners:'0',description:''},{id:'lamp',category:'Інше',name:'Монтаж люстри',price:'500',unit:'шт.',stockLength:'',cornerPrice:'0',freeCorners:'0',description:'',powerPrice:'100'}])
assert.ok(m.catalogPayrollOptions(catalog).some(o=>o.key==='catalog:new-profile'))
let pricing=p.newPricing(catalog);pricing.items=[{...p.newSelection(catalog[0],'s1'),quantity:'2'},{...p.newSelection(catalog[1],'s2'),quantity:'1',power:'1'}]
const rows=p.calculate(pricing,10,12).detailedRows
assert.ok(rows.some(r=>r.payrollKey==='catalog:new-profile'));assert.ok(rows.some(r=>r.payrollKey==='extra:power'))
const lamp={label:'Монтаж люстри',quantity:1,unit:'шт.',amount:500,payrollKey:'catalog:lamp'},power={label:'Блоки живлення — Монтаж люстри',quantity:1,unit:'шт.',amount:100,payrollKey:'extra:power'},profile={label:'Новий профіль',quantity:2,unit:'м',amount:1200,payrollKey:'catalog:new-profile'}
const e={total:1800,lines:[lamp,power,profile]},legacy=m.defaultRules
assert.equal(m.jobAmounts(e,legacy).base_cents,120000);assert.equal(m.jobAmounts(e,legacy).fixed_cents,30000)
assert.equal(m.legacyRuleGroups(legacy).length,4);assert.equal(m.legacyRuleGroups(legacy).reduce((n,g)=>n+g.indices.length,0),legacy.length)
const rule={key:'catalog:lamp',prefix:'Монтаж люстри',mode:'fixed',rate:250}
assert.equal(m.jobAmounts(e,[...legacy,rule]).fixed_cents,25000)
assert.equal(m.jobAmounts({...e,lines:[{...lamp,label:'Перейменовано'},power,profile]},[...legacy,rule]).fixed_cents,25000)
assert.equal(m.jobAmounts(e,[...legacy,rule,{key:'catalog:new-profile',prefix:'Новий профіль',mode:'exclude',rate:0}]).base_cents,0)
assert.ok(m.validRules([...legacy,rule]));assert.ok(!m.validRules([rule,rule]))
assert.equal(m.jobAmounts({total:500,lines:[{...lamp,payrollKey:undefined}]},[...legacy,rule]).fixed_cents,30000)
console.log('Payroll catalog IDs, new items, legacy equivalence, rename and duplicate rules passed')

const actual=[{id:'a',name:'Кріплення під люстру',unit:'шт.',category:'Інше'},{id:'b',name:'Кріплення під точкові світильники',unit:'шт.',category:'Інше'},{id:'c',name:'Встановлення світильників',unit:'шт.',category:'Інше'}]
const options=m.catalogPayrollOptions(actual)
assert.equal(options.filter(o=>o.key.startsWith('catalog:')).length,3)
for(const o of options.filter(o=>o.key.startsWith('catalog:')))assert.equal(m.effectiveOptionRule(o,legacy).rate,300)
assert.equal(m.effectiveOptionRule(options.find(o=>o.key==='extra:power'),legacy).mode,'exclude')
assert.equal(m.effectiveOptionRule(options[0],[...legacy,{key:options[0].key,prefix:options[0].label,mode:'fixed',rate:200}]).rate,200)
assert.equal(m.legacyRuleFamily('Кріплення під точкові світильники'),'Кріплення точкових світильників')
assert.equal(m.legacyRuleFamily('Встановлення світильників'),'Встановлення світильників')
console.log('Three independent catalog work positions; historical rules retained')
