import {useEffect,useRef,useState} from 'react'
import {loadSingleObjectWages} from './objectWages'
import type {PayrollEstimate} from './payrollMath'
import Transport from './TransportView'
import {transportTotal,type TransportSettings} from './transport'
import type {Consumable,ConsumableNeed} from './consumables'
import NumericInput from './NumericInput'
import {projectMaterialLines,costSignature,normalizeCostSignature,summarizeCosts,financialCloseSignature,priceValue,updateCapturedCosts,type CostNeed,type ObjectCosts} from './objectCost'
import type {CatalogItem} from './pricing'
import type {actualMaterialCost} from './stockMovement'
const money=(n:number)=>n.toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2})+' грн'
const qty=(n:number)=>n.toLocaleString('uk-UA',{maximumFractionDigits:3})
export default function ObjectFinance({owner,projectId,client,completedAt,estimate,syncStatus,needs,warnings,catalog,rules,adjustments,revenue,received,balance,value,onChange,actual,transportBase,lat,lng}:{owner:string;projectId:string;client:string;completedAt?:string;estimate:(p:unknown)=>PayrollEstimate;syncStatus:string;transportBase?:TransportSettings;lat?:number|null;lng?:number|null;actual:ReturnType<typeof actualMaterialCost>;needs:CostNeed[];warnings:string[];catalog:CatalogItem[];rules:Consumable[];adjustments:{room:string;item:ConsumableNeed}[];revenue:number;received:number;balance:number;value:ObjectCosts;onChange:(v:ObjectCosts)=>void}){
 const signature=costSignature(needs),snapshot=value.snapshot,stale=!!snapshot&&normalizeCostSignature(snapshot.signature)!==normalizeCostSignature(signature)
 const {current,lines,hasFabric,awaitingFabric}=projectMaterialLines(needs,catalog,rules,value)
 const [wages,setWages]=useState<Awaited<ReturnType<typeof loadSingleObjectWages>>>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0)
 const latestEstimate=useRef(estimate);latestEstimate.current=estimate
 useEffect(()=>{
  let alive=true,running=false
  if(!owner||!completedAt){setWages(null);setLoading(false);return}
  const refresh=(foreground=false)=>{
   if(!alive||running||(!foreground&&(document.hidden||!navigator.onLine)))return
   running=true;if(foreground)setLoading(true)
   void loadSingleObjectWages(owner,{id:projectId,client,completedAt},latestEstimate.current).then(w=>{if(alive){setWages(prev=>JSON.stringify(prev)===JSON.stringify(w)?prev:w);setError('')}}).catch(e=>{if(alive)setError(e?.message||String(e))}).finally(()=>{running=false;if(alive)setLoading(false)})
  }
  refresh(true)
  const timer=window.setInterval(()=>refresh(),60000)
  return()=>{alive=false;window.clearInterval(timer)}
 },[owner,projectId,completedAt,client,revenue,revision])
 const labor=wages?.complete?wages.total/100:null,extra=value.extra==null||String(value.extra).trim()===''?0:priceValue(value.extra),fuel=transportTotal(value.transport)
 const summary=summarizeCosts(lines,revenue,labor,extra,!stale&&!warnings.length)
 const direct=summary.profit!==null&&fuel!==null?Math.round((summary.known+labor!+extra!+fuel.cents/100)*100)/100:null
 const profit=direct===null?null:Math.round((revenue-direct)*100)/100
 const closeSignature=direct===null?null:financialCloseSignature(revenue,received,lines,labor!,extra!,fuel!.cents/100)
 const closed=!!value.financialClose&&value.financialClose.signature===closeSignature
 const canClose=!!completedAt&&balance===0&&closeSignature!==null&&syncStatus==='Синхронізовано'&&!loading&&!error
 function closeFinance(){if(!canClose||!closeSignature||!confirm('Зафіксувати фінансовий підсумок об’єкта? Це не підтверджує виплату зарплати.'))return;const at=new Date().toISOString();onChange({...value,snapshot:snapshot||{at,signature,lines:current},financialClose:{at,signature:closeSignature}})}
 const canFreeze=needs.length>0&&!warnings.length
 const missingPurchase=lines.some(r=>!r.fabric&&r.amount===null)
 const canFill=!!snapshot&&canFreeze&&(stale||missingPurchase)
 const line=(label:string,v:string)=><div className="info-row"><span>{label}</span><b>{v}</b></div>
 return <div className="panel" style={{marginBottom:18,border:'1px solid #e5a900'}}><h2>Фінанси об’єкта · тільки для адміністратора</h2>
 <p className="muted">Розрахунок за потребою матеріалів, а не фактичним списанням зі складу. Для профілів із заданими довжинами планок враховується закупівля цілих планок по кожній позиції. Ціни комплектуючих беруться з каталогу до фіксації. Полотна — за рахунком виробника на весь об’єкт.</p>
 {line('Вартість замовлення',money(revenue))}{line('Отримано від клієнта',money(received))}{line('Залишок до оплати',money(balance))}
 {hasFabric&&<div style={{margin:'12px 0',padding:12,border:'1px solid #647586',borderRadius:10}}><label style={{display:'grid',gap:6}}>Фактична вартість виготовлення всіх полотен, грн<NumericInput value={value.fabricCost} onChange={fabricCost=>onChange({...value,fabricCost})} placeholder="Очікує рахунку" commitOnBlur/></label>{awaitingFabric&&<p style={{color:'#ffd27a'}}>Очікує собівартості полотен.</p>}<small className="muted">Одна сума за весь об’єкт. Входить у собівартість один раз, не впливає на кошторис клієнта. Можна уточнити після фіксації комплектуючих.</small></div>}
 {warnings.map((w,i)=><p key={i} style={{color:'#ffd27a'}}>{w}</p>)}
 {stale&&<p style={{color:'#ffd27a'}}>Матеріали об’єкта змінилися після фіксації. Старий розрахунок збережено; для актуального результату перевір і зафіксуй новий.</p>}
 {snapshot?<><p>Ціни зафіксовано: {new Date(snapshot.at).toLocaleString('uk-UA')}{snapshot.source==='completion'?' · при завершенні':snapshot.source==='backfill'?' · під час першої фіксації архіву':''}</p>{snapshot.updatedAt&&<small className="muted">Уточнено: {new Date(snapshot.updatedAt).toLocaleString('uk-UA')}</small>}{snapshot.source==='backfill'&&<p className="muted">Використано ціни, доступні на дату фіксації; історичні закупівельні ціни до цієї дати невідомі.</p>}<p className="muted">Зміна цін каталогу не змінює зафіксовані закупівельні ціни.</p></>:<p className="muted">Ціни ще не зафіксовано. Після завершення вони фіксуються автоматично.</p>}
 <details><summary style={{cursor:'pointer',fontWeight:700}}>Розхідні матеріали · фактична кількість</summary><p className="muted">Порожнє поле — автоматична кількість; 0 — не використано. Ручні позиції вводяться на весь об’єкт. LED рахується за довжиною підсвітки в кімнаті.</p>{adjustments.map(({room,item})=><label key={item.key} style={{display:'grid',gap:5,margin:'10px 0'}}>{room} · {item.rule.name} ({item.rule.unit}){item.rule.method!=='manual'&&<small className="muted">За нормою: {qty(item.automatic)}</small>}<NumericInput value={value.consumableQuantities?.[item.key]} placeholder={qty(item.automatic)} commitOnBlur onChange={v=>{const next={...value.consumableQuantities};if(v==='')delete next[item.key];else next[item.key]=v;onChange({...value,consumableQuantities:next})}}/></label>)}</details>
 <details open={undefined}><summary style={{cursor:'pointer',fontWeight:700}}>Матеріали ({lines.length}) · {money(summary.known)}{summary.missing?` · без ціни: ${summary.missing}`:''}</summary>
 {lines.map((r,i)=><div className="info-row" key={i}><div><small className="muted">{r.room}</small><div>{r.label}</div><small>{qty(r.quantity)} {r.unit} × {r.unitPrice===null?'ціна не задана':money(r.unitPrice)}</small></div><b style={{color:r.amount===null?'#ffd27a':undefined}}>{r.amount===null?'—':money(r.amount)}</b></div>)}
 </details>
 {summary.missing>0&&<div style={{color:'#ffd27a'}}><p>Не задано {summary.missing} закупівельних цін. Нуль вводиться явно, якщо позиція не має матеріальної вартості.</p>{Array.from(new Set(lines.filter(r=>r.amount===null).map(r=>r.label))).map(name=><div key={name}>• {name}</div>)}</div>}
 <div style={{display:'flex',gap:8,flexWrap:'wrap',margin:'12px 0'}}>{!snapshot?<button className="button secondary" disabled={!canFreeze} onClick={()=>onChange({...value,snapshot:{at:new Date().toISOString(),signature,lines:current}})}>Зафіксувати собівартість</button>:<><button className="button secondary" disabled={!canFill} onClick={()=>{if(!confirm('Уточнити кількості та додати відсутні ціни з каталогу? Відомі історичні ціни залишаться.'))return;onChange({...value,snapshot:updateCapturedCosts(snapshot,current,signature,new Date().toISOString())})}}>Уточнити без зміни старих цін</button><button className="button secondary" disabled={!canFreeze||!current.every(r=>r.fabric||r.amount!==null)} onClick={()=>{if(!confirm('УВАГА: замінити ВСІ зафіксовані закупівельні ціни поточними цінами каталогу? Це змінить історичний прибуток об’єкта.'))return;const at=new Date().toISOString();onChange({...value,snapshot:{...snapshot,signature,lines:current,updatedAt:at}})}}>Замінити всі ціни вручну</button></>}</div>
 {snapshot&&!canFreeze&&<p className="muted">Для уточнення фіксації потрібні коректні розміри та комплектуючі.</p>}
 {line(summary.complete?'Собівартість матеріалів':'Відомі витрати на матеріали',money(summary.known))}{line('Залишок після матеріалів',summary.margin===null?'Не визначено':money(summary.margin))}
 <h3>Зарплата монтажників</h3>{loading&&!wages?<p>Розрахунок зарплати…</p>:!completedAt?<p className="muted">Нарахування після завершення монтажу.</p>:<>
 {line('Нараховано',labor===null?'Не визначено':money(labor))}
 {wages&&<>{line('Виплачено за об’єктом',money(wages.paid/100))}{line('Ще до виплати',labor===null?'Не визначено':money(Math.max(0,wages.total-wages.paid)/100))}<details><summary>По працівниках</summary>{wages.rows.map(w=><div key={w.payment_id+':'+w.project_id} className="info-row"><span>{w.worker_name} · {w.payment_id.startsWith('accrued:')?'Нараховано':'Виплачено'}</span><b>{money((w.cents??0)/100)}</b></div>)}</details></>}
 {error&&wages&&<p role="alert">Не вдалося оновити нарахування: {error}. Показано останні дані.</p>}{labor===null&&<p className="muted">{error||'Перевір синхронізацію, відмітки участі, тарифи та розподіл старих виплат.'}</p>}<button className="button secondary" disabled={loading||syncStatus!=='Синхронізовано'} onClick={()=>setRevision(v=>v+1)}>Оновити нарахування</button></>}
 {priceValue(value.wages)!==null&&<p className="muted">Старий ручний запис ЗП: {money(priceValue(value.wages)!)} (довідково, не віднімається повторно).</p>}
 <label style={{display:'grid',gap:6,margin:'12px 0'}}>Додаткові витрати, грн (вручну)<NumericInput value={value.extra} onChange={extra=>onChange({...value,extra})} placeholder="0" commitOnBlur/></label>
 <p className="muted">Порожні додаткові витрати = 0. Зарплата розраховується автоматично; фактична виплата не віднімається вдруге.</p>
 <Transport value={value.transport} base={transportBase} lat={lat} lng={lng} onSave={transport=>onChange({...value,transport})}/>
 {line('Збережені витрати на пальне',transportTotal(value.transport)===null?'Не визначено':money(transportTotal(value.transport)!.cents/100))}
 <div style={{marginTop:16,border:'1px solid #e5a900',borderRadius:12,padding:12}}><h3>Фінансовий підсумок</h3>
 {line('Полотна',hasFabric?(awaitingFabric?'Не визначено':money(priceValue(value.fabricCost)??0)):'0 грн')}
 {line('Комплектуючі',money(lines.filter(l=>!l.fabric&&!l.consumable).reduce((n,l)=>n+(l.amount??0),0))+(lines.some(l=>!l.fabric&&!l.consumable&&l.amount===null)?' (неповні)':''))}
 {line('Розхідні матеріали',money(lines.filter(l=>l.consumable).reduce((n,l)=>n+(l.amount??0),0))+(lines.some(l=>l.consumable&&l.amount===null)?' (неповні)':''))}
 {line('Зарплата',labor===null?'Не визначено':money(labor))}
 {line('Пальне',fuel===null?'Не визначено':money(fuel.cents/100))}
 {line('Додаткові витрати',extra===null?'Не визначено':money(extra))}
 {line('Загальна собівартість',direct===null?'Не визначено':money(direct))}
 {line('Прибуток з об’єкта',profit===null?'Не визначено':money(profit))}
 {line('Маржа',profit===null||revenue<=0?'Не визначено':(profit/revenue*100).toLocaleString('uk-UA',{maximumFractionDigits:1})+'%')}
 {closed?<><p style={{color:'#60c692'}}>Фінанси закрито: {new Date(value.financialClose!.at).toLocaleString('uk-UA')}</p><button className="button secondary" onClick={()=>onChange({...value,financialClose:undefined})}>Відкрити для уточнення</button></>:<>{value.financialClose&&<p className="muted">Дані змінилися після закриття — перевір та закрий повторно.</p>}<button className="button primary full" disabled={!canClose} onClick={closeFinance}>Закрити фінанси об’єкта</button>{!canClose&&<p className="muted">Для закриття потрібні завершений оплачений об’єкт, повні витрати, нарахована ЗП та синхронізація.</p>}</>}
 </div>
 <div style={{marginTop:16,borderTop:'1px solid #425365',paddingTop:12}}><h3>Фактичні видачі зі складу</h3>{actual.count===0?<p className="muted">Видачі ще не зареєстровано.</p>:<>{line(actual.missing?'Відома сума видач':'Видано мінус повернуто',money(actual.known))}<details><summary>Матеріали за операціями</summary>{actual.issues.map(m=><div className="info-row" key={m.id}><span>{m.label} · {qty(m.quantity)} {m.unit}</span><b>{m.price===null?'Без ціни':money(m.price*m.quantity)}</b></div>)}</details></>}<p className="muted">Це облік фактичних видач за зафіксованою ціною операції, не повна собівартість монтажу. Плановий прибуток вище не замінюється автоматично.</p></div>
 </div>
}
