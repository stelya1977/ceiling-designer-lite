const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
const vm=require('node:vm')
const mod={exports:{}}
const compiled=ts.transpileModule(fs.readFileSync('src/huepar.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true})
assert.equal(compiled.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0)
vm.runInNewContext(compiled.outputText,{exports:mod.exports,module:mod})
const {decodeHuepar,laserTargets,nextLaserTarget,laserPatch}=mod.exports
const packet=s=>Uint8Array.from(s.split('-').map(x=>parseInt(x,16)))
for(const [s,n] of [
 ['F1-04-01-00-07-01-01-31-50-02-F9-54-01-DE',194.9],
 ['F1-04-01-00-07-01-01-31-50-06-A8-B0-01-ED',436.4],
 ['F1-04-01-00-07-01-01-31-50-06-71-38-01-3E',422.2],
 ['F1-04-01-00-07-01-01-31-50-0E-4A-98-01-7F',936.6],
 ['F1-04-01-00-07-01-01-31-50-02-BF-E8-02-38',180.2]
]){
 const b=packet(s);assert.equal(decodeHuepar(b),n)
 const bad=b.slice();bad[13]^=1;assert.equal(decodeHuepar(bad),null)
 const wrong=b.slice();wrong[5]=2;wrong[13]=(wrong[13]+1)&255;assert.equal(decodeHuepar(wrong),null)
}
const r={shape:'rectangle',sides:[],length:undefined,width:undefined}
assert.equal(laserTargets(r)[0].id,'width')
assert.equal(nextLaserTarget(laserTargets(r),'side'),'width')
let p={...r,...laserPatch(r,'width',194.9)}
assert.equal(p.width,1.949);assert.equal(p.length,undefined)
assert.equal(nextLaserTarget(laserTargets(p),'side','width'),'length')
p={...p,...laserPatch(p,'length',436.4)}
assert.equal(p.length,4.364);assert.equal(nextLaserTarget(laserTargets(p),'side','length'),'')
assert.equal(laserPatch(p,'diag:A-C',477.8).diagonals['A-C'],'4.778')
assert.equal(laserPatch(p,'diag:A-B',10),null)
const poly={shape:'polygon',sides:['a','b','c','d','e'].map(id=>({id,label:id,length:''})),diagonals:{'B-D':'2'},reference0:{},geometryConfirmed:'old'}
let q={...poly,...laserPatch(poly,'side:c',422.2)}
assert.equal(q.sides[2].length,'4.222');assert.equal(q.sides[0].length,'');assert.equal(q.geometryConfirmed,undefined)
q={...q,...laserPatch(q,'side:a',100.1)}
assert.equal(q.sides[0].length,'1.001');assert.equal(q.sides[2].length,'4.222')
assert.equal(nextLaserTarget(laserTargets(q),'side'),'side:b')
assert.equal(nextLaserTarget(laserTargets(q),'side','side:b'),'side:d')
assert.equal(laserPatch(q,'diag:A-E',5),null)
assert.equal(laserPatch(q,'side:other',5),null)
assert.equal(laserPatch(q,'side:a',12001),null)
assert.equal(laserPatch(q,'side:a',NaN),null)
assert.equal(laserPatch(q,'diag:B-E',234.5).diagonals['B-D'],'2')
assert.equal(laserPatch(q,'diag:B-E',234.5).diagonals['B-E'],'2.345')
assert.equal(laserPatch(q,'ref:A',100.4).reference0.A,'1.004')
assert.equal(laserPatch({...q,reference0:undefined},'ref:A',100),null)
console.log('Huepar: decoder, target validation, metric conversion, sequence and patch preservation passed')

require('./geometry16.cjs')

require('./printVertexLabels.cjs')

require('./workflowStock.cjs')

require('./payrollCatalog.cjs')

require('./warehouseShared.cjs')

require('./fabricCost.cjs')
