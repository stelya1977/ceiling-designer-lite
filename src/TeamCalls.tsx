import {useEffect,useRef,useState} from 'react'
import {supabase} from './cloud'
import './teamCalls.css'
type Call={id:string;owner_id:string;caller_id:string;callee_id:string;mode:'video'|'audio';status:'ringing'|'accepted'|'declined'|'ended'|'missed';offer:RTCSessionDescriptionInit|null;answer:RTCSessionDescriptionInit|null;created_at:string}
type Contact={id:string;name:string}
const err=(e:unknown)=>e instanceof Error?e.message:typeof e==='object'&&e&&'message' in e?String(e.message):String(e)
const terminal=(s:Call['status'])=>s==='ended'||s==='declined'||s==='missed'
const fields='id,owner_id,caller_id,callee_id,mode,status,offer,answer,created_at'
async function turnServers(owner:string):Promise<RTCIceServer[]>{
 const r=await supabase.functions.invoke('ceiling-turn',{body:{owner}})
 if(r.error||!Array.isArray(r.data?.iceServers))throw Error('Відеозв’язок недоступний: перевір налаштування TURN та інтернет.')
 const servers=r.data.iceServers as RTCIceServer[]
 if(!servers.some(s=>s.username&&s.credential&&(Array.isArray(s.urls)?s.urls:[s.urls]).some(u=>typeof u==='string'&&u.startsWith('turn'))))throw Error('TURN не надав параметри з’єднання.')
 return servers
}
async function gathered(pc:RTCPeerConnection){if(pc.iceGatheringState==='complete')return;await new Promise<void>(resolve=>{const done=()=>{clearTimeout(t);pc.removeEventListener('icegatheringstatechange',changed);resolve()};const changed=()=>{if(pc.iceGatheringState==='complete')done()};const t=setTimeout(done,12000);pc.addEventListener('icegatheringstatechange',changed);changed()})}
function Media({stream,muted=false,video=true}:{stream:MediaStream|null;muted?:boolean;video?:boolean}){
 const ref=useRef<HTMLMediaElement|null>(null)
 useEffect(()=>{const el=ref.current;if(!el)return;el.srcObject=stream;if(stream)void el.play().catch(()=>{});return()=>{el.srcObject=null}},[stream])
 return video?<video ref={el=>{ref.current=el}} autoPlay playsInline muted={muted}/>:<audio ref={el=>{ref.current=el}} autoPlay muted={muted} controls/>
}
export default function TeamCalls({owner,uid}:{owner:string;uid:string}){
 const [contacts,setContacts]=useState<Contact[]>([]),[target,setTarget]=useState(''),[expanded,setExpanded]=useState(false),[call,setCall]=useState<Call|null>(null),[local,setLocal]=useState<MediaStream|null>(null),[remote,setRemote]=useState<MediaStream|null>(null),[state,setState]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[mic,setMic]=useState(true),[cam,setCam]=useState(true),[recent,setRecent]=useState<Call[]>([])
 const current=useRef<Call|null>(null),peer=useRef<RTCPeerConnection|null>(null),media=useRef<MediaStream|null>(null),working=useRef(false),alive=useRef(true),polling=useRef(false),applying=useRef(false),generation=useRef(0),facing=useRef<'user'|'environment'>('user')
 function show(c:Call|null){current.current=c;setCall(c)}
 function clearMedia(){generation.current++;if(peer.current){peer.current.ontrack=null;peer.current.onconnectionstatechange=null;peer.current.close();peer.current=null}media.current?.getTracks().forEach(t=>t.stop());media.current=null;setLocal(null);setRemote(null);setState('');applying.current=false}
 function finish(message?:string){clearMedia();show(null);if(message)setError(message)}
 async function update(id:string,status:Call['status'],answer?:RTCSessionDescriptionInit){const r=await supabase.from('ceiling_calls').update(answer?{status,answer}:{status}).eq('id',id).in('status',['ringing','accepted']).select(fields).maybeSingle();if(r.error)throw r.error;return r.data as Call|null}
 async function makePeer(mode:Call['mode']){
  if(!navigator.mediaDevices?.getUserMedia||typeof RTCPeerConnection==='undefined')throw Error('Цей браузер не підтримує відеодзвінки.')
  const g=generation.current;const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:mode==='video'?{facingMode:'user',width:{ideal:640},height:{ideal:480}}:false})
  if(!alive.current||g!==generation.current){stream.getTracks().forEach(t=>t.stop());throw Error('Виклик скасовано')}
  media.current=stream;setLocal(stream);setMic(true);setCam(mode==='video');facing.current='user'
  const iceServers=await turnServers(owner)
  if(!alive.current||g!==generation.current){stream.getTracks().forEach(t=>t.stop());throw Error('Виклик скасовано')}
  const pc=new RTCPeerConnection({iceServers});peer.current=pc
  stream.getTracks().forEach(t=>pc.addTrack(t,stream));const incoming=new MediaStream()
  pc.ontrack=e=>{if(peer.current!==pc)return;incoming.addTrack(e.track);setRemote(new MediaStream(incoming.getTracks()))}
  pc.onconnectionstatechange=()=>{if(peer.current!==pc)return;const s=pc.connectionState;setState(s==='connected'?'З’єднано':s==='failed'?'Не вдалося з’єднатися. Перевір інтернет та повтори виклик.':s==='disconnected'?'З’єднання перервано…':'З’єднання…')}
  return pc
 }
 async function start(mode:Call['mode']){
  if(working.current||current.current||!target)return;working.current=true;setBusy(true);setError('');setExpanded(true)
  try{const pc=await makePeer(mode);await pc.setLocalDescription(await pc.createOffer());await gathered(pc);if(!alive.current||peer.current!==pc)return;const r=await supabase.from('ceiling_calls').insert({owner_id:owner,callee_id:target,mode,offer:pc.localDescription!.toJSON()}).select(fields).single();if(r.error)throw r.error;if(!alive.current||peer.current!==pc){await update(r.data.id,'ended').catch(()=>{});return}show(r.data as Call);setState('Очікуємо відповіді…')}catch(e){finish(err(e))}finally{working.current=false;setBusy(false)}
 }
 async function accept(){
  const c=current.current;if(!c||c.callee_id!==uid||!c.offer||working.current)return;working.current=true;setBusy(true);setError('')
  try{const pc=await makePeer(c.mode);await pc.setRemoteDescription(c.offer);await pc.setLocalDescription(await pc.createAnswer());await gathered(pc);if(!alive.current||peer.current!==pc)return;const next=await update(c.id,'accepted',pc.localDescription!.toJSON());if(!next||next.status!=='accepted')throw Error('Виклик уже завершився');show(next);setState(pc.connectionState==='connected'?'З’єднано':'З’єднання…')}catch(e){clearMedia();setError(err(e))}finally{working.current=false;setBusy(false)}
 }
 async function end(status:'ended'|'declined'='ended'){
  const c=current.current;clearMedia();show(null);if(c)try{await update(c.id,status)}catch(e){setError(err(e))}
 }
 async function switchCamera(){
  const pc=peer.current,s=media.current;if(!pc||!s||working.current)return;working.current=true;setBusy(true)
  const next=facing.current==='user'?'environment':'user',old=s.getVideoTracks()[0],sender=pc.getSenders().find(x=>x.track?.kind==='video')
  try{old?.stop();const v=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:next}},audio:false});const t=v.getVideoTracks()[0];if(peer.current!==pc||!sender||!t){v.getTracks().forEach(x=>x.stop());return}await sender.replaceTrack(t);if(old)s.removeTrack(old);s.addTrack(t);facing.current=next;t.enabled=cam;setLocal(new MediaStream(s.getTracks()))}catch(e){setError('Не вдалося перемкнути камеру: '+err(e))}finally{working.current=false;setBusy(false)}
 }
 useEffect(()=>{
  alive.current=true;let stopped=false
  async function loadContacts(){if(owner!==uid){setContacts([{id:owner,name:'Адміністратор'}]);setTarget(owner);return}const r=await supabase.from('ceiling_staff').select('worker_id,name').eq('owner_id',owner).eq('active',true);if(stopped||r.error)return;const c=(r.data||[]).map(x=>({id:x.worker_id,name:x.name}));setContacts(c);setTarget(v=>c.some(x=>x.id===v)?v:c[0]?.id||'')}
  async function poll(){
   if(stopped||polling.current||!navigator.onLine)return;polling.current=true
   try{const r=await supabase.from('ceiling_calls').select(fields).eq('owner_id',owner).or('caller_id.eq.'+uid+',callee_id.eq.'+uid).order('created_at',{ascending:false}).limit(20);if(r.error)throw r.error;if(stopped)return;const rows=(r.data||[]) as Call[];setRecent(rows);const c=current.current
    if(c){const next=rows.find(x=>x.id===c.id);if(!next){if(!working.current)finish('Виклик недоступний');return}if(terminal(next.status)){finish(next.status==='declined'?'Виклик відхилено':next.status==='missed'?'Немає відповіді':'Виклик завершено');return}
      if(next.status==='ringing'&&Date.now()-Date.parse(next.created_at)>65000&&!working.current){await update(next.id,'missed').catch(()=>{});finish('Немає відповіді');return}
      if(next.status==='accepted'&&next.caller_id===uid&&next.answer&&peer.current?.signalingState==='have-local-offer'&&!applying.current){applying.current=true;try{await peer.current.setRemoteDescription(next.answer);show(next);setState(peer.current?.connectionState==='connected'?'З’єднано':'З’єднання…')}catch(e){await update(next.id,'ended').catch(()=>{});finish(err(e))}finally{applying.current=false}}
    }else if(!working.current){const incoming=rows.find(x=>x.callee_id===uid&&x.status==='ringing'&&Date.now()-Date.parse(x.created_at)<65000);if(incoming){show(incoming);setError('');setExpanded(true)}}
   }catch(e){if(!stopped)setError('Зв’язок із сервером: '+err(e))}finally{polling.current=false}
  }
  void loadContacts();void poll();const channel=supabase.channel('team-calls-'+owner+'-'+uid).on('postgres_changes',{event:'INSERT',schema:'public',table:'ceiling_calls',filter:'callee_id=eq.'+uid},()=>void poll()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'ceiling_calls',filter:'callee_id=eq.'+uid},()=>void poll()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'ceiling_calls',filter:'caller_id=eq.'+uid},()=>void poll()).subscribe();const timer=setInterval(poll,3000);const roster=setInterval(loadContacts,30000);window.addEventListener('focus',poll);return()=>{stopped=true;alive.current=false;clearInterval(timer);clearInterval(roster);void supabase.removeChannel(channel);window.removeEventListener('focus',poll);const c=current.current;generation.current++;peer.current?.close();media.current?.getTracks().forEach(t=>t.stop());if(c)void update(c.id,'ended').catch(()=>{});current.current=null;peer.current=null;media.current=null}
 },[owner,uid])
 const callerName=(c:Call)=>contacts.find(x=>x.id===(c.caller_id===uid?c.callee_id:c.caller_id))?.name||'Працівник'
 const incoming=call?.callee_id===uid&&call.status==='ringing'&&!local
 useEffect(()=>{if(!incoming)return;try{navigator.vibrate?.([250,150,250])}catch{}},[incoming,call?.id])
 return <div className="team-calls"><button type="button" className="button secondary" onClick={()=>setExpanded(x=>!x)}>📞 Дзвінки</button>{expanded&&!call&&<div className="panel call-picker"><b>Дзвінок команді</b><small>Відео та аудіо · обидва мають відкрити програму.</small><select value={target} disabled={busy} onChange={e=>setTarget(e.target.value)}>{contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><div className="call-actions"><button className="button primary" disabled={busy||!target} onClick={()=>void start('video')}>📹 Відео</button><button className="button secondary" disabled={busy||!target} onClick={()=>void start('audio')}>📞 Аудіо</button></div>{busy&&<small>Підготовка виклику…</small>}{error&&<p role="alert">{error}</p>}<details><summary>Останні виклики</summary>{recent.slice(0,10).map(c=><div key={c.id}>{callerName(c)} · {new Date(c.created_at).toLocaleString('uk-UA')} · {({ringing:'Виклик',accepted:'Прийнято',declined:'Відхилено',ended:'Завершено',missed:'Пропущено'})[c.status]}</div>)}</details></div>}{call&&<div className="call-overlay" role="dialog" aria-label="Дзвінок"><div className="call-screen"><h2>{callerName(call)}</h2><p>{incoming?'Вхідний '+(call.mode==='video'?'відеодзвінок':'аудіодзвінок'):state||'Підключення…'}</p>{error&&<p role="alert">{error}</p>}{incoming?<div className="call-actions"><button className="button primary" disabled={busy} onClick={()=>void accept()}>Прийняти</button><button className="button call-end" disabled={busy} onClick={()=>void end('declined')}>Відхилити</button></div>:<><div className="call-media">{remote&&<Media stream={remote} video={call.mode==='video'}/>} {local&&call.mode==='video'&&<div className="call-self"><Media stream={local} muted/></div>}</div><div className="call-actions">{local&&<button className="button secondary" onClick={()=>{const n=!mic;media.current?.getAudioTracks().forEach(t=>t.enabled=n);setMic(n)}}>{mic?'🎙 Мікрофон':'🔇 Без звуку'}</button>}{local&&call.mode==='video'&&<><button className="button secondary" onClick={()=>{const n=!cam;media.current?.getVideoTracks().forEach(t=>t.enabled=n);setCam(n)}}>{cam?'Камера':'Камера вимкнена'}</button><button className="button secondary" disabled={busy} onClick={()=>void switchCamera()}>🔄 Камера</button></>}<button className="button call-end" disabled={busy} onClick={()=>void end()}>Завершити</button></div></>}</div></div>}</div>
}
