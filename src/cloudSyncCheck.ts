// Only a clean, previously confirmed workspace can use a silent revision probe.
export function canProbeQuietly(status:string,uid:string,baseline:{uid:string;revision:number;fingerprint:string}|null,hash:string){
 return status==='Синхронізовано'&&!!baseline&&baseline.uid===uid&&baseline.fingerprint===hash
}
export function unchangedRevision(revision:number|null|undefined,baselineRevision:number){
 return Number.isSafeInteger(revision)&&revision===baselineRevision
}
