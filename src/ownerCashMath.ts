import {financeSummary,kyivDay,cents,dayValid,type FinanceProject,type Receipt,type Completion,type Payroll} from './financeMath'
import {businessSummary,type BusinessCost} from './businessMath'
import {overheadSummary} from './overhead'
import {refusedSummary,type RefusedTransport} from './transport'
import type {WarehouseData} from './warehouse'
import type {BudgetState} from './ownerBudgetMath'
export type CashSetup={from:string;opening:number;paidDirect?:number;supplierReserve?:number}
export type CashInput={projects:FinanceProject[];receipts:Receipt[];jobs:Completion[];payroll:Payroll[];warehouse:WarehouseData;costs:Record<string,BusinessCost>;refused:RefusedTransport[];wageDebt:number|null}
export function ownerCashEstimate(input:CashInput,state:BudgetState,setup:CashSetup,to:string){
 const from=setup.from,period={from,to}
 const within=(d:string|null|undefined)=>!!d&&dayValid(d)&&d>=from&&d<=to
 const f=financeSummary(input.projects,input.receipts,input.jobs,input.payroll,from,to)
 // Customer payments held by employees enter the owner's available cash only at handover.
 const customer=f.cash.filter(r=>r.kind!=='worker'&&within(r.day)).reduce((n,r)=>n+r.cents,0)+f.handover
 const b=businessSummary(f.completed,input.costs,input.warehouse,period)
 const overhead=overheadSummary(input.warehouse.overhead,period)
 const travel=refusedSummary(input.refused,from,to)
 const fabric=b.objects.reduce((n,r)=>n+(r.c?.materialReport?.fabricInvoice??0),0)
 // Receipt value approximates purchases, not stock consumption. Do not deduct issues or writeoffs again.
 const directEstimate=b.receiptCost+fabric+b.fuel+b.extra+travel.total
 const direct=setup.paidDirect??directEstimate
 const ownerPaid=state.withdrawals.filter(w=>within(w.day)).reduce((n,w)=>n+w.cents,0)
 const balance=setup.opening+customer+b.saleRevenue-f.wages-overhead.total-direct-ownerPaid
 const reserve=input.wageDebt===null?null:input.wageDebt
 const free=reserve===null?null:balance-reserve-(setup.supplierReserve??0)
 const warnings:string[]=[]
 if(f.unknownTotal)warnings.push('Є надходження без дати: '+f.unknown.length+'. Вони не включені.')
 if(f.warnings.length)warnings.push('Є розбіжності в даних оплат: '+f.warnings.length+'.')
 if(b.missingReceipts||b.unknown||b.missingSales)warnings.push('Неповні дані складських операцій.')
 if(overhead.invalid)warnings.push('Є некоректні записи загальних витрат.')
 if(setup.paidDirect===undefined){warnings.push('Поставки, рахунки полотен і прямі витрати за датою завершення — оцінка, не підтверджені платежі. Прямі закупівлі поза складом можуть бути відсутні.');if(b.incomplete)warnings.push('Є об’єкти з неповною собівартістю: '+b.incomplete+'.')}
 if(setup.supplierReserve===undefined)warnings.push('Борг постачальникам не визначено.')
 if(setup.paidDirect===undefined&&setup.supplierReserve!==undefined)warnings.push('Щоб не врахувати неоплачену поставку двічі, уточни фактичні прямі платежі.')
 if(reserve===null)warnings.push('Заборгованість із зарплати не підтверджена.')
 return {customer,sales:b.saleRevenue,payroll:f.wages,overhead:overhead.total,directEstimate,direct,ownerPaid,balance,reserve,free:setup.paidDirect===undefined&&setup.supplierReserve!==undefined?null:free,onHands:f.onHands,warnings}
}
export function parseCashAmount(value:string,allowNegative=false):number|undefined{
 const s=value.trim().replace(',','.');if(!(allowNegative?/^-?\d+(?:\.\d{1,2})?$/:/^\d+(?:\.\d{1,2})?$/).test(s))return undefined
 const n=Math.round(Number(s)*100);return Number.isSafeInteger(n)?n:undefined
}
