import {financeSummary,dayValid,type FinanceProject,type Receipt,type Completion,type Payroll} from './financeMath'
import type {BusinessCost} from './businessMath'
import type {BudgetState} from './ownerBudgetMath'
export type CashInput={projects:FinanceProject[];receipts:Receipt[];jobs:Completion[];payroll:Payroll[];costs:Record<string,Pick<BusinessCost,'material'|'materialComplete'|'fuel'|'extra'|'reason'>>}
export function ownerCashEstimate(input:CashInput,state:Pick<BudgetState,'withdrawals'>,from:string,to:string){
 const within=(d:string|null|undefined)=>!!d&&dayValid(d)&&d>=from&&d<=to
 const f=financeSummary(input.projects,input.receipts,input.jobs,input.payroll,from,to)
 const customer=f.cash.filter(r=>within(r.day)).reduce((n,r)=>n+r.cents,0)
 let material=0,fuel=0,extra=0
 const incomplete:string[]=[]
 for(const p of f.completed){
  const c=input.costs[p.id]
  material+=c?.material??0;fuel+=c?.fuel??0;extra+=c?.extra??0
  if(!c||!c.materialComplete||c.fuel===null||c.extra===null)incomplete.push(p.client||p.id)
 }
 const ownerPaid=state.withdrawals.filter(w=>within(w.day)).reduce((n,w)=>n+w.cents,0)
 const objectCosts=material+fuel+extra
 return {customer,material,fuel,extra,objectCosts,payroll:f.wages,ownerPaid,balance:customer-objectCosts-f.wages-ownerPaid,incomplete,unknownTotal:f.unknownTotal,receiptWarnings:f.warnings}
}
