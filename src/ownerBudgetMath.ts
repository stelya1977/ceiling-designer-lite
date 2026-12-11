export type BudgetProject={id:string;client:string;eligible:boolean;day:string;estimatedDay:boolean;baseCents:number}
export type Accrual={id:string;client:string;day:string;estimatedDay:boolean;baseCents:number;percent:number;cents:number}
export type Withdrawal={id:string;day:string;cents:number;kind?:'advance'|'settlement'}
export type Settlement={id:string;from:string;to:string;day:string;accrualIds:string[];gross:number;offset:number;cash:number}
export type BudgetState={start:string;rates:{day:string;percent:number}[];accruals:Accrual[];withdrawals:Withdrawal[];settlements?:Settlement[]}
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

export function nextPeriodStart(state:BudgetState):string{
 const last=state.settlements?.slice().sort((a,b)=>a.to.localeCompare(b.to)).slice(-1)[0]
 if(!last)return state.start
 const d=new Date(last.to+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)
}
export function outstandingAdvance(state:BudgetState):number{
 return Math.max(0,state.withdrawals.filter(w=>w.kind!=='settlement').reduce((n,w)=>n+w.cents,0)-(state.settlements||[]).reduce((n,s)=>n+s.offset,0))
}
// The initial date can be moved backwards until the first period is closed.
// Preserve every existing accrual, advance and rate change.
export function extendBudgetStart(state:BudgetState,from:string):BudgetState{
 if(!validDay(from)||from>=state.start||state.settlements?.length)return state
 const first=state.rates[0]
 return first?{...state,start:from,rates:[{day:from,percent:first.percent},...state.rates]}:state
}
export function periodAllowed(state:BudgetState,from:string,to:string):boolean{
 return validDay(from)&&validDay(to)&&from>=state.start&&from<=to&&!(state.settlements||[]).some(s=>from<=s.to&&to>=s.from)
}
export function periodQuote(state:BudgetState,to:string,from=nextPeriodStart(state)){
 const closed=state.settlements||[]
 const used=new Set(closed.flatMap(s=>s.accrualIds))
 const valid=periodAllowed(state,from,to)
 // Late-arriving objects from closed days are carried once into a later period.
 // Unclosed gaps remain selectable; they are not silently paid in another period.
 const rows=valid?state.accruals.filter(a=>!used.has(a.id)&&((a.day>=from&&a.day<=to)||(a.day<from&&closed.some(s=>a.day>=s.from&&a.day<=s.to)))):[]
 const gross=rows.reduce((n,a)=>n+a.cents,0),advance=outstandingAdvance(state),offset=Math.min(gross,advance)
 return {from,to,valid,rows,gross,advance,offset,cash:gross-offset,remainingAdvance:advance-offset}
}
function validDay(day:string):boolean{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return false
 const d=new Date(day+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===day
}
export function recordAdvance(state:BudgetState,cents:number,day:string,id:string):BudgetState{
 if(state.withdrawals.some(w=>w.id===id))return state
 if(!Number.isSafeInteger(cents)||cents<=0||!validDay(day))throw new Error('Вкажи коректну суму авансу.')
 return {...state,withdrawals:[...state.withdrawals,{id,day,cents,kind:'advance'}]}
}
export function settlePeriod(state:BudgetState,to:string,day:string,id:string,from=nextPeriodStart(state)):BudgetState{
 if(state.settlements?.some(s=>s.id===id))return state
 if(state.withdrawals.some(w=>w.id===id))throw new Error('Повторний ідентифікатор виплати.')
 const q=periodQuote(state,to,from)
 if(!validDay(day)||!q.valid||to>day||!q.rows.length)throw new Error('Немає доступних нарахувань за цей період.')
 const settlement: Settlement={id,from:q.from,to,day,accrualIds:q.rows.map(a=>a.id),gross:q.gross,offset:q.offset,cash:q.cash}
 return {...state,settlements:[...(state.settlements||[]),settlement],withdrawals:q.cash>0?[...state.withdrawals,{id,day,cents:q.cash,kind:'settlement'}]:state.withdrawals}
}
