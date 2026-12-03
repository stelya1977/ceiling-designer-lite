import type {BusinessCost} from './businessMath'
import type {AreaInfo} from './analyticsMath'
import type {StockRow} from './warehouse'
import type {Movement} from './stockMovement'
import type {WageAllocation,WagePending} from './financeMath'
export type Job={id:string;client:string;day:string;total:number}
export type Participation={worker_id:string;project_id:string;work_day:string}
export type Attendance={worker_id:string;worker_name:string;work_day:string}
export type Person={worker_id:string;name:string}
export const ratio=(n:number|null,d:number|null)=>n===null||d===null||d<=0?null:Math.round(n/d*100)/100
export function objectMetrics(jobs:Job[],costs:Record<string,BusinessCost>,areas:Record<string,AreaInfo>,wages:WageAllocation[],pending:WagePending[],unallocated:boolean){
 return jobs.map(j=>{const c=costs[j.id],a=areas[j.id],area=a&&!a.missing&&a.known>0?a.known:null,wage=wages.filter(w=>w.project_id===j.id).reduce((n,w)=>n+(w.cents??0),0),wageIncomplete=unallocated||pending.some(w=>w.project_id===j.id),complete=!!c&&c.materialComplete&&c.extra!==null&&c.fuel!==null&&!wageIncomplete,direct=complete?c.material+c.extra!+c.fuel!+wage:null,profit=direct===null?null:j.total-direct;
 return {...j,area,material:c?.material??null,fuel:c?.fuel??null,extra:c?.extra??null,wage,wageIncomplete,direct,profit,margin:ratio(profit===null?null:profit*100,j.total),salePerM:ratio(j.total,area),costPerM:ratio(direct,area),profitPerM:ratio(profit,area),estimated:!!c&&!c.frozen}})
}
export function totalsForObjects(rows:ReturnType<typeof objectMetrics>){const area=rows.length&&rows.every(r=>r.area!==null)?rows.reduce((n,r)=>n+r.area!,0):null,revenue=rows.reduce((n,r)=>n+r.total,0),direct=rows.every(r=>r.direct!==null)?rows.reduce((n,r)=>n+r.direct!,0):null,profit=direct===null?null:revenue-direct;return {area,revenue,direct,profit,salePerM:ratio(revenue,area),costPerM:ratio(direct,area),profitPerM:ratio(profit,area)}}
export function teamMetrics(rows:ReturnType<typeof objectMetrics>,visits:Participation[],people:Person[]){
 const names=new Map(people.map(p=>[p.worker_id,p.name])),teams=new Map<string,{ids:string[];jobs:typeof rows;days:Set<string>}>();let missing=0
 for(const r of rows){const v=visits.filter(p=>p.project_id===r.id),ids=[...new Set(v.map(p=>p.worker_id))].sort();if(!ids.length){missing++;continue}const key=ids.join(','),t=teams.get(key)||{ids,jobs:[],days:new Set<string>()};t.jobs.push(r);v.forEach(p=>t.days.add(p.work_day));teams.set(key,t)}
 return {missing,rows:[...teams.values()].map(t=>{const s=totalsForObjects(t.jobs);return {name:t.ids.map(id=>names.get(id)||'Колишній працівник').join(' + '),count:t.jobs.length,days:t.days.size,area:s.area,revenue:s.revenue,profit:s.profit,wages:t.jobs.reduce((n,r)=>n+r.wage,0),wageIncomplete:t.jobs.some(r=>r.wageIncomplete),revenueDay:ratio(s.revenue,t.days.size),profitDay:ratio(s.profit,t.days.size)}})}
}
export function workerMetrics(people:Person[],attendance:Attendance[],visits:Participation[],from:string,to:string,wageRows:WageAllocation[],payments:{id:string;worker_id?:string}[]){
 const map=new Map(people.map(p=>[p.worker_id,p.name]));attendance.forEach(p=>{if(!map.has(p.worker_id))map.set(p.worker_id,p.worker_name)});visits.forEach(p=>{if(!map.has(p.worker_id))map.set(p.worker_id,'Колишній працівник')})
 return [...map].map(([id,name])=>{const days=attendance.filter(r=>r.worker_id===id&&r.work_day>=from&&r.work_day<=to),v=visits.filter(r=>r.worker_id===id&&r.work_day>=from&&r.work_day<=to),ids=new Set(payments.filter(p=>p.worker_id===id).map(p=>p.id));return {id,name,days:new Set([...days,...v].map(r=>r.work_day)).size,objects:new Set(v.map(r=>r.project_id)).size,wages:wageRows.filter(r=>ids.has(r.payment_id)).reduce((n,r)=>n+(r.cents??0),0)}})
}
export function purchasePlan(stock:StockRow[],history:Movement[],today:string,lookback:number,canonical:(s:string)=>string){
 const from=new Date(today+'T12:00:00Z');from.setUTCDate(from.getUTCDate()-lookback+1);const start=from.toISOString().slice(0,10),usage=new Map<string,{qty:number;count:number}>()
 // Date supplied by caller is already a Kyiv calendar date.
 for(const m of history){if(m.at<start||m.at>today||!['issue','return'].includes(m.kind))continue;const key=canonical(m.key),r=usage.get(key)||{qty:0,count:0};r.qty+=m.kind==='issue'?m.quantity:-m.quantity;r.count++;usage.set(key,r)}
 return stock.filter(r=>!r.excluded&&(r.totalNeeded>0||!!r.minimum||usage.has(canonical(r.key)))).map(r=>{const h=usage.get(canonical(r.key)),used=h?Math.max(0,h.qty):null,forecast=used===null?null:used*30/lookback,planned=r.replenish===undefined?r.totalShortage:r.replenish,forecastGap=forecast===null||r.free===null?null:Math.max(0,forecast+(r.minimum??0)-r.free-r.incoming),buy=r.onHand===null?null:Math.max(planned??0,forecastGap??0),round=(n:number|null)=>n===null?null:Math.ceil(n*1000-1e-8)/1000;const quantity=buy===null?null:r.packSize&&r.packSize>0?Math.round(Math.ceil(buy/r.packSize-1e-9)*r.packSize*1e6)/1e6:r.unit==='шт.'?Math.ceil(buy):round(buy);return {key:r.key,label:r.label,unit:r.unit,used:round(used),forecast:round(forecast),onHand:r.onHand,free:r.free,incoming:r.incoming,needed:r.totalNeeded,planned,quantity,cost:quantity===null||r.unitPrice===null?null:Math.round(quantity*r.unitPrice*100)}}).filter(r=>r.quantity===null||r.quantity>0||r.used!==null)
}
