const assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm')
const mod={exports:{}},c=ts.transpileModule(fs.readFileSync('src/printVertexLabels.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true})
assert.equal(c.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0)
vm.runInNewContext(c.outputText,{exports:mod.exports,module:mod})
const {printVertexLabels,printVertexSvg}=mod.exports
for(const p of [
 [[95,200],[95,197],[65,197],[65,35],[295,35],[295,65],[295.5,65],[295,200]],
 [[35,200],[35,55],[65,55],[65,40],[95,40],[95,65],[130,65],[130,40],[155,40],[155,60],[180,60],[180,50],[320,50],[320,200]],
 Array.from({length:16},(_,i)=>[180+100*Math.cos(i*Math.PI/8),115+70*Math.sin(i*Math.PI/8)]),
 Array.from({length:16},(_,i)=>[100+i*.2,100+i*.2])
]){
 const pts=p.map(([x,y])=>({x,y})),before=JSON.stringify(pts),labels=printVertexLabels(pts)
 assert.equal(labels.length,pts.length);assert.equal(JSON.stringify(pts),before)
 for(let i=0;i<labels.length;i++){const a=labels[i];assert.equal(a.letter,String.fromCharCode(65+i));assert.equal(a.point,pts[i]);assert.ok(a.x>=9&&a.x<=351&&a.y>=9&&a.y<=221);for(let j=0;j<i;j++)assert.ok(Math.hypot(a.x-labels[j].x,a.y-labels[j].y)>=18,'overlap')}
 const svg=printVertexSvg(pts);assert.equal((svg.match(/<text /g)||[]).length,pts.length);assert.equal((svg.match(/<line /g)||[]).length,pts.length)
}
console.log('Print vertex labels: close vertices, 14 and 16 corners, no overlap, contour preserved')
