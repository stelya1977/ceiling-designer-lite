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
function useCallRing(ringing:'incoming'|'outgoing'|null,callId?:string){
 const context=useRef<AudioContext|null>(null),active=useRef<'incoming'|'outgoing'|null>(null),notes=useRef<OscillatorNode[]>([])
 function silence(){for(const n of notes.current){try{n.stop()}catch{}}notes.current=[]}
 function melody(){const a=context.current;if(!active.current||!a||a.state!=='running'||document.hidden)return;silence();const start=a.currentTime;if(active.current==='outgoing'){for(const hz of [425,450]){const osc=a.createOscillator(),gain=a.createGain();osc.type='sine';osc.frequency.value=hz;gain.gain.setValueAtTime(0.001,start);gain.gain.exponentialRampToValueAtTime(0.16,start+0.035);gain.gain.setValueAtTime(0.16,start+0.85);gain.gain.exponentialRampToValueAtTime(0.001,start+0.93);osc.connect(gain);gain.connect(a.destination);osc.start(start);osc.stop(start+0.95);notes.current.push(osc)}return}for(const [i,hz] of [659.25,830.61,987.77,830.61,739.99,987.77].entries()){const osc=a.createOscillator(),gain=a.createGain(),t=start+i*0.18;osc.type='sine';osc.frequency.value=hz;gain.gain.setValueAtTime(0.001,t);gain.gain.exponentialRampToValueAtTime(0.23,t+0.025);gain.gain.exponentialRampToValueAtTime(0.001,t+0.17);osc.connect(gain);gain.connect(a.destination);osc.start(t);osc.stop(t+0.18);notes.current.push(osc)}}
 useEffect(()=>{function unlock(){try{const a=context.current??(context.current=new AudioContext());if(a.state!=='running')void a.resume().then(()=>{if(active.current)melody()}).catch(()=>{})}catch{}}window.addEventListener('pointerdown',unlock);window.addEventListener('keydown',unlock);return()=>{window.removeEventListener('pointerdown',unlock);window.removeEventListener('keydown',unlock);silence();void context.current?.close().catch(()=>{});context.current=null}},[])
 useEffect(()=>{active.current=ringing;if(!ringing)return;const tick=()=>{melody();if(ringing==='incoming'&&!document.hidden)try{navigator.vibrate?.([300,200,300])}catch{}};tick();const timer=setInterval(tick,ringing==='outgoing'?4000:3000);return()=>{active.current=null;clearInterval(timer);silence();if(ringing==='incoming')try{navigator.vibrate?.(0)}catch{}}},[ringing,callId])
}
function dismissCallNotification(id:string){void navigator.serviceWorker?.getRegistration().then(async reg=>{for(const n of await reg?.getNotifications({tag:'nsk-call-'+id})??[])n.close()}).catch(()=>{})}
function CallIcon({kind}:{kind:'mic'|'micOff'|'camera'|'cameraOff'|'flip'|'end'|'answer'}){
 return <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kind==='mic'||kind==='micOff'?<><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/>{kind==='micOff'&&<path d="M3 3l18 18"/>}</>:kind==='camera'||kind==='cameraOff'?<><rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-4v12l-6-4"/>{kind==='cameraOff'&&<path d="M2 2l20 20"/>}</>:kind==='flip'?<><rect x="3" y="6" width="18" height="15" rx="3"/><path d="m8 6 2-3h4l2 3M8 13a4 4 0 0 1 7-2l1 1m0-3v3h-3M16 15a4 4 0 0 1-7 2l-1-1m0 3v-3h3"/></>:<g transform={kind==='end'?'rotate(135 12 12)':undefined}><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.8 3.4a2 2 0 0 1-.6 2.1L8 10.5a16 16 0 0 0 5.5 5.5l1.3-1.3a2 2 0 0 1 2.1-.6l3.4.8a2 2 0 0 1 1.7 2z"/></g>}</svg>
}
function Media({stream,muted=false,video=true}:{stream:MediaStream|null;muted?:boolean;video?:boolean}){
 const ref=useRef<HTMLMediaElement|null>(null)
 useEffect(()=>{const el=ref.current;if(!el)return;el.srcObject=stream;if(stream)void el.play().catch(()=>{});return()=>{el.srcObject=null}},[stream,video])
 return video?<video ref={el=>{ref.current=el}} autoPlay playsInline muted={muted}/>:<audio ref={el=>{ref.current=el}} autoPlay muted={muted} controls/>
}
export default function TeamCalls({owner,uid,toggleRequest,hideToggle=false}:{owner:string;uid:string;toggleRequest?:number;hideToggle?:boolean}){
 const [contacts,setContacts]=useState<Contact[]>([]),[target,setTarget]=useState(''),[expanded,setExpanded]=useState(false),[call,setCall]=useState<Call|null>(null),[local,setLocal]=useState<MediaStream|null>(null),[remote,setRemote]=useState<MediaStream|null>(null),[state,setState]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[mic,setMic]=useState(true),[cam,setCam]=useState(true),[recent,setRecent]=useState<Call[]>([])
 const current=useRef<Call|null>(null),peer=useRef<RTCPeerConnection|null>(null),media=useRef<MediaStream|null>(null),working=useRef(false),alive=useRef(true),polling=useRef(false),applying=useRef(false),generation=useRef(0),facing=useRef<'user'|'environment'>('user')
 function show(c:Call|null){current.current=c;setCall(c)}
 function clearMedia(){generation.current++;if(peer.current){peer.current.ontrack=null;peer.current.onconnectionstatechange=null;peer.current.close();peer.current=null}media.current?.getTracks().forEach(t=>t.stop());media.current=null;setLocal(null);setRemote(null);setState('');applying.current=false}
 function finish(message?:string){if(current.current)dismissCallNotification(current.current.id);clearMedia();show(null);if(message)setError(message)}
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
  const c=current.current;if(!c||c.callee_id!==uid||!c.offer||working.current)return;dismissCallNotification(c.id);working.current=true;setBusy(true);setError('')
  try{const pc=await makePeer(c.mode);await pc.setRemoteDescription(c.offer);await pc.setLocalDescription(await pc.createAnswer());await gathered(pc);if(!alive.current||peer.current!==pc)return;const next=await update(c.id,'accepted',pc.localDescription!.toJSON());if(!next||next.status!=='accepted')throw Error('Виклик уже завершився');show(next);setState(pc.connectionState==='connected'?'З’єднано':'З’єднання…')}catch(e){clearMedia();setError(err(e))}finally{working.current=false;setBusy(false)}
 }
 async function end(status:'ended'|'declined'='ended'){
  const c=current.current;if(c)dismissCallNotification(c.id);clearMedia();show(null);if(c)try{await update(c.id,status)}catch(e){setError(err(e))}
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
 useEffect(()=>{if(toggleRequest)setExpanded(v=>!v)},[toggleRequest])
 const callerName=(c:Call)=>contacts.find(x=>x.id===(c.caller_id===uid?c.callee_id:c.caller_id))?.name||'Працівник'
 const incoming=call?.callee_id===uid&&call.status==='ringing'&&!local
 const outgoing=call?.caller_id===uid&&call.status==='ringing'
 useCallRing(incoming&&!busy?'incoming':outgoing?'outgoing':null,call?.id)
 useEffect(()=>{function open(){setExpanded(true)}if(new URLSearchParams(location.search).get('calls')==='1')open();function message(e:MessageEvent){if(e.data?.type==='CEILING_OPEN_CALLS')open()}navigator.serviceWorker?.addEventListener('message',message);return()=>navigator.serviceWorker?.removeEventListener('message',message)},[])
 return <div className="team-calls">{!hideToggle&&<button type="button" className="button secondary" onClick={()=>setExpanded(x=>!x)}>📞 Дзвінки</button>}{expanded&&!call&&<div className="panel call-picker"><b>Дзвінок команді</b><small>Відео та аудіо · для відповіді відкрий програму. PUSH потребує дозволу на сповіщення.</small><select value={target} disabled={busy} onChange={e=>setTarget(e.target.value)}>{contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select><div className="call-actions"><button className="button primary" disabled={busy||!target} onClick={()=>void start('video')}>📹 Відео</button><button className="button secondary" disabled={busy||!target} onClick={()=>void start('audio')}>📞 Аудіо</button></div>{busy&&<small>Підготовка виклику…</small>}{error&&<p role="alert">{error}</p>}<details><summary>Останні виклики</summary>{recent.slice(0,10).map(c=><div key={c.id}>{callerName(c)} · {new Date(c.created_at).toLocaleString('uk-UA')} · {({ringing:'Виклик',accepted:'Прийнято',declined:'Відхилено',ended:'Завершено',missed:'Пропущено'})[c.status]}</div>)}</details></div>}{call&&<div className="call-overlay" role="dialog" aria-label="Дзвінок"><div className={"call-screen"+(call.mode==='video'&&!incoming?' call-video-screen':'')}><h2>{callerName(call)}</h2><p>{incoming?'Вхідний '+(call.mode==='video'?'відеодзвінок':'аудіодзвінок'):state||'Підключення…'}</p>{error&&<p role="alert">{error}</p>}{incoming?<div className="call-actions"><button className="call-round call-answer" title="Прийняти" aria-label="Прийняти виклик" disabled={busy} onClick={()=>void accept()}><CallIcon kind="answer"/></button><button className="call-round call-end" title="Відхилити" aria-label="Відхилити виклик" disabled={busy} onClick={()=>void end('declined')}><CallIcon kind="end"/></button></div>:<><div className={"call-media"+(call.mode==='video'?' call-video-media':'')}>{call.mode==='video'?<>{remote?<Media stream={remote}/>:local&&cam?<Media stream={local} muted/>:<div className="call-video-placeholder">Камера вимкнена</div>}{remote&&local&&<div className="call-self">{cam?<Media stream={local} muted/>:<span>Камера вимкнена</span>}</div>}</>:remote&&<Media stream={remote} video={false}/>}</div><div className="call-actions">{local&&<button className={"call-round"+(!mic?" call-muted":"")} title={mic?'Вимкнути мікрофон':'Увімкнути мікрофон'} aria-label={mic?'Вимкнути мікрофон':'Увімкнути мікрофон'} aria-pressed={!mic} onClick={()=>{const n=!mic;media.current?.getAudioTracks().forEach(t=>t.enabled=n);setMic(n)}}><CallIcon kind={mic?'mic':'micOff'}/></button>}{local&&call.mode==='video'&&<><button className={"call-round"+(!cam?" call-muted":"")} title={cam?'Вимкнути камеру':'Увімкнути камеру'} aria-label={cam?'Вимкнути камеру':'Увімкнути камеру'} aria-pressed={!cam} onClick={()=>{const n=!cam;media.current?.getVideoTracks().forEach(t=>t.enabled=n);setCam(n)}}><CallIcon kind={cam?'camera':'cameraOff'}/></button><button className="call-round" title="Перемкнути камеру" aria-label="Перемкнути камеру" disabled={busy} onClick={()=>void switchCamera()}><CallIcon kind="flip"/></button></>}<button className="call-round call-end" title="Завершити виклик" aria-label="Завершити виклик" onClick={()=>void end()}><CallIcon kind="end"/></button></div></>}</div></div>}</div>
}
