import {useEffect,useRef,useState} from 'react'
import {supabase} from './cloud'
import OwnerCash,{type OwnerCashProps} from './OwnerCash'
import {kyivDay} from './financeMath'
import {accrue, ownerTotals, nextPeriodStart, periodQuote, recordAdvance, settlePeriod, type BudgetState, type BudgetProject} from './ownerBudgetMath'

type Row={revision:number;state:BudgetState}
const today=()=>kyivDay(new Date().toISOString())!
const money=(c:number)=>(c/100).toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})+' грн'
const err=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String(e.message):String(e)

export default function OwnerBudget({owner,projects,synced,cashInputs}:{owner:string;projects:BudgetProject[];synced:boolean;cashInputs:OwnerCashProps}){
 const [row,setRow]=useState<Row|null|undefined>(undefined),[error,setError]=useState(''),[busy,setBusy]=useState(false),[rate,setRate]=useState('20'),[start,setStart]=useState(today),[end,setEnd]=useState(today),[amount,setAmount]=useState(''),[notice,setNotice]=useState('')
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
   if(mounted.current){setRow(r.data as Row);setNotice(success);setAmount('');setEnd(v=>v<nextPeriodStart(next)?(nextPeriodStart(next)<=today()?today():''):v)}
  }catch(e){if(mounted.current)setError(err(e))}
  finally{locked.current=false;if(mounted.current)setBusy(false)}
 }
 const state=row?.state, calculated=state?accrue(state,projects):undefined
 const validRate=rate.trim()!==''&&Number.isFinite(Number(rate))&&Number(rate)>=0&&Number(rate)<=100
 const day=today()
 const totals=calculated?ownerTotals(calculated,day,day):null
 const quote=calculated?periodQuote(calculated,end):null
 const blocked=!synced||busy||!!error
 const amountCents=/^\d+(?:[.,]\d{1,2})?$/.test(amount.trim())?Math.round(Number(amount.replace(',','.'))*100):0
 const settledIds=new Set((state?.settlements||[]).flatMap(s=>s.accrualIds))
 const mismatches=state?.accruals.filter(a=>{if(settledIds.has(a.id))return false;const p=projects.find(x=>x.id===a.id);return !p||!p.eligible||p.baseCents!==a.baseCents})||[]
 return <section className="content narrow">
  <div className="page-heading"><div><div className="eyebrow">ОСОБИСТИЙ БЮДЖЕТ ВЛАСНИКА</div><h1>Моя зарплата</h1><p className="muted">Внутрішній ліміт особистих витрат. Не змінює прибуток об’єктів, собівартість, зарплату працівників чи податковий облік.</p></div></div>
  <div className="panel form-panel">
   <button className="button secondary" disabled={busy} onClick={()=>void load()}>Оновити</button>
   <p role="status" className="muted" style={{minHeight:'1.5em',visibility:synced?'hidden':'visible'}}>Очікування синхронізації об’єктів. Введені дані залишаються у формі.</p>
   {error&&<p role="alert" style={{color:'#ffb4b4'}}>{error}</p>}
   {notice&&<p role="status" style={{color:'#60c692'}}>{notice}</p>}
   {row===undefined?<p>Завантаження бюджету…</p>:row===null?<><h2>Налаштувати бюджет</h2><label>Мій відсоток, %<input type="number" min="0" max="100" step="0.01" value={rate} onChange={e=>setRate(e.target.value)}/></label><label>Почати нарахування з дати<input type="date" value={start} max={day} onChange={e=>setStart(e.target.value)}/></label><p className="muted">Вибери дату, з якої хочеш вести цей облік. Старі об’єкти до неї не потраплять. База — повна вартість завершеного та оплаченого замовлення, без переплати. Для старих оплат без дати використовується дата завершення.</p><button className="button primary" disabled={blocked||!validRate||!start||start>day} onClick={()=>{if(confirm('Почати облік з '+start+'? Перевір, що за включені об’єкти ще не забирав цей бюджет.'))void save(accrue({start,rates:[{day:start,percent:Number(rate)}],accruals:[],withdrawals:[]},projects),null,'Бюджет створено.')}}>Почати облік</button></>:state&&totals&&calculated&&<>
   <label>Мій відсоток, %<input type="number" min="0" max="100" step="0.01" value={rate} onChange={e=>setRate(e.target.value)}/></label><button className="button secondary" disabled={blocked||!validRate||Number(rate)===state.rates[state.rates.length-1].percent} onClick={()=>{if(confirm('Змінити відсоток тільки для нових нарахувань?'))void save({...calculated,rates:[...state.rates.filter(r=>r.day!==day),{day,percent:Number(rate)}]},row,'Відсоток змінено.')}}>Зберегти відсоток</button>
   {quote&&<>
   <h2>Зарплата за період</h2>
   <label>З дати (автоматично)<input type="date" value={quote.from} readOnly/></label>
   <label>По дату включно<input type="date" value={end} min={quote.from} max={day} onChange={e=>setEnd(e.target.value)}/></label>
   <div className="info-row"><span>Нараховано за період</span><b>{money(quote.gross)}</b></div>
   <div className="info-row"><span>Непогашені аванси / попередні виплати</span><b>{money(quote.advance)}</b></div>
   <div className="info-row"><span>Буде віднято авансів</span><b>{money(quote.offset)}</b></div>
   <div className="room-area"><span>До виплати за період</span><strong>{money(quote.cash)}</strong></div>
   {!!quote.remainingAdvance&&<p className="muted">Аванс, який залишиться після закриття: {money(quote.remainingAdvance)}</p>}
   {!quote.rows.length&&<p className="muted">Немає завершених та оплачених об’єктів за цей період. За потреби можна записати аванс.</p>}
   {!!quote.rows.some(a=>a.day<quote.from)&&<p className="muted">Включено об’єкти, що надійшли із запізненням і ще не були оплачені в особистому бюджеті.</p>}
   {!!mismatches.length&&<p role="alert" style={{color:'#ffc247'}}>Після фіксації змінено оплату або суму: {mismatches.map(a=>a.client).join(', ')}. Перевір дані перед закриттям періоду.</p>}
   <button className="button primary" disabled={blocked||!!mismatches.length||!quote.rows.length||!end||end<quote.from||end>day} onClick={()=>{if(confirm('Закрити період '+quote.from+' — '+end+' включно? Отримано '+money(quote.cash)+'; зараховано авансів '+money(quote.offset)+'.'))void save(settlePeriod(calculated,end,day,crypto.randomUUID()),row,'Період закрито.') }}>{quote.cash?'Отримав зарплату':'Закрити період (погашення авансу)'}</button>
   <h3>Взяти аванс</h3>
   <label>Сума авансу, грн<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0,00"/></label>
   <button className="button secondary" disabled={blocked||!Number.isSafeInteger(amountCents)||amountCents<=0} onClick={()=>{if(confirm('Підтвердити фактично отриманий аванс '+money(amountCents)+'?'))void save(recordAdvance(calculated,amountCents,day,crypto.randomUUID()),row,'Аванс записано.')}}>Взяти аванс</button>
   <p className="muted">Аванс не закриває період. Перед отриманням грошей перевір залишок каси та зобов’язання підприємства.</p>
   </>}
   <div className="info-row"><span>Нараховано за весь період</span><b>{money(totals.accrued)}</b></div>
   <div className="info-row"><span>Отримано за весь період</span><b>{money(totals.paid)}</b></div>
   <h3>Нарахування по об’єктах за вибраний період</h3>
   {!quote?.rows.length&&<p className="muted">Ще немає нарахувань.</p>}
   {quote?.rows.slice().reverse().map(a=><div key={a.id} className="info-row"><span>{a.client||a.id}<br/><small>{a.day} · {money(a.baseCents)} × {a.percent}%{a.estimatedDay?' · дата завершення (оплата без дати)':''}</small></span><b>{money(a.cents)}</b></div>)}
   <h3>Історія моїх виплат</h3>
   <div className="info-row"><span>За поточний місяць</span><b>{money(totals.monthPaid)}</b></div><div className="info-row"><span>За поточний рік</span><b>{money(totals.yearPaid)}</b></div>
   {!state.withdrawals.length&&!state.settlements?.length&&<p className="muted">Виплат ще немає.</p>}
   {(state.settlements||[]).slice().reverse().map(s=><div className="info-row" key={s.id}><span>{s.from} — {s.to}<br/><small>Закрито {s.day} · нараховано {money(s.gross)} · аванс {money(s.offset)}</small></span><b>{money(s.cash)}</b></div>)}
   {state.withdrawals.filter(w=>w.kind!=='settlement').slice().reverse().map(w=><div className="info-row" key={w.id}><span>{w.day} · {w.kind==='advance'?'Аванс':'Попередня виплата'}</span><b>{money(w.cents)}</b></div>)}
   </>}
  </div>
  {state&&<OwnerCash owner={owner} state={state} inputs={cashInputs} synced={synced}/>}
 </section>
}
