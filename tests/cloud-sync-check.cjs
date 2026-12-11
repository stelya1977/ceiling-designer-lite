const assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),vm=require('node:vm')
const mod={exports:{}}
const t=ts.transpileModule(fs.readFileSync('src/cloudSyncCheck.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},reportDiagnostics:true})
assert.equal(t.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0)
vm.runInNewContext(t.outputText,{exports:mod.exports,module:mod})
const {canProbeQuietly,unchangedRevision}=mod.exports
const b={uid:'owner',revision:5,fingerprint:'unchanged'}
assert.equal(canProbeQuietly('Синхронізовано','owner',b,'unchanged'),true)
assert.equal(canProbeQuietly('Синхронізовано','owner',b,'changed'),false)
assert.equal(canProbeQuietly('Синхронізовано','other',b,'unchanged'),false)
assert.equal(canProbeQuietly('Синхронізовано','owner',null,'unchanged'),false)
assert.equal(canProbeQuietly('Офлайн','owner',b,'unchanged'),false)
assert.equal(canProbeQuietly('Не синхронізовано','owner',b,'unchanged'),false)
assert.equal(unchangedRevision(5,5),true)
for(const revision of [6,4,null,undefined,NaN,5.1,'5'])assert.equal(unchangedRevision(revision,5),false)
console.log('Cloud synchronization: quiet checks only for clean, matching revisions passed')
