import {supabase} from './cloud'
import {jobAmounts,workerAmounts,type PayrollEstimate,type PayrollRule} from './payrollMath'
import {kyivDay,wagesForPeriod,type WageData,type WageAllocation,type WagePending,type Payroll,type Completion} from './financeMath'
type Person={worker_id:string;name:string}
type Target={id:string;client:string;completedAt?:string}
type Visit={project_id:string;worker_id:string;work_day:string}
type Candidate={project_id:string;completion_day:string;team:string[];worker_days:number;total_days:number;project:unknown;client:string;base_cents:number|null;fixed_cents:number|null}
type Config={rates:Record<string,number>;rules:PayrollRule[]}
export async function readFinanceRows<T>(table:string,columns:string,owner:string,key:string,projectId?:string){
 const rows:T[]=[];for(let i=0;;i+=500){let q=supabase.from(table).select(columns).eq('owner_id',owner);if(projectId)q=q.eq('project_id',projectId);q=q.order(key);if(table==='ceiling_participation')q=q.order('worker_id').order('work_day');const r=await q.range(i,i+499);if(r.error)throw r.error;rows.push(...((r.data||[]) as unknown as T[]));if((r.data||[]).length<500)return rows}
}
// Already registered allocations are authoritative. Only preview outstanding workers;
// no payments, claims or payroll settings are created by financial reports.
export async function loadAccruals(owner:string,targets:Target[],jobs:Completion[],payroll:Payroll[],data:WageData,staff:Person[],estimate:(p:unknown)=>PayrollEstimate):Promise<WageData>{
 const today=kyivDay(new Date().toISOString())!,byJob=new Map(jobs.map(j=>[j.project_id,j])),done=targets.flatMap(p=>{const day=kyivDay(byJob.get(p.id)?.completed_at||p.completedAt);return day?[{...p,day}]:[]})
 if(!done.length)return {...data,accrued:[],accrualMissing:[]}
 const from=done.reduce((n,r)=>r.day<n?r.day:n,today),to=done.reduce((n,r)=>r.day>n?r.day:n,from)
 const [config,visits]=await Promise.all([supabase.from('ceiling_payroll_settings').select('config').eq('owner_id',owner).maybeSingle(),readFinanceRows<Visit>('ceiling_participation','project_id,worker_id,work_day',owner,'project_id',targets.length===1?targets[0].id:undefined)])
 if(config.error)throw config.error
 const cfg=config.data?.config as Config|undefined
 const paid=wagesForPeriod(payroll,data,from,to).rows,byPayment=new Map(payroll.map(p=>[p.id,p.worker_id])),paidKeys=new Set(paid.map(r=>r.project_id+'|'+byPayment.get(r.payment_id)))
 const required=new Map<string,Set<string>>();for(const v of visits){const s=required.get(v.project_id)||new Set<string>();s.add(v.worker_id);required.set(v.project_id,s)}
 const targetIds=new Set(done.map(p=>p.id)),accrued:WageAllocation[]=[],known=new Set(paidKeys),invalid=new Set<string>()
 const people=staff.filter(s=>done.some(p=>required.get(p.id)?.has(s.worker_id)&&!paidKeys.has(p.id+'|'+s.worker_id)))
 await Promise.all(people.map(async s=>{
  try{
   const r=await supabase.rpc('ceiling_payroll_preview_0759',{p_worker:s.worker_id,p_from:from,p_to:to});if(r.error)throw r.error
   const rows=r.data?.rows as Candidate[];if(!Array.isArray(rows))throw Error('Некоректний розрахунок ЗП')
   for(const c of rows){if(!targetIds.has(c.project_id))continue;const key=c.project_id+'|'+s.worker_id;if(known.has(key))continue
    try{if(!cfg||cfg.rates[s.worker_id]===undefined)throw Error('Не задано тариф');const a=c.base_cents!==null&&c.fixed_cents!==null?{base_cents:Number(c.base_cents),fixed_cents:Number(c.fixed_cents)}:jobAmounts(estimate(c.project),cfg.rules);const v=workerAmounts(a.base_cents,a.fixed_cents,c.team,s.worker_id,cfg.rates[s.worker_id],Number(c.worker_days),Number(c.total_days));accrued.push({payment_id:'accrued:'+s.worker_id,project_id:c.project_id,day:c.completion_day,client:c.client,worker_name:s.name,cents:v.percent_cents+v.share_cents});known.add(key)}catch{invalid.add(c.project_id)}
   }
  }catch{for(const p of done)if(required.get(p.id)?.has(s.worker_id)&&!paidKeys.has(p.id+'|'+s.worker_id))invalid.add(p.id)}
 }))
 const accrualMissing:WagePending[]=done.filter(p=>{const team=required.get(p.id);return invalid.has(p.id)||!team?.size||[...team].some(uid=>!known.has(p.id+'|'+uid))}).map(p=>({project_id:p.id,day:p.day,client:p.client}))
 return {...data,accrued,accrualMissing}
}
export async function loadSingleObjectWages(owner:string,target:Target,estimate:(p:unknown)=>PayrollEstimate){
 const [jobs,payroll,staff,r]=await Promise.all([readFinanceRows<Completion>('ceiling_jobs','project_id,completed_at',owner,'project_id',target.id),readFinanceRows<Payroll>('ceiling_payroll_payments','id,worker_id,worker_name,amount,paid_on,period_start,period_end',owner,'id'),readFinanceRows<Person>('ceiling_staff','worker_id,name',owner,'worker_id'),supabase.rpc('ceiling_payroll_finance_07644')])
 if(r.error)throw r.error
 const data=r.data as WageData;if(!data||!Array.isArray(data.allocations)||!Array.isArray(data.pending))throw Error('Не вдалося отримати розподіл зарплат')
 const day=kyivDay(jobs[0]?.completed_at||target.completedAt);if(!day)return null
 const result=await loadAccruals(owner,[target],jobs,payroll,data,staff,estimate),report=wagesForPeriod(payroll,result,day,day)
 const rows=report.costRows.filter(w=>w.project_id===target.id),paid=report.rows.filter(w=>w.project_id===target.id).reduce((n,w)=>n+(w.cents??0),0)
 return {rows,paid,total:rows.reduce((n,w)=>n+(w.cents??0),0),complete:!report.pending.some(w=>w.project_id===target.id)&&!report.unallocated.some(p=>result.allocations.some(a=>a.payment_id===p.id&&a.project_id===target.id)||!result.allocations.some(a=>a.payment_id===p.id))}
}
