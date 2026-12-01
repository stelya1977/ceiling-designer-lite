const assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm')
function load(path){const mod={exports:{}};const c=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});assert.equal(c.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);vm.runInNewContext(c.outputText,{exports:mod.exports,module:mod});return mod.exports}
const m=load('src/payrollMath.ts'),p=load('src/pricing.ts')
const make=(id,name,unit='шт.',category='Інше')=>({id,name,unit,category,price:'500',stockLength:'',cornerPrice:'0',freeCorners:'0',description:''})
const actual=[make('a','Кріплення люстр'),make('b','Кріплення точкових світильників'),make('c','Встановлення світильників'),make('new-profile','Новий профіль','м','Профілі')]
const options=m.catalogPayrollOptions(actual),defaults=m.defaultCatalogRules(options)
assert.equal(defaults.filter(r=>r.key.startsWith('catalog:')).length,3)
assert.equal(defaults.length,4)
assert.ok(m.validRules(defaults))
for(const o of options.slice(0,3))assert.equal(m.effectiveOptionRule(o,defaults).rate,300)
assert.equal(m.effectiveOptionRule(options.find(o=>o.key==='extra:power'),defaults).mode,'exclude')
const old=[{prefix:'Монтаж люстри',mode:'fixed',rate:300},{prefix:'Встановлення люстри',mode:'fixed',rate:300},{prefix:'Кріплення під точкові світильники',mode:'fixed',rate:250},{prefix:'Встановлення світильників',mode:'fixed',rate:150},{prefix:'Блоки живлення',mode:'exclude',rate:0},{prefix:'Блок живлення',mode:'exclude',rate:0}]
const transfer=m.migrateCatalogRules(old,options)
assert.equal(transfer.rules.length,4)
assert.equal(m.effectiveOptionRule(options[0],transfer.rules).rate,300)
assert.equal(m.effectiveOptionRule(options[1],transfer.rules).rate,250)
assert.equal(m.effectiveOptionRule(options[2],transfer.rules).rate,150)
assert.equal(transfer.conflicts.length,0)
assert.ok(m.validRules(transfer.rules))
assert.ok(!m.validRules(old))
const conflict=m.migrateCatalogRules([...old,{prefix:'Монтаж люстр',mode:'fixed',rate:999}],options)
assert.ok(conflict.conflicts.includes('Кріплення люстр'))
assert.ok(!conflict.rules.some(r=>r.key==='catalog:a'))
assert.ok(m.migrateCatalogRules([...old,{prefix:'Невідома власна позиція',mode:'fixed',rate:42}],options).unmatched.includes('Невідома власна позиція'))
const direct=m.migrateCatalogRules([...old,{prefix:'Кріплення люстр',mode:'fixed',rate:222}],options)
assert.equal(m.effectiveOptionRule(options[0],direct.rules).rate,222)
const lamp={label:'Перейменовано',quantity:1,unit:'шт.',amount:500,payrollKey:'catalog:a'},power={label:'Блоки живлення',quantity:1,unit:'шт.',amount:100,payrollKey:'extra:power'},profile={label:'Новий профіль',quantity:2,unit:'м',amount:1200,payrollKey:'catalog:new-profile'}
const e={total:1800,lines:[lamp,power,profile]}
assert.equal(m.jobAmounts(e,transfer.rules).base_cents,120000)
assert.equal(m.jobAmounts(e,transfer.rules).fixed_cents,30000)
assert.equal(m.jobAmounts({total:500,lines:[{...lamp,payrollKey:undefined,label:'Монтаж люстри'}]},transfer.rules).fixed_cents,0)
assert.throws(()=>m.jobAmounts(e,old))
const catalog=p.effectiveCatalog(actual)
let pricing=p.newPricing(catalog);pricing.items=[{...p.newSelection(catalog[0],'s1'),quantity:'1'},{...p.newSelection(catalog[3],'s2'),quantity:'2'}]
const rows=p.calculate(pricing,10,12).detailedRows
assert.ok(rows.some(r=>r.payrollKey==='catalog:new-profile'))
assert.ok(rows.some(r=>r.payrollKey==='catalog:a'))
console.log('Payroll: only actual catalog IDs, distinct light work rates, safe one-time transfer and rename')
