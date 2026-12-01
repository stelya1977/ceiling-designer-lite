import {useLayoutEffect,useRef,useState} from 'react'
import {Bluetooth, Ruler} from 'lucide-react'
import {decodeHuepar,HUEPAR_SERVICE,HUEPAR_NOTIFY,laserTargets,nextLaserTarget,type LaserRoom,type LaserTarget} from './huepar'
import {formatCm} from './measurementUnits'

// Local structural types: Web Bluetooth is not included in all DOM typings.
type Characteristic=EventTarget&{value?:DataView;startNotifications():Promise<unknown>}
type Device=EventTarget&{id?:string;name?:string;gatt?:{connected:boolean;connect():Promise<{getPrimaryService(s:string):Promise<{getCharacteristic(s:string):Promise<Characteristic>}>}>;disconnect():void}}
type BluetoothApi={requestDevice(options:{filters:{namePrefix:string}[];optionalServices:string[]}):Promise<Device>;getDevices?():Promise<Device[]>}
// Retain the granted device across room switches; no new scan is necessary.
let rememberedDevice:Device|null=null
type Point={x:number;y:number}
type Mode='manual'|'select'|'sequence'
const bluetooth=()=> (navigator as Navigator&{bluetooth?:BluetoothApi}).bluetooth
const kinds=[['side','Сторони'],['diagonal','Діагоналі'],['reference','Точка 0']] as const
const positive=(t:LaserTarget)=>Number(t.value)>0
export default function LaserMeasurements({room,points,reference,onMeasure}:{room:LaserRoom;points:Point[];reference:Point|null;onMeasure:(id:string,cm:number)=>void}){
 const [mode,setMode]=useState<Mode>('manual'),[kind,setKind]=useState<LaserTarget['kind']>('side'),[selected,setSelected]=useState(''),[connected,setConnected]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[last,setLast]=useState('')
 const targets=laserTargets(room)
 const live=useRef({room,targets,onMeasure});useLayoutEffect(()=>{live.current={room,targets,onMeasure}})
 const state=useRef({mode:'manual' as Mode,kind:'side' as LaserTarget['kind'],selected:'',connected:false,busy:false,alive:true,epoch:0,lastAt:-Infinity,lastHex:''})
 const device=useRef<Device|null>(null),channel=useRef<Characteristic|null>(null),remove=useRef<(()=>void)|null>(null)
 const retry=useRef<ReturnType<typeof setTimeout>|null>(null)
 const [known,setKnown]=useState(!!rememberedDevice)
 function select(id:string){state.current.selected=id;setSelected(id)}
 function stop(update=true){
  const s=state.current;s.epoch++;s.connected=false;s.busy=false;s.selected='';s.lastAt=-Infinity;s.lastHex=''
  if(retry.current!==null){clearTimeout(retry.current);retry.current=null}
  remove.current?.();remove.current=null;channel.current=null
  const d=device.current;device.current=null;try{d?.gatt?.disconnect()}catch{/* already closed */}
  if(update&&s.alive){setConnected(false);setBusy(false);setSelected('')}
 }
 useLayoutEffect(()=>{
  state.current.alive=true
  const hidden=()=>{if(document.visibilityState==='hidden'){select('');if(state.current.mode!=='manual')setMessage('Заміри призупинено. Після повернення вибери сторону знову.')}}
  document.addEventListener('visibilitychange',hidden)
  // getDevices is optional on Android. Use it only when one matching device was granted.
  const api=bluetooth();let mounted=true
  if(!rememberedDevice&&api?.getDevices)void api.getDevices().then(devices=>{if(!mounted||rememberedDevice)return;const matches=devices.filter(d=>d.name?.startsWith('LDM-S120G'));if(matches.length===1){rememberedDevice=matches[0];setKnown(true)}}).catch(()=>{})
  return()=>{mounted=false;state.current.alive=false;document.removeEventListener('visibilitychange',hidden);stop(false)}
 },[])
 function modeChange(m:Mode){
  state.current.mode=m;setMode(m);select('');setMessage('')
  if(m==='manual'){stop();return}
  if(m==='sequence'&&state.current.connected)select(nextLaserTarget(live.current.targets,state.current.kind))
 }
 function changeKind(k:LaserTarget['kind']){
  state.current.kind=k;setKind(k);select(state.current.mode==='sequence'?nextLaserTarget(live.current.targets,k):'');setMessage('')
 }
 function choose(t:LaserTarget){
  if(state.current.mode==='manual')return
  state.current.kind=t.kind;setKind(t.kind);select(t.id);setMessage('Обрано '+t.label+' · зроби замір')
  // Prevent a delayed duplicate from the immediately preceding measurement.
 }
 async function connect(rescan=false,automatic=false){
  const s=state.current;if(s.busy||s.connected||s.mode==='manual')return
  if(!window.isSecureContext||!bluetooth()){setMessage('Відкрий HTTPS-сторінку у Chrome на Android або Windows.');return}
  if(retry.current!==null){clearTimeout(retry.current);retry.current=null}
  const cached=rescan?null:rememberedDevice
  s.busy=true;setBusy(true);const token=++s.epoch;setMessage(cached?'Відновлення з’єднання…':'Пошук рулетки…')
  let d:Device|undefined
  const valid=()=>s.alive&&s.epoch===token&&s.mode!=='manual'
  try{
   d=cached||await bluetooth()!.requestDevice({filters:[{namePrefix:'LDM-S120G'}],optionalServices:[HUEPAR_SERVICE]})
   if(!valid())return
   if(!d.gatt)throw new Error('GATT недоступний')
   rememberedDevice=d;setKnown(true);device.current=d
   const disconnected=()=>{
    if(!valid())return
    const wasConnected=s.connected;stop();setMessage('Зв’язок втрачено. Увімкни рулетку, якщо вона вимкнулася.')
    if(wasConnected&&!automatic&&document.visibilityState!=='hidden')retry.current=setTimeout(()=>{retry.current=null;if(s.alive&&!s.connected&&!s.busy&&s.mode!=='manual'&&document.visibilityState!=='hidden')void connect(false,true)},1500)
   }
   d.addEventListener('gattserverdisconnected',disconnected)
   remove.current=()=>d?.removeEventListener('gattserverdisconnected',disconnected)
   const server=await d.gatt.connect();if(!valid()){if(!state.current.alive||state.current.epoch===token+1&&!state.current.busy&&!state.current.connected)try{d.gatt.disconnect()}catch{};return}
   const service=await server.getPrimaryService(HUEPAR_SERVICE);if(!valid())return
   const ch=await service.getCharacteristic(HUEPAR_NOTIFY);if(!valid())return
   channel.current=ch
   const receive=()=>{
    if(!valid()||!s.connected||document.visibilityState==='hidden')return
    const v=ch.value;if(!v)return
    const bytes=new Uint8Array(v.buffer,v.byteOffset,v.byteLength),cm=decodeHuepar(bytes)
    if(cm===null){setMessage('Невідомий пакет. Розміри не змінено. Повтори замір.');return}
    const hex=Array.from(bytes).join(','),now=performance.now()
    if(hex===s.lastHex&&now-s.lastAt<600)return
    const target=live.current.targets.find(t=>t.id===s.selected&&t.kind===s.kind)
    if(!target){setMessage('Замір '+cm.toLocaleString('uk-UA')+' см отримано, але сторону не вибрано.');return}
    const focused=document.activeElement
    if(focused instanceof HTMLInputElement||focused instanceof HTMLTextAreaElement){setMessage('Заверши ручне введення, вибери сторону і повтори замір.');return}
    if(now-s.lastAt<250){setMessage('Надто швидкий повтор. Повтори замір для '+target.label+'.');return}
    s.lastHex=hex;s.lastAt=now
    live.current.onMeasure(target.id,cm)
    // Update the immediate sequence snapshot as well as the React state.
    live.current.targets=live.current.targets.map(t=>t.id===target.id?{...t,value:cm/100}:t)
    setLast(target.label+' · '+cm.toLocaleString('uk-UA',{maximumFractionDigits:3})+' см')
    if(s.mode==='sequence'){
     const next=nextLaserTarget(live.current.targets,s.kind,target.id);select(next);setMessage(next?'Замір записано. Наступний: '+live.current.targets.find(t=>t.id===next)?.label:'Серію завершено. Вибери діагоналі або іншу сторону.')
    }else setMessage('Замір записано. Можна повторити або вибрати іншу сторону.')
   }
   ch.addEventListener('characteristicvaluechanged',receive)
   remove.current=()=>{ch.removeEventListener('characteristicvaluechanged',receive);d?.removeEventListener('gattserverdisconnected',disconnected)}
   await ch.startNotifications();if(!valid())return;if(!d.gatt.connected)throw new Error('Рулетка відключилася під час підключення')
   s.connected=true;setConnected(true)
   if(s.mode==='sequence'&&!cached)select(nextLaserTarget(live.current.targets,s.kind))
   setMessage(cached?'Зв’язок відновлено. Вибери сторону або натисни «До першого незаповненого».':'Підключено '+(d.name||'HUEPAR')+'. Вибери розмір і зроби замір.')
  }catch(e){if(valid()){stop();setMessage(cached?'Не вдалося відновити зв’язок. Увімкни рулетку та натисни «Відновити». Якщо не допоможе — «Новий пошук».':'Не вдалося підключити: '+(e instanceof Error?e.message:String(e)))}}
  finally{if(valid()){s.busy=false;setBusy(false)}}
 }
 const active=targets.find(t=>t.id===selected),group=targets.filter(t=>t.kind===kind)
 const buttons=group.filter(t=>t.sequential||t.id===selected)
 const color=(t:LaserTarget)=>t.id===selected?'#ffb900':positive(t)?'#60c692':'#d8e3ed'
 const btn=(t:LaserTarget)=><button type="button" key={t.id} className="button secondary" aria-pressed={t.id===selected} style={{border:'1px solid '+color(t),color:color(t),minHeight:44,textAlign:'left',justifyContent:'space-between'}} onClick={()=>choose(t)}>{t.label} · {formatCm(t.value)}</button>
 return <div className="panel" style={{marginBottom:18}}>
  <h3 style={{marginTop:0,display:'flex',alignItems:'center',gap:8}}><Ruler size={18}/> Режим замірів</h3>
  <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{([['manual','Вручну'],['select','Bluetooth · вибір'],['sequence','Bluetooth · послідовно']] as const).map(([m,label])=><button key={m} type="button" aria-pressed={mode===m} className={'button '+(mode===m?'primary':'secondary')} onClick={()=>modeChange(m)}>{label}</button>)}</div>
  {mode!=='manual'&&<>
   <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginTop:12}}><Bluetooth size={20} color={connected?'#60c692':'#a5b9ce'}/><b>{connected?'HUEPAR підключено':'Рулетку не підключено'}</b>
   <button type="button" className="button secondary" onClick={()=>busy?(stop(),setMessage('Підключення скасовано.')):connected?(stop(),setMessage('Відключено.')):void connect()}>{busy?'Скасувати підключення':connected?'Відключити':known?'Відновити':'Підключити рулетку'}</button>
   {!connected&&known&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void connect(true)}>Новий пошук</button>}</div>
   <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:12}}>{kinds.filter(([k])=>targets.some(t=>t.kind===k)).map(([k,label])=><button key={k} type="button" className={'button '+(k===kind?'primary':'secondary')} aria-pressed={k===kind} onClick={()=>changeKind(k)}>{label}</button>)}</div>
   <p style={{color:'#ffcf52',fontWeight:700,margin:'12px 0'}} aria-live="polite">{active?'Вибрано: '+active.label:'Вибери сторону або діагональ'}</p>
   {points.length>2&&<svg viewBox="0 0 360 230" width="100%" aria-label="Вибір сторони на кресленні" style={{display:'block',background:'#1a2834',borderRadius:10,maxHeight:260}}>
    <polygon points={points.map(p=>p.x+','+p.y).join(' ')} fill="#33495b" stroke="#8193a3" strokeWidth="2"/>
    {targets.filter(t=>t.kind==='side').flatMap(t=>(t.edges||[]).map(i=>{const a=points[i],b=points[(i+1)%points.length];if(!a||!b)return null;return <g key={t.id+i} role="button" aria-label={t.label} tabIndex={0} onClick={()=>choose(t)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(t)}}} style={{cursor:'pointer'}}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth="24"/><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color(t)} strokeWidth={selected===t.id?5:3} pointerEvents="none"/><text x={(a.x+b.x)/2} y={(a.y+b.y)/2-8} textAnchor="middle" fill={color(t)} fontSize="12" fontWeight="bold" pointerEvents="none">{String.fromCharCode(65+i)+String.fromCharCode(65+(i+1)%points.length)}</text></g>}))}
    {active?.pair&&points[active.pair[0]]&&points[active.pair[1]]&&<line x1={points[active.pair[0]].x} y1={points[active.pair[0]].y} x2={points[active.pair[1]].x} y2={points[active.pair[1]].y} stroke="#ffb900" strokeWidth="3" strokeDasharray="6 4" pointerEvents="none"/>}
    {reference&&active?.refIndex!==undefined&&points[active.refIndex]&&<line x1={reference.x} y1={reference.y} x2={points[active.refIndex].x} y2={points[active.refIndex].y} stroke="#ffb900" strokeWidth="3" strokeDasharray="6 4" pointerEvents="none"/>}
    {points.map((p,i)=><g key={i} pointerEvents="none"><circle cx={p.x} cy={p.y} r="4" fill="#ffb900"/><text x={p.x+7} y={p.y-7} fill="#fff" fontSize="12">{String.fromCharCode(65+i)}</text></g>)}
    {reference&&<g pointerEvents="none"><circle cx={reference.x} cy={reference.y} r="5" fill="#ff7777"/><text x={reference.x+8} y={reference.y-8} fontSize="13" fill="#ff7777">0</text></g>}
   </svg>}
   {kind==='diagonal'&&<label style={{display:'block',marginTop:10}}>Вибрати будь-яку діагональ<select value={active?.kind==='diagonal'?active.id:''} onChange={e=>{const t=group.find(x=>x.id===e.target.value);if(t)choose(t)}}><option value="">Вибрати точки…</option>{group.map(t=><option key={t.id} value={t.id}>{t.label} · {formatCm(t.value)}</option>)}</select></label>}
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(135px,1fr))',gap:8,marginTop:12}}>{buttons.map(btn)}</div>
   {mode==='sequence'&&<button type="button" className="button secondary" style={{marginTop:10}} onClick={()=>{select(nextLaserTarget(live.current.targets,kind));setMessage('Обрано перший незаповнений розмір.')}}>До першого незаповненого</button>}
   {last&&<p style={{color:'#60c692',fontWeight:700}}>Останній: {last}</p>}
   <p role="status" style={{minHeight:'1em'}}>{message}</p>
   <small className="muted">Жовтий — вибраний розмір; зелений — вже внесений. Рулетка записує лише звичайну відстань. Ручне введення доступне нижче; у ручному режимі Bluetooth відключається. Для незалежних замірів чотирьох стін обери складну форму.</small>
  </>}
 </div>
}
