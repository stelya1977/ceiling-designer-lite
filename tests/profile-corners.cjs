const a=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');const cache={};function load(file){if(cache[file])return cache[file].exports;const m=cache[file]={exports:{}};const c=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});a.equal(c.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);vm.runInNewContext(c.outputText,{exports:m.exports,module:m,require:s=>load(path.join(path.dirname(file),s+'.ts'))});return m.exports}
const p=load('src/pricing.ts'),o=load('src/objectCost.ts'),w=load('src/warehouse.ts'),i=load('src/installerMaterials.ts');
const base=p.newPricing(p.baseItems),profile={...base.standard,id:'ud',name:'UD',price:'500',cornerPrice:'400',freeCorners:'0',cornerPurchasePrice:'99'},s={...p.newSelection(profile,'s'),quantity:'20'};
a.equal(p.contourCornerCount('rectangle',4),4);a.equal(p.contourCornerCount('polygon',8,[{corner:1,radius:'0.2'},{corner:1,radius:'0.3'},{corner:2,radius:''}]),7);
const std=p.applyContourCorners(base,20,8);a.equal(std.standardCorners,'8');a.equal(p.calculate(std,20,20).detailedRows.find(x=>x.payrollKey==='extra:corner').amount,1600);
const full=p.applyContourCorners({...std,items:[s]},20,8);a.equal(full.standardCorners,'0');a.equal(full.items[0].corners,'8');a.equal(p.calculate(full,20,20).detailedRows.find(x=>x.payrollKey==='extra:corner').amount,3200);
const manual={...full,cornerMode:'manual',items:[{...s,corners:'2'}]};a.equal(p.applyContourCorners(manual,20,8).items[0].corners,'2');
const mixed={...full,standardCorners:'5',items:[{...s,quantity:'10',corners:'3'}]};a.equal(p.cornerAllocation(mixed,20,8).assigned,8);a.equal(p.applyContourCorners(mixed,20,8),mixed);
a.ok(p.calculate(full,20,20).materials.every(x=>!x.label.startsWith('Кути')));
const needs=o.roomNeeds('r','r',full,20,20).needs;a.ok(needs.every(n=>n.field!=='cornerPurchasePrice'));
const old={roomId:'r',room:'r',itemId:'ud',label:'Кути — UD',quantity:8,unit:'шт.',priceUnit:'м',field:'cornerPurchasePrice'},key=w.stockKey(old);
a.ok(w.nonStockKey(key));a.ok(w.stockRows([profile],[],{entries:[{key,label:old.label,quantity:'8',unit:'шт.'}]},[{id:'p',label:'p',status:'В роботі',needs:[old],warnings:[]}],'all').every(r=>r.key!==key));
a.equal(o.normalizeCostSignature(o.costSignature([...needs,old])),o.normalizeCostSignature(o.costSignature(needs)));
a.ok(o.projectMaterialLines(needs,[profile],[],{snapshot:{at:'',signature:'',lines:[{...old,unitPrice:99,amount:792}]}}).lines.every(n=>n.field!=='cornerPurchasePrice'));
const list=i.cleanPublishedMaterials(['Кути — UD — 8 шт.','Додаткові кути стандартного профілю — 4 шт.','Кут металічний — 5 шт.','Кутик для кріплення — 3 шт.']);a.equal(list.length,2);a.ok(list.some(x=>x.startsWith('Кут металічний')));console.log('Contour corner pricing and non-stock service tests passed');
