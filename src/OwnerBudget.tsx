import {useEffect,useRef,useState} from 'react'
import {supabase} from './cloud'
import {kyivDay} from './financeMath'
import {accrue, ownerTotals, recordWithdrawal, type BudgetState, type BudgetProject} from './ownerBudgetMath'

type Row={revision:number;state:BudgetState}
const today=()=>kyivDay(new Date().toISOString())!
const money=(c:number)=>(c/100).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})+' грн'
const err=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String(e.message):String(e)
const monday=(day:string)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10)}

export default function OwnerBudget({owner,projects,synced}:{owner:string;projects:BudgetProject[];synced:boolean}){
 const [row,setRow]=useState<Row|null|undefined>(undefined),[error,setError]=useState(''),[busy,setBusy]=useState(false),[rate,setRate]=useState('20'),[start,setStart]=useState(today),[amount,setAmount]=useState(''),[notice,setNotice]=useState('')
 const locked=useRef(false),mounted=useRef(false)
 useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false}},[owner])
 async function load(){
  if(locked.current)return
  locked.current=true;setBusy(true);setError('')
  try{const r=await supabase.from('ceiling_owner_budget').select('revision,state').eq('owner_id',owner).maybeSingle();if(r.error)throw r.error;if(!mounted.current)return;const next=r.data as Row|null;setRow(next);if(next){setRate(String(next.state.rates[next.state.rates.length-1].percent));setStart(next.state.start)}}
  catch(e){if(mounted.current)setError(err(e))}
  finally{locked.current=false;if(mounted.current)setBusy(false)}
 }
 async function save(next:BudgetState,expected:Row|null,success=''){
  if(locked.current||!synced)return
  locked.current=true;setBusy(true);setError('');setNotice('')
  try{
   const revision=(expected?.revision||0)+1
   const r=expected?await supabase.from('ceiling_owner_budget').update({revision,state:next}).eq('owner_id',owner).eq('revision',expected.revision).select('revision,state').maybeSingle():await supabase.from('ceiling_owner_budget').insert({owner_id:owner,revision,state:next}).select('revision,state').single()
   if(r.error)throw r.error;if(!r.data)throw new Error('Дані змінилися на іншому пристрої. Натисни «Оновити» та перевір залишок.')
   if(mounted.current){setRow(r.data as Row);setNotice(success)}
  }catch(e){if(mounted.current)setError(err(e))}
  finally{locked.current=false;if(mounted.current)setBusy(false)}
 }
 const state=row?.state, calculated=state?accrue(state,projects):undefined
 const signature=calculated?JSON.stringify(calculated.accruals):''
 useEffect(()=>{if(row&&calculated&&synced&&!busy&&!error&&signature!==JSON.stringify(row.state.accruals))void save(calculated,row)},[signature,row,synced,busy,error])
 const validRate=rate.trim()!==''&&Number.isFinite(Number(rate))&&Number(rate)>=0&&Number(rate)<=100
 const day=today(),week=monday(day)
 const totals=calculated?ownerTotals(calculated,week,day):null
 const pending=!!row&&signature!==JSON.stringify(row.state.accruals)
 const blocked=!synced||busy||!!error||pending
 const amountCents=/^\d+(?:[.,]\d{1,2})?$/.test(amount.trim())?Math.round(Number(amount.replace(',','.'))*100):0
 const mismatches=state?.accruals.filter(a=>{const p=projects.find(x=>x.id===a.id);return !p||!p.eligible||p.baseCents!==a.baseCents})||[]
 return <section className="content narrow">
  <div className="page-heading"><div><div className="eyebrow">ОСОБИСТИЙ БЮДЖЕТ ВЛАСНИКА</div><h1>Моя зарплата</h1><p className="muted">Внутрішній ліміт особистих витрат. Не змінює прибуток об’єктів, собівартість, зарплату працівників чи податковий облік.</p></div></div>
  <div className="panel form-panel">
   <button className="button secondary" disabled={busy} onClick={()=>void load()}>Оновити</button>
   {!synced&&<p role="alert">Потрібна синхронізація об’єктів перед нарахуванням або виплатою.</p>}
   {error&&<p role="alert" style={{color:'#ffb4b4'}}>{error}</p>}
   {notice&&<p role="status" style={{color:'#60c692'}}>{notice}</p>}
   {row===undefined?<p>Завантаження бюджету…</p>:row===null?<><h2>Налаштувати бюджет</h2><label>Мій відсоток, %<input type="number" min="0" max="100" step="0.01" value={rate} onChange={e=>setRate(e.target.value)}/></label><label>Почати нарахування з дати<input type="date" value={start} max={day} onChange={e=>setStart(e.target.value)}/></label><p className="muted">Вибери дату, з якої хочеш вести цей облік. Старі об’єкти до неї не потраплять. База — повна вартість завершеного та оплаченого замовлення, без переплати. Для старих оплат без дати використовується дата завершення.</p><button className="button primary" disabled={blocked||!validRate||!start||start>day} onClick={()=>{if(confirm('Почати облік з '+start+'? Перевір, що за включені об’єкти ще не забирав цей бюджет.'))void save(accrue({start,rates:[{day:start,percent:Number(rate)}],accruals:[],withdrawals:[]},projects),null,'Бюджет створено.')}}>Почати облік</button></>:state&&totals&&calculated&&<>
   <label>Мій відсоток, %<input type="number" min="0" max="100" step="0.01" value={rate} onChange={e=>setRate(e.target.value)}/></label><button className="button secondary" disabled={blocked||!validRate||Number(rate)===state.rates[state.rates.length-1].percent} onClick={()=>{if(confirm('Змінити відсоток тільки для нових нарахувань?'))void save({...calculated,rates:[...state.rates.filter(r=>r.day!==day),{day,percent:Number(rate)}]},row,'Відсоток змінено.')}}>Зберегти відсоток</button>
   <div className="info-row"><span>Нараховано цього тижня</span><b>{money(totals.weekAccrued)}</b></div>
   <div className="info-row"><span>Отримано цього тижня</span><b>{money(totals.weekPaid)}</b></div>
   <div className="info-row"><span>Нараховано за весь період</span><b>{money(totals.accrued)}</b></div>
   <div className="info-row"><span>Отримано за весь період</span><b>{money(totals.paid)}</b></div>
   <div className="room-area"><span>Доступно за розрахунком (з минулими тижнями)</span><strong>{money(totals.balance)}</strong></div>
   <p className="muted">Це ліміт, а не залишок каси. Перед виплатою перевір наявні гроші, зарплати монтажників, борги постачальникам і податки.</p>
   {!!mismatches.length&&<p role="alert" style={{color:'#ffc247'}}>Після фіксації змінено оплату або суму: {mismatches.map(a=>a.client).join(', ')}. Нарахування збережено; виплату заблоковано до перевірки даних.</p>}
   <label>Сума, яку фактично забираю, грн<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0,00"/></label><button className="button secondary" disabled={blocked||totals.balance<=0} onClick={()=>setAmount((totals.balance/100).toFixed(2))}>Вся доступна сума</button>
   <button className="button primary" disabled={blocked||!!mismatches.length||!Number.isSafeInteger(amountCents)||amountCents<=0||amountCents>totals.balance} onClick={()=>{if(confirm('Підтвердити, що вже отримав '+money(amountCents)+'?')){void save(recordWithdrawal(calculated,amountCents,day,crypto.randomUUID()),row,'Виплату записано.');setAmount('')}}}>Отримав</button>
   <h3>Нарахування по об’єктах</h3>
   {!calculated.accruals.length&&<p className="muted">Ще немає нарахувань.</p>}
   {calculated.accruals.slice().reverse().map(a=><div key={a.id} className="info-row"><span>{a.client||a.id}<br/><small>{a.day} · {money(a.baseCents)} × {a.percent}%{a.estimatedDay?' · дата завершення (оплата без дати)':''}</small></span><b>{money(a.cents)}</b></div>)}
   <h3>Історія моїх виплат</h3>
   <div className="info-row"><span>За поточний місяць</span><b>{money(totals.monthPaid)}</b></div><div className="info-row"><span>За поточний рік</span><b>{money(totals.yearPaid)}</b></div>
   {!state.withdrawals.length&&<p className="muted">Виплат ще немає.</p>}
   {state.withdrawals.slice().reverse().map(w=><div className="info-row" key={w.id}><span>{w.day}</span><b>{money(w.cents)}</b></div>)}
   </>}
  </div>
 </section>
}
