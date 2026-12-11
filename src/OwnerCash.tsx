import {useEffect,useRef,useState} from 'react'
import {kyivDay,dayValid,type Receipt,type Completion,type Payroll} from './financeMath'
import {readFinanceRows} from './objectWages'
import {ownerCashEstimate,type CashInput} from './ownerCashMath'
import type {BudgetState} from './ownerBudgetMath'
export type OwnerCashProps=Pick<CashInput,'projects'|'costs'>
type Data=Pick<CashInput,'receipts'|'jobs'|'payroll'>
const money=(n:number)=>(n/100).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})+' грн'
export default function OwnerCash({owner,state,inputs,synced}:{owner:string;state:BudgetState;inputs:OwnerCashProps;synced:boolean}){
 const today=kyivDay(new Date().toISOString())!
 const [from,setFrom]=useState(state.start),[to,setTo]=useState(today),[data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const request=useRef(0)
 async function load(){
  const token=++request.current;setBusy(true);setError('')
  try{
   const [receipts,jobs,payroll]=await Promise.all([
    readFinanceRows<Receipt>('ceiling_worker_receipts','project_id,amount,final_total,collected_at,handed_at,client_name',owner,'project_id'),
    readFinanceRows<Completion>('ceiling_jobs','project_id,completed_at',owner,'project_id'),
    readFinanceRows<Payroll>('ceiling_payroll_payments','id,worker_id,worker_name,amount,paid_on,period_start,period_end',owner,'id')
   ])
   if(request.current===token)setData({receipts,jobs,payroll})
  }catch(e){if(request.current===token)setError(e instanceof Error?e.message:String(e&&typeof e==='object'&&'message' in e?e.message:e))}
  finally{if(request.current===token)setBusy(false)}
 }
 useEffect(()=>{void load();return()=>{request.current++}},[owner])
 const valid=dayValid(from)&&dayValid(to)&&from<=to&&to<=today
 const result=data&&valid&&!error?ownerCashEstimate({...inputs,...data},state,from,to):null
 return <div className="panel form-panel">
  <h2>Орієнтовний залишок підприємства</h2>
  <p className="muted">Внутрішній розрахунок за вибраний період. Не змінює фінанси або податковий облік. Склад, поставки, борги постачальникам та загальні витрати не включено.</p>
  <div className="finance-controls"><label>З дати<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label><label>По дату включно<input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)}/></label></div>
  <button type="button" className="button secondary" disabled={busy} onClick={()=>void load()}>Оновити дані залишку</button>
  {!valid&&<p role="alert">Перевір дати періоду.</p>}
  {busy&&<p className="muted">Завантаження виплат і надходжень…</p>}
  {error&&<p role="alert">Не вдалося завантажити дані: {error}</p>}
  {result&&<>
   <div className="info-row"><span>Отримано від клієнтів (за датою оплати)</span><b>{money(result.customer)}</b></div>
   <div className="info-row"><span>Витрати завершених об’єктів</span><b>− {money(result.objectCosts)}</b></div>
   <details><summary>Розшифровка витрат об’єктів</summary><div className="info-row"><span>Полотна, комплектуючі, розхідники</span><b>{money(result.material)}</b></div><div className="info-row"><span>Пальне</span><b>{money(result.fuel)}</b></div><div className="info-row"><span>Інші витрати об’єктів</span><b>{money(result.extra)}</b></div></details>
   <div className="info-row"><span>Фактично виплачено монтажникам</span><b>− {money(result.payroll)}</b></div>
   <div className="info-row"><span>Моя отримана зарплата й аванси</span><b>− {money(result.ownerPaid)}</b></div>
   <div className="room-area"><span>Орієнтовний залишок за період</span><strong>{money(result.balance)}</strong></div>
   <p className="muted">Це не залишок каси: собівартість віднесена до дати завершення, а зарплати та надходження — до фактичних дат. Невиплачені зарплати не відняті. Незареєстровані аванси монтажникам не враховані.</p>
   {!!result.incomplete.length&&<p role="alert">Неповні витрати об’єктів: {result.incomplete.join(', ')}. Залишок може бути завищеним.</p>}
   {!!result.unknownTotal&&<p role="alert">Надходження без дати не включені: {money(result.unknownTotal)} (за всіма об’єктами).</p>}
   {!!result.receiptWarnings.length&&<p role="alert">Перевір розбіжності оплат: {result.receiptWarnings.join(', ')}.</p>}
   {!synced&&<p className="muted">Об’єкти ще не синхронізовані; розрахунок попередній.</p>}
  </>}
 </div>
}
