import {useEffect,useState,useCallback} from 'react'
import {supabase} from './cloud'
export type Day={owner_id:string;worker_id:string;worker_name:string;work_day:string;checked_at:string}
export type Visit={owner_id:string;worker_id:string;work_day:string;project_id:string;client_name:string;checked_at:string}
export function kyivDate(d=new Date()){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);const val=(t:string)=>parts.find(p=>p.type===t)?.value;return `${val('year')}-${val('month')}-${val('day')}`}
export const dateLabel=(s:string)=>s? s.split('-').reverse().join('.'):'Не заплановано'
export function monthDays(month:string){const [y,m]=month.split('-').map(Number);if(!y||m<1||m>12)return [];return Array.from({length:new Date(Date.UTC(y,m,0)).getUTCDate()},(_,i)=>`${month}-${String(i+1).padStart(2,'0')}`)}
const err=(e:unknown)=>e&&typeof e==='object'&&'message' in e?String(e.message):String(e)
const time=(s:string)=>new Date(s).toLocaleTimeString('uk-UA',{timeZone:'Europe/Kyiv',hour:'2-digit',minute:'2-digit'})
export function useAttendance(scope:{owner?:string;worker?:string},month:string,range?:{from:string;to:string},auto=false){
  const [days,setDays]=useState<Day[]>([]),[visits,setVisits]=useState<Visit[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0)
  const refresh=useCallback(()=>setRevision(n=>n+1),[])
  useEffect(()=>{let live=true;setLoading(true);setError('');setDays([]);setVisits([]);const dates=monthDays(month),from=range?range.from:dates[0],to=range?range.to:dates[dates.length-1];if(!from||!to||from>to||(!scope.owner&&!scope.worker)){setLoading(false);return}
    async function read(table:string){const result:unknown[]=[];for(let start=0;;start+=500){let q=supabase.from(table).select('*').gte('work_day',from).lte('work_day',to);if(scope.owner)q=q.eq('owner_id',scope.owner);if(scope.worker)q=q.eq('worker_id',scope.worker);q=q.order('work_day').order('worker_id').order('owner_id');if(table==='ceiling_participation')q=q.order('project_id');const r=await q.range(start,start+499);if(r.error)throw r.error;result.push(...(r.data||[]));if(!r.data||r.data.length<500)return result;if(!live)return []}}
    let running=false;function load(){if(running||!live)return;running=true;Promise.all([read('ceiling_attendance'),read('ceiling_participation')]).then(([d,v])=>{if(live){setDays(d as Day[]);setVisits(v as Visit[]);setError('')}}).catch(e=>{if(live)setError(err(e))}).finally(()=>{running=false;if(live)setLoading(false)})}load();const onFocus=()=>{if(!document.hidden)load()};const timer=auto?window.setInterval(onFocus,15000):undefined;if(auto){window.addEventListener('focus',onFocus);window.addEventListener('online',onFocus)}return()=>{live=false;if(timer!==undefined)clearInterval(timer);window.removeEventListener('focus',onFocus);window.removeEventListener('online',onFocus)}
  },[scope.owner,scope.worker,month,range?.from,range?.to,auto,revision]);return {days,visits,error,loading,refresh}
}
type CompletedJob={project_id:string;completed_at:string;payload:{client?:string;objectName?:string;address?:string}}
function useCompleted(owner:string,from:string,to:string){
 const [jobs,setJobs]=useState<CompletedJob[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true)
 useEffect(()=>{let live=true,running=false;setJobs([]);setError('');setLoading(true);if(!from||!to||from>to){setLoading(false);return}
 // Widen the UTC filter by one day on each side, then filter by Kyiv calendar day.
 const a=new Date(from+'T00:00:00Z'),b=new Date(to+'T00:00:00Z');a.setUTCDate(a.getUTCDate()-1);b.setUTCDate(b.getUTCDate()+2)
 async function load(){if(running||!live)return;running=true;try{const result:CompletedJob[]=[];for(let start=0;;start+=500){const r=await supabase.from('ceiling_jobs').select('project_id,completed_at,payload').eq('owner_id',owner).gte('completed_at',a.toISOString()).lt('completed_at',b.toISOString()).order('completed_at').order('project_id').range(start,start+499);if(r.error)throw r.error;const rows=(r.data||[]) as CompletedJob[];result.push(...rows.filter(x=>{const d=kyivDate(new Date(x.completed_at));return d>=from&&d<=to}));if(rows.length<500||!live)break}if(live){setJobs(result);setError('')}}catch(e){if(live)setError(err(e))}finally{running=false;if(live)setLoading(false)}}
 void load();const timer=window.setInterval(()=>{if(!document.hidden)void load()},15000);return()=>{live=false;clearInterval(timer)}
 },[owner,from,to]);return {jobs,error,loading}
}
export function AttendancePanel({owner,staff}:{owner:string;staff:{worker_id:string;name:string;active?:boolean}[]}){
 const [today,setToday]=useState(kyivDate),[mode,setMode]=useState<'today'|'range'|'month'>('today'),[month,setMonth]=useState(kyivDate().slice(0,7)),[from,setFrom]=useState(kyivDate),[to,setTo]=useState(kyivDate),[worker,setWorker]=useState('')
 useEffect(()=>{const timer=window.setInterval(()=>setToday(kyivDate()),30000);return()=>clearInterval(timer)},[])
 const dates=monthDays(month),range=mode==='today'?{from:today,to:today}:mode==='range'?{from,to}:{from:dates[0]||'',to:dates[dates.length-1]||''},valid=!!range.from&&!!range.to&&range.from<=range.to
 const a=useAttendance({owner},month,range,true),completed=useCompleted(owner,range.from,range.to)
 const ids=[...new Set([...staff.filter(s=>s.active!==false||mode!=='today').map(s=>s.worker_id),...a.days.map(d=>d.worker_id),...a.visits.map(v=>v.worker_id)])],selected=worker?ids.filter(id=>id===worker):ids
 const name=(id:string)=>staff.find(s=>s.worker_id===id)?.name||a.days.find(d=>d.worker_id===id)?.worker_name||'Працівник'
 const present=new Set(a.days.map(d=>d.worker_id))
 return <section className="staff-attendance"><h3>Табель відвідування</h3><nav className="owner-staff-nav">{([['today','Сьогодні'],['range','За датами'],['month','За місяць']] as const).map(([key,title])=><button key={key} className={'button '+(mode===key?'primary':'secondary')} onClick={()=>setMode(key)}>{title}</button>)}</nav>
 {mode==='today'?<p><b>{dateLabel(today)}</b></p>:mode==='range'?<div className="owner-calendar-controls"><label>Від<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>До включно<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label></div>:<label>Місяць<input type="month" value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value)}}/></label>}
 <label>Працівник<select value={worker} onChange={e=>setWorker(e.target.value)}><option value="">Усі працівники</option>{ids.map(id=><option key={id} value={id}>{name(id)}</option>)}</select></label><button className="button secondary" onClick={a.refresh} disabled={a.loading}>Оновити табель</button>
 {!valid?<p role="alert">Вкажи правильний період.</p>:a.error?<p role="alert">Табель не завантажено: {a.error}</p>:a.loading?<p>Завантаження…</p>:<>
 {mode==='today'&&<><div className="info-row"><b>Відмітилися</b><b style={{color:'#60c692'}}>{selected.filter(id=>present.has(id)).length}</b></div><div className="info-row"><b>Не відмітилися</b><b>{selected.filter(id=>!present.has(id)).length}</b></div></>}
 {selected.map(id=>{const d=a.days.filter(v=>v.worker_id===id),v=a.visits.filter(v=>v.worker_id===id);return <details key={id} open={mode==='today'||undefined} className="worker-detail"><summary>{name(id)} · {mode==='today'?(d.length?`🟢 На роботі · ${time(d[0].checked_at)}`:'Не відмітився'):`${d.length} дн. · ${new Set(v.map(x=>x.project_id)).size} об’єктів`}</summary>{!d.length&&<p>Відміток немає.</p>}{d.map(x=><div className="worker-day" key={x.work_day}><b>{dateLabel(x.work_day)} · {time(x.checked_at)}</b>{v.filter(y=>y.work_day===x.work_day).map(y=><p key={y.project_id}>{y.client_name} · {time(y.checked_at)}</p>)}{!v.some(y=>y.work_day===x.work_day)&&<p className="muted">Участь в об’єктах не відмічено</p>}</div>)}</details>})}
 <h3>Завершені об’єкти</h3>{completed.error?<p role="alert">Не вдалося завантажити завершені об’єкти: {completed.error}</p>:completed.loading?<p>Завантаження…</p>:completed.jobs.length?completed.jobs.map(j=><div className="worker-day" key={j.project_id}><b>{j.payload?.objectName||j.payload?.client||j.project_id}</b><p>{dateLabel(kyivDate(new Date(j.completed_at)))} · {time(j.completed_at)}</p></div>):<p className="muted">Немає завершених об’єктів за період.</p>}
 </>}<p className="muted">Автоматичне оновлення кожні 15 секунд, коли вкладка відкрита. Зарплата розраховується окремо після завершення об’єкта.</p></section>
}
