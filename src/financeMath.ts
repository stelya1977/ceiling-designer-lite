// Amounts are normalized to cents before aggregation. Unknown dates stay unknown.
export type MoneyPart={day:string|null;cents:number}
export type FinanceProject={id:string;client:string;created:string;status:string;archivedAt?:string;completedAt?:string;depositParts?:MoneyPart[];finalParts?:MoneyPart[];deposit:number;final:number;total:number}
export type Receipt={project_id:string;amount:number;final_total:number;collected_at:string;handed_at:string|null;client_name:string}
export type Completion={project_id:string;completed_at:string|null}
export type Payroll={id:string;worker_id?:string;worker_name:string;amount:number;paid_on:string;period_start?:string;period_end?:string}
export type WageAllocation={payment_id:string;project_id:string;day:string;cents:number|null;client:string;worker_name:string}
export type WagePending={project_id:string;day:string;client:string}
export type WageData={allocations:WageAllocation[];pending:WagePending[];accrued?:WageAllocation[];accrualMissing?:WagePending[]}
export const cents=(x:unknown)=>{const n=Number(String(x??'').replace(',','.'));return Number.isFinite(n)&&n>0?Math.round(n*100):0}
export function dayValid(s:unknown):s is string {if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s}
export function kyivDay(s?:string):string|null {if(!s)return null;if(dayValid(s))return s;const d=new Date(s);if(!Number.isFinite(d.getTime()))return null;const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);const get=(k:string)=>parts.find(x=>x.type===k)?.value;return `${get('year')}-${get('month')}-${get('day')}`}
export function depositParts(value:unknown,raw?:MoneyPart[]):MoneyPart[]{const target=cents(value);let remaining=target;const out:MoneyPart[]=[];for(const p of Array.isArray(raw)?raw:[]){if(!p||!Number.isSafeInteger(p.cents)||p.cents<=0)continue;const n=Math.min(remaining,p.cents);if(n)out.push({day:dayValid(p.day)?p.day:null,cents:n});remaining-=n;if(!remaining)break}if(remaining)out.unshift({day:null,cents:remaining});return out}
export function reviseDeposit(old:unknown,raw:MoneyPart[]|undefined,next:unknown,day:string):MoneyPart[]{const out=depositParts(old,raw),delta=cents(next)-cents(old);if(delta>0){const last=out[out.length-1];if(last?.day===day)last.cents+=delta;else out.push({day,cents:delta})}else if(delta<0){let remove=-delta;for(let i=out.length-1;i>=0&&remove;i--){const n=Math.min(remove,out[i].cents);out[i].cents-=n;remove-=n}}return out.filter(p=>p.cents>0)}
export function assignDepositDate(value:unknown,raw:MoneyPart[]|undefined,day:string){return depositParts(value,raw).map(p=>p.day===null?{...p,day}:p)}
export type CashRow={id:string;client:string;kind:'deposit'|'final'|'worker';day:string|null;cents:number}
export function wagesForPeriod(payroll:Payroll[],data:WageData,from:string,to?:string){
 const matches=(day:string)=>dayValid(day)&&(to?day>=from&&day<=to:day.startsWith(from))
 const byPayment=new Map<string,WageAllocation[]>();for(const row of data.allocations){const a=byPayment.get(row.payment_id)||[];a.push(row);byPayment.set(row.payment_id,a)}
 const rows:WageAllocation[]=[],unallocated:Payroll[]=[]
 for(const p of payroll){const a=byPayment.get(p.id)||[];if(a.length&&a.every(r=>dayValid(r.day)&&r.cents!==null&&Number.isSafeInteger(r.cents)&&r.cents>=0)&&a.reduce((n,r)=>n+r.cents!,0)===cents(p.amount)){rows.push(...a.filter(r=>matches(r.day)));continue}
  const first=p.period_start||p.paid_on,last=p.period_end||p.paid_on;const periodEnd=to||(from.length===7?from+'-31':from.length===4?from+'-12-31':from),periodStart=from.length===7?from+'-01':from.length===4?from+'-01-01':from;
  if(a.some(r=>matches(r.day))||first<=periodEnd&&last>=periodStart)unallocated.push(p)
 }
 const pending=(data.accrualMissing??data.pending).filter(r=>matches(r.day))
 const accrued=(data.accrued||[]).filter(r=>matches(r.day))
 const costRows=[...rows,...accrued],costTotal=costRows.reduce((n,r)=>n+(r.cents??0),0)
 return {rows,pending,accrued,costRows,costTotal,unallocated,total:rows.reduce((n,r)=>n+r.cents!,0),paid:payroll.filter(p=>matches(p.paid_on)).reduce((n,p)=>n+cents(p.amount),0)}
}
export function financeSummary(projects:FinanceProject[],receipts:Receipt[],jobs:Completion[],payroll:Payroll[],month:string,end?:string,wageData:WageData={allocations:[],pending:[]}){
 const matches=(day:string|null|undefined)=>!!day&&(end?dayValid(day)&&day>=month&&day<=end:day.startsWith(month))
 const byReceipt=new Map(receipts.map(r=>[r.project_id,r])),byJob=new Map(jobs.map(j=>[j.project_id,j])),cash:CashRow[]=[],recognizedDeposits:CashRow[]=[],pendingDeposits:CashRow[]=[],completed:{id:string;client:string;day:string;total:number}[]=[],debts:{id:string;client:string;balance:number;completed:boolean}[]=[],warnings:string[]=[];const seen=new Set<string>();
 const add=(p:{id:string;client:string},kind:CashRow['kind'],day:string|null,n:number)=>{if(n>0)cash.push({id:p.id,client:p.client,kind,day,cents:n})};
 for(const p of projects){if(seen.has(p.id))continue;seen.add(p.id);const r=byReceipt.get(p.id),worker=cents(r?.amount),localFinal=cents(p.final),serverFinal=cents(r?.final_total),final=Math.max(localFinal,serverFinal,worker);if(r&&localFinal!==serverFinal)warnings.push(p.client||p.id);const done=kyivDay(byJob.get(p.id)?.completed_at||p.completedAt),total=cents(p.total);if(done&&matches(done))completed.push({id:p.id,client:p.client,day:done,total});for(const part of depositParts(p.deposit,p.depositParts))add(p,'deposit',part.day,part.cents);const advance=cents(p.deposit);if(advance>0){const row:CashRow={id:p.id,client:p.client,kind:'deposit',day:done,cents:advance};if(done)recognizedDeposits.push(row);else pendingDeposits.push(row);}for(const part of depositParts((final-worker)/100,p.finalParts))add(p,'final',part.day,part.cents);if(r)add(p,'worker',kyivDay(r.collected_at),worker);const balance=Math.max(0,total-cents(p.deposit)-final);if(balance&&(done||(!p.archivedAt&&p.status!=='Відмовлено')))debts.push({id:p.id,client:p.client,balance,completed:!!done})}
 for(const r of receipts)if(!seen.has(r.project_id)){add({id:r.project_id,client:r.client_name},'worker',kyivDay(r.collected_at),cents(r.amount));warnings.push(r.client_name||r.project_id)}
 const monthly=[...cash.filter(r=>r.kind!=='deposit'),...recognizedDeposits].filter(r=>matches(r.day)),unknown=cash.filter(r=>!r.day),salary=payroll.filter(r=>matches(r.paid_on)),sum=(a:CashRow[])=>a.reduce((n,r)=>n+r.cents,0),deposit=sum(monthly.filter(r=>r.kind==='deposit')),final=sum(monthly.filter(r=>r.kind!=='deposit')),wages=salary.reduce((n,r)=>n+cents(r.amount),0);
 const handover=receipts.filter(r=>matches(kyivDay(r.handed_at||undefined))).reduce((n,r)=>n+cents(r.amount),0),onHands=receipts.filter(r=>!r.handed_at).reduce((n,r)=>n+cents(r.amount),0);
 const wageReport=wagesForPeriod(payroll,wageData,month,end);return {cash,monthly,allPayroll:payroll,wageData,wageReport,pendingDeposits,pendingDepositTotal:sum(pendingDeposits),unknown,unknownTotal:sum(unknown),completed,debts,warnings,salary,deposit,final,received:deposit+final,wages,turnover:completed.reduce((n,r)=>n+r.total,0),completedDebt:debts.filter(d=>d.completed).reduce((n,r)=>n+r.balance,0),activeDebt:debts.filter(d=>!d.completed).reduce((n,r)=>n+r.balance,0),handover,onHands}
}
