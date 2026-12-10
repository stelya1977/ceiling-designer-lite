const a=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm')
function load(path){const m={exports:{}};const t=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true});a.equal(t.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);vm.runInNewContext(t.outputText,{exports:m.exports,module:m});return m.exports}
const {projectedBounds,effectiveBounds,usesManualBounds}=load('src/roomBounds.ts'),g=load('src/measuredGeometry.ts'),f=load('src/contourFeatures.ts')
const p=[[0,3.61],[0,0],[5.125,0],[5.125,4.75],[3.52,4.75],[3.52,3.61]].map(([x,y])=>({x,y}))
const sides=p.map((v,i)=>Math.hypot(v.x-p[(i+1)%p.length].x,v.y-p[(i+1)%p.length].y))
const rotated=p.map(v=>({x:v.x*Math.cos(.23)-v.y*Math.sin(.23)+13,y:v.x*Math.sin(.23)+v.y*Math.cos(.23)-7}))
let r=g.solveOrthogonalPolygon(sides,{},rotated);a.equal(r.ok,true,r.reason)
let b=projectedBounds(r.points);a.equal(b.width,5.125);a.equal(b.height,4.75)
a.equal(g.solveOrthogonalPolygon(sides.map((v,i)=>i===1?v+.3:v),{},rotated).ok,false)
a.equal(effectiveBounds(undefined,'5.2','4.8',b).width,5.2);a.equal(effectiveBounds('auto','5.2','4.8',b).width,5.125);a.equal(effectiveBounds('manual','5.2','',b),null);a.equal(usesManualBounds(undefined,'5.2',''),true);a.equal(effectiveBounds(undefined,'','',null),null)
const rect=[{x:0,y:3},{x:0,y:0},{x:4,y:0},{x:4,y:3}]
for(const [direction,height] of [['out',3.5],['in',3]]){const c=f.buildContour(rect,{arcs:[{side:1,rise:'0.5',direction}]});a.equal(c.ok,true,c.reason);const v=projectedBounds(c.base,c.outline);a.equal(v.width,4);a.equal(v.height,height)}
const c=f.buildContour(rect,{rounds:[{corner:1,radius:'0.5'}]});a.equal(c.ok,true,c.reason);a.equal(projectedBounds(c.base,c.outline).width,4)
console.log('Automatic ceiling bounds assertions passed')
