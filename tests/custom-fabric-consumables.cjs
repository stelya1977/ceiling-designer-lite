const assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const cache={}
function load(file){if(cache[file])return cache[file].exports;const mod=cache[file]={exports:{}};const c=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});assert.equal(c.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);vm.runInNewContext(c.outputText,{exports:mod.exports,module:mod,require:s=>load(path.join(path.dirname(file),s+'.ts'))});return mod.exports}
const p=load('src/pricing.ts'),c=load('src/consumables.ts'),o=load('src/objectCost.ts'),w=load('src/warehouse.ts')
const cat=p.effectiveCatalog([{id:'fabric-msd',category:'Полотна',name:'MSD Premium',price:'725',unit:'м²',stockLength:'',cornerPrice:'0',freeCorners:'0',description:''}])
const room=p.newPricing(cat)
assert.equal(room.fabric.id,'fabric-msd');assert.equal(room.fabric.price,'725')
const custom={...p.newCustomFabric('920'),name:'Pongs мат'}
const result=p.calculate({...room,fabric:custom},4.73,0,true)
assert.equal(result.detailedRows[0].label,'Pongs мат');assert.ok(Math.abs(result.total-4351.6)<1e-8)
assert.equal(p.calculate({...room,fabric:null},4.73,0).total,0)
assert.equal(room.fabric.id,'fabric-msd')
const needs=o.roomNeeds('r','Ванна',{...room,fabric:custom},4.73,0).needs
assert.equal(o.projectMaterialLines(needs,cat,[],{fabricCost:'1500'}).lines[0].amount,1500)
assert.ok(w.nonStockKey(w.stockKey(needs[0]),cat))
const fn={...room.standard,id:'fn27',category:'Освітлення основне',name:'FN-27',stockLength:'2',unit:'м'}
const light={...fn,id:'light',unit:'шт.',stockLength:''}
const s={...p.newSelection(fn,'s'),quantity:'3.2'},l={...p.newSelection(light,'l'),quantity:'3'}
const rule=(method,rate,targets)=>({id:'r',name:'Кріплення',price:'1',unit:'шт.',method,rate,targets,active:true})
const get=(r)=>c.automaticNeeds({...room,items:[s,l]},0,[r],'r')[0].quantity
assert.equal(get(rule('point','4',['fn27','lights'])),20)
assert.equal(get(rule('step','40',['fn27'])),8)
assert.equal(get(rule('metre','2',['fn27'])),6.4)
assert.equal(get({...rule('point','4',['fn27','item:fn27']),applications:[{target:'fn27',method:'point',rate:'4'},{target:'item:fn27',method:'point',rate:'3'}]}),6)
assert.equal(c.applicationPieces({...fn,stockLength:''},3.2),1)
console.log('Custom fabric and per-piece consumables passed')

const historicalNeeds=[{roomId:'r',room:'Ванна',itemId:'screw',label:'Шуруп',quantity:100,unit:'шт.',priceUnit:'шт.',field:'purchasePrice',consumable:true},{roomId:'r',room:'Ванна',itemId:'bracket',label:'Кутник',quantity:5,unit:'шт.',priceUnit:'шт.',field:'purchasePrice',consumable:true}]
const historicalRules=[{...rule('point','1',[]),id:'screw',price:'1.50'},{...rule('point','1',[]),id:'bracket',price:''}]
const snap=o.captureCompletedCosts(historicalNeeds,cat,historicalRules,{},'2026-12-11T00:00:00Z','completion')
assert.equal(snap.lines[0].amount,150);assert.equal(snap.lines[1].amount,null)
const raisedRules=historicalRules.map(r=>({...r,price:r.id==='screw'?'2':'10'}))
const after=o.projectMaterialLines(historicalNeeds,cat,raisedRules,{snapshot:snap})
assert.equal(after.lines[0].amount,150);assert.equal(after.lines[1].amount,null);assert.equal(after.current[0].amount,200)
const filled=o.updateCapturedCosts(snap,after.current,o.costSignature(historicalNeeds),'2026-12-12T00:00:00Z')
assert.equal(filled.lines[0].amount,150);assert.equal(filled.lines[1].amount,50);assert.equal(filled.at,snap.at)
assert.equal(o.captureCompletedCosts(historicalNeeds,cat,raisedRules,{snapshot:snap},'2026-12-12T00:00:00Z','backfill'),null)
console.log('Historical purchase cost capture and missing price correction passed')
