const assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const cache={}
function load(file){if(cache[file])return cache[file].exports;const mod=cache[file]={exports:{}};const c=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});assert.equal(c.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);vm.runInNewContext(c.outputText,{exports:mod.exports,module:mod,require:s=>load(path.join(path.dirname(file),s+'.ts'))});return mod.exports}
const w=load('src/warehouse.ts'),m=load('src/stockMovement.ts'),inc=load('src/incoming.ts')
const key=(id,field,unit='шт.',variant='')=>JSON.stringify(['catalog',id,field,unit,variant])
const a=key('alutat-fly','powerPurchasePrice'),b=key('alutat-sk30','powerPurchasePrice','шт.','white'),c=key('fn27','grillePurchasePrice'),d=key('alutat-sk30','grillePurchasePrice','шт.','black')
const service=key('4c25bf71-4142-4103-8063-557749caee8d','purchasePrice'),lath='48663def-3616-4ebf-8c62-2acc70833831'
const row=(key,label,quantity,unit='шт.')=>({key,label,quantity,unit})
const data={entries:[row(a,'FLY','3'),row(b,'SK','7'),row(c,'FN-27','4'),row(d,'SK','2'),row(service,'Встановлення світильників','7'),row(key(lath,'purchasePrice','м','white'),'Лата біла','2','м'),row(key(lath,'purchasePrice','м','black'),'Лата чорна','3','м')],reservations:[{key:a,projectId:'p',projectLabel:'p',quantity:1},{key:b,projectId:'p',projectLabel:'p',quantity:2}],movements:[{id:'i',key:a,kind:'issue',quantity:1,price:200,projectId:'p',label:'FLY',unit:'шт.'}],orders:[{id:'o',key:b,quantity:2,label:'SK',unit:'шт.'}],minimums:{[a]:'2',[b]:'3'},offers:[{id:'a',key:a,preferred:true},{id:'b',key:b,preferred:true}]}
const n=w.normalizeWarehouse(data)
assert.equal(n.entries.find(r=>r.key==='shared:power').quantity,'10');assert.equal(n.entries.find(r=>r.key==='shared:grille').quantity,'6')
assert.equal(n.entries.find(r=>r.key===service).excluded,true);assert.equal(n.entries.find(r=>r.key===service).quantity,'7')
assert.equal(n.entries.find(r=>r.key===key(lath,'purchasePrice','м')).quantity,'5')
assert.equal(m.reserved(n,'shared:power','p'),3);assert.equal(m.netIssued(n,'shared:power','p'),1);assert.equal(inc.incomingQuantity(n,'shared:power'),2)
assert.equal(n.minimums['shared:power'],'5');assert.ok(n.offers.every(o=>!o.preferred));assert.equal(n.movements[0].label,'FLY');assert.equal(n.movements[0].id,'i')
assert.equal(JSON.stringify(w.normalizeWarehouse(n)),JSON.stringify(n))
const need=(itemId,field,quantity,label,unit='шт.')=>({roomId:'r',room:'r',itemId,field,quantity,label,unit,priceUnit:'м'})
const projects=[{id:'p',label:'p',status:'В роботі',needs:[need('alutat-fly','powerPurchasePrice',2,'Блоки живлення — FLY'),need('alutat-sk30','powerPurchasePrice',4,'Блоки живлення — SK (білий)'),need('fn27','grillePurchasePrice',3,'Магнітні решітки — FN-27'),need('alutat-sk30','grillePurchasePrice',2,'Магнітні решітки — SK (чорний)'),need('4c25bf71-4142-4103-8063-557749caee8d','purchasePrice',3,'Встановлення світильників')],warnings:[]}]
const rows=w.stockRows([],[],n,projects,'all')
assert.equal(rows.filter(r=>r.key==='shared:power').length,1);assert.equal(rows.find(r=>r.key==='shared:power').needed,5);assert.equal(rows.find(r=>r.key==='shared:power').shortage,0);assert.equal(rows.find(r=>r.key==='shared:grille').needed,5)
assert.equal(rows.find(r=>r.key===service).excluded,true)
console.log('Warehouse: shared power/grille/lath quantities, reservations, movement history, orders and non-stock services passed')
