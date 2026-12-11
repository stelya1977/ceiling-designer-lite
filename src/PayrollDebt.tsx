import {useEffect,useRef,useState} from 'react'
import {supabase} from './cloud'
import {loadAccruals,readFinanceRows} from './objectWages'
import {payrollDebt} from './payrollDebt'
import type {WageData,Payroll,Completion} from './financeMath'
import type {PayrollEstimate} from './payrollMath'
type Person={worker_id:string;name:string}
const money=(n:number)=>(n/100).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})+' грн'
const date=(s:string)=>s.split('-').reverse().join('.')
export function PayrollDebtPanel({data,onOpen,onCalculate}:{data:WageData;onOpen?:(id:string)=>void;onCalculate?:(id:string,from:string)=>void}){
 const d=payrollDebt(data)
 return <div className="panel"><h2>Заборгованість із зарплати</h2><p className="muted">Усі завершені об’єкти за всі дати, незалежно від періоду фінансового звіту. Без ручних доплат і відрахувань майбутньої виплати.</p><div className="stat-card"><span>{d.complete?'Залишок до виплати':'Відома заборгованість (неповні дані)'}</span><strong style={{color:d.total>0?'#ffd27a':d.complete?'#60c692':undefined}}>{money(d.total)}</strong><small>{d.objects} об’єктів · {d.people.length} працівників</small></div>
 {d.complete&&!d.rows.length&&<p style={{color:'#60c692'}}>Невиплаченої зарплати немає.</p>}
 {!d.complete&&<p className="finance-warning">Не всі нарахування визначено. Перевір відмітки, правила та кошториси; сума може бути більшою.</p>}
 {d.missing.map(p=><p key={p.project_id} className="muted">{p.client||p.project_id} · {date(p.day)} — ЗП не визначено</p>)}
 {d.people.map(p=><details className="worker-detail" key={p.id}><summary>{p.name} · {money(p.total)}</summary>{p.rows.map(r=><div className="info-row" key={r.project_id}><div>{onOpen?<button type="button" className="back-link" onClick={()=>onOpen(r.project_id)}>{r.client||r.project_id}</button>:<b>{r.client||r.project_id}</b>}<div className="muted">{date(r.day)}</div></div><b>{money(r.cents!)}</b></div>)}{onCalculate&&<button type="button" className="button secondary" onClick={()=>onCalculate(p.id,p.rows[0].day)}>Перейти до нарахування</button>}</details>)}
 </div>
}
export function StaffPayrollDebt({owner,estimate,onCalculate}:{owner:string;estimate:(p:unknown)=>PayrollEstimate;onCalculate:(id:string,from:string)=>void}){
 const [data,setData]=useState<WageData|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(true),[revision,setRevision]=useState(0)
 const latest=useRef(estimate);latest.current=estimate
 useEffect(()=>{let alive=true,running=false
 async function refresh(){if(running||!alive)return;running=true;try{
 const [jobs,payroll,staff,r]=await Promise.all([readFinanceRows<Completion>('ceiling_jobs','project_id,completed_at',owner,'project_id'),readFinanceRows<Payroll>('ceiling_payroll_payments','id,worker_id,worker_name,amount,paid_on,period_start,period_end',owner,'id'),readFinanceRows<Person>('ceiling_staff','worker_id,name',owner,'worker_id'),supabase.rpc('ceiling_payroll_finance_07644')])
 if(r.error)throw r.error
 const raw=r.data as WageData;if(!raw||!Array.isArray(raw.allocations)||!Array.isArray(raw.pending))throw Error('Не вдалося отримати зарплати')
 const targets=jobs.filter(j=>j.completed_at).map(j=>({id:j.project_id,client:raw.pending.find(p=>p.project_id===j.project_id)?.client||j.project_id,completedAt:j.completed_at||undefined}))
 const next=await loadAccruals(owner,targets,jobs,payroll,raw,staff,latest.current)
 if(alive){setData(prev=>JSON.stringify(prev)===JSON.stringify(next)?prev:next);setError('')}
 }catch(e){if(alive)setError(e instanceof Error?e.message:String(e))}finally{running=false;if(alive)setBusy(false)}}
 setBusy(true);void refresh();const timer=window.setInterval(()=>{if(!document.hidden&&navigator.onLine)void refresh()},60000)
 return()=>{alive=false;window.clearInterval(timer)}
 },[owner,revision])
 return <><button type="button" className="button secondary" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Оновити заборгованість</button>{error&&<p role="alert">{error}{data?' · Показано останні дані.':''}</p>}{data?<PayrollDebtPanel data={data} onCalculate={onCalculate}/>:<p>{busy?'Розрахунок заборгованості…':'Немає даних для розрахунку.'}</p>}</>
}
