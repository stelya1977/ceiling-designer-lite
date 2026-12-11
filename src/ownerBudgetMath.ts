export type BudgetProject={id:string;client:string;eligible:boolean;day:string;estimatedDay:boolean;baseCents:number}
export type Accrual={id:string;client:string;day:string;estimatedDay:boolean;baseCents:number;percent:number;cents:number}
export type BudgetState={start:string;rates:{day:string;percent:number}[];accruals:Accrual[];withdrawals:{id:string;day:string;cents:number}[]}
export function accrue(state:BudgetState,projects:BudgetProject[]):BudgetState{
 const seen=new Set(state.accruals.map(a=>a.id)), additions:Accrual[]=[]
 for(const p of projects){
  if(seen.has(p.id)||!p.eligible||!p.day||p.day<state.start||!Number.isSafeInteger(p.baseCents)||p.baseCents<=0)continue
  const rate=state.rates.filter(r=>r.day<=p.day).slice(-1)[0]
  if(!rate)continue
  additions.push({id:p.id,client:p.client,day:p.day,estimatedDay:p.estimatedDay,baseCents:p.baseCents,percent:rate.percent,cents:Math.round(p.baseCents*rate.percent/100)})
  seen.add(p.id)
 }
 return additions.length?{...state,accruals:[...state.accruals,...additions.sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id))]}:state
}
export function ownerTotals(state:BudgetState,week:string,day:string){
 const sum=(rows:{cents:number}[])=>rows.reduce((n,r)=>n+r.cents,0)
 const accrued=sum(state.accruals),paid=sum(state.withdrawals)
 const currentWeek=(r:{day:string})=>r.day>=week&&r.day<=day
 return {accrued,paid,balance:Math.max(0,accrued-paid),weekAccrued:sum(state.accruals.filter(currentWeek)),weekPaid:sum(state.withdrawals.filter(currentWeek)),monthPaid:sum(state.withdrawals.filter(r=>r.day.slice(0,7)===day.slice(0,7))),yearPaid:sum(state.withdrawals.filter(r=>r.day.slice(0,4)===day.slice(0,4)))}
}
export function recordWithdrawal(state:BudgetState,cents:number,day:string,id:string):BudgetState{
 if(state.withdrawals.some(w=>w.id===id))return state
 const balance=ownerTotals(state,day,day).balance
 if(!Number.isSafeInteger(cents)||cents<=0||cents>balance)throw new Error('Сума перевищує доступний бюджет.')
 return {...state,withdrawals:[...state.withdrawals,{id,day,cents}]}
}
