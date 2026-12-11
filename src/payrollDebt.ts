import type {WageData,WageAllocation} from './financeMath'
// The accrual list contains outstanding worker/project pairs only. Cash paid
// this month is deliberately not subtracted from earnings this month.
export function payrollDebt(data:WageData){
 const rows=(data.accrued||[]).filter(r=>Number.isSafeInteger(r.cents)&&r.cents!>=0).sort((a,b)=>a.day.localeCompare(b.day)||a.client.localeCompare(b.client,'uk')||a.worker_name.localeCompare(b.worker_name,'uk'))
 const groups=new Map<string,{id:string;name:string;total:number;rows:WageAllocation[]}>()
 for(const row of rows){const id=row.payment_id.replace(/^accrued:/,'');const group=groups.get(id)||{id,name:row.worker_name,total:0,rows:[]};group.total+=row.cents!;group.rows.push(row);groups.set(id,group)}
 const people=[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'uk'))
 const missing=data.accrualMissing??data.pending
 return {rows,people,total:rows.reduce((n,r)=>n+r.cents!,0),objects:new Set(rows.map(r=>r.project_id)).size,missing,complete:Array.isArray(data.accrued)&&Array.isArray(data.accrualMissing)&&!missing.length}
}
