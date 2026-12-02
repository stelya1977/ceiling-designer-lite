import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react'
import {supabase} from './cloud'
import './teamChat.css'
type Message={id:string;owner_id:string;sender_id:string;sender_name:string;created_at:string;body:string;reply_to:string|null;pinned:boolean;has_photo?:boolean;video_path?:string|null}
type Read={message_id:string;reader_id:string;reader_name:string;read_at:string}
const err=(e:unknown)=>e instanceof Error?e.message:typeof e==='object'&&e&&'message' in e?String(e.message):String(e)
const time=(s:string)=>new Date(s).toLocaleString('uk-UA',{timeZone:'Europe/Kyiv',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})
const pageSize=40
// Only the authenticated worker's own active membership determines the team.
export function useChatOwner(uid?:string){
 const [owner,setOwner]=useState<string>()
 useEffect(()=>{let live=true;setOwner(undefined);if(!uid)return;const load=async()=>{const r=await supabase.from('ceiling_staff').select('owner_id').eq('worker_id',uid).eq('active',true).maybeSingle();if(live)setOwner(r.error?undefined:r.data?.owner_id)};void load();const timer=setInterval(load,30000);window.addEventListener('online',load);return()=>{live=false;clearInterval(timer);window.removeEventListener('online',load)}},[uid])
 return owner
}
export function useChatUnread(owner?:string,uid?:string){
 const [unread,setUnread]=useState(0)
 const refresh=useCallback(async()=>{if(!owner||!uid||!navigator.onLine){setUnread(0);return}const r=await supabase.rpc('ceiling_chat_unread',{p_owner:owner});if(!r.error)setUnread(Number(r.data)||0)},[owner,uid])
 useEffect(()=>{setUnread(0);if(!owner||!uid)return;void refresh();const ch=supabase.channel('chat-count-'+owner+'-'+uid).on('postgres_changes',{event:'INSERT',schema:'public',table:'ceiling_chat_messages',filter:'owner_id=eq.'+owner},()=>void refresh()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'ceiling_chat_messages',filter:'owner_id=eq.'+owner},()=>void refresh()).on('postgres_changes',{event:'INSERT',schema:'public',table:'ceiling_chat_reads',filter:'owner_id=eq.'+owner},()=>void refresh()).subscribe();const timer=setInterval(refresh,15000);window.addEventListener('focus',refresh);window.addEventListener('online',refresh);return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);void supabase.removeChannel(ch)}},[refresh,owner,uid])
 return {unread,refresh}
}
const messageFields='id,owner_id,sender_id,sender_name,created_at,body,reply_to,pinned,has_photo,video_path'
function Photo({owner,id}:{owner:string;id:string}){
 const [src,setSrc]=useState(''),[error,setError]=useState('')
 useEffect(()=>{let live=true;setSrc('');setError('');void (async()=>{const r=await supabase.from('ceiling_chat_messages').select('photo').eq('owner_id',owner).eq('id',id).single();if(live){if(r.error)setError('Фото недоступне');else if(typeof r.data.photo==='string'&&r.data.photo.startsWith('data:image/jpeg;base64,'))setSrc(r.data.photo)}})();return()=>{live=false}},[owner,id])
 return src?<img className="team-chat-photo" src={src} alt="Фото з чату" loading="lazy"/>:<small className="muted">{error||'Завантаження фото…'}</small>
}
const videoBucket='ceiling-chat-videos'
const maxVideoBytes=30*1024*1024
const videoTypes:Record<string,string>={mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm','3gp':'video/3gpp',m4v:'video/x-m4v'}
function videoFormat(file:File){const ext=file.name.split('.').pop()?.toLowerCase()||'';const fallback=Object.entries(videoTypes).find(([,mime])=>mime===file.type)?.[0];const chosen=videoTypes[ext]?ext:fallback;if(!chosen||(!file.type.startsWith('video/')&&file.type!==''&&file.type!=='application/octet-stream'))throw Error('Підтримуються MP4, MOV, WebM, 3GP та M4V.');if(!file.size||file.size>maxVideoBytes)throw Error('Відео має бути до 30 МБ. Скороти ролик або зменш якість.');return {ext:chosen,mime:videoTypes[chosen]}}
function messagePreview(m:Message){return m.body||(m.video_path?'🎬 Відео':'Фото')}
function Video({path}:{path:string}){
 const [src,setSrc]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 async function open(){setBusy(true);setError('');setSrc('');try{const r=await supabase.storage.from(videoBucket).createSignedUrl(path,300);if(r.error)throw r.error;if(!r.data?.signedUrl)throw Error('Відео недоступне');setSrc(r.data.signedUrl)}catch(e){setError(err(e))}finally{setBusy(false)}}
 return <div className="team-chat-video">{src?<><video controls playsInline preload="metadata" src={src} onError={()=>setError('Не вдалося відтворити відео. Спробуй відкрити знову або відкрити файл.')}/>{error&&<small role="alert">{error}</small>}<div className="team-chat-actions"><button type="button" onClick={()=>void open()}>Відкрити знову</button><a href={src} target="_blank" rel="noreferrer">Відкрити файл</a></div></>:<><button className="button secondary" type="button" disabled={busy} onClick={()=>void open()}>{busy?'Завантаження…':'▶ Переглянути відео'}</button>{error&&<small role="alert">{error}</small>}</>}</div>
}
async function preparePhoto(file:File):Promise<string>{
 if(!file.type.startsWith('image/')||file.size>15*1024*1024)throw Error('Обери фото до 15 МБ.')
 const url=URL.createObjectURL(file)
 try{const image=new Image();image.src=url;await image.decode();const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)throw Error('Не вдалося підготувати фото.')
 let scale=Math.min(1,1200/Math.max(image.width,image.height));for(let attempt=0;attempt<8;attempt++){canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);const data=canvas.toDataURL('image/jpeg',0.75);if(data.length<=340000)return data;scale*=0.75}throw Error('Фото завелике. Обери менше.')
 }finally{URL.revokeObjectURL(url)}
}
export default function TeamChat({owner,uid,onRead}:{owner:string;uid:string;onRead:()=>void}){
 const [rows,setRows]=useState<Message[]>([]),[pinned,setPinned]=useState<Message[]>([]),[reads,setReads]=useState<Read[]>([]),[body,setBody]=useState(''),[photo,setPhoto]=useState(''),[video,setVideo]=useState<File|null>(null),[uploading,setUploading]=useState(false),[reply,setReply]=useState<Message|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[limit,setLimit]=useState(pageSize),[online,setOnline]=useState(navigator.onLine),[loaded,setLoaded]=useState(false)
 const end=useRef<HTMLDivElement>(null),list=useRef<HTMLDivElement>(null),serial=useRef(0),stick=useRef(true),visible=useRef(true),file=useRef<HTMLInputElement>(null),videoFile=useRef<HTMLInputElement>(null),videoCamera=useRef<HTMLInputElement>(null),sendLock=useRef(false)
 const refresh=useCallback(async()=>{
  const seq=++serial.current;if(!navigator.onLine){setOnline(false);return}
  setOnline(true)
  try{
   const [m,p]=await Promise.all([supabase.from('ceiling_chat_messages').select(messageFields).eq('owner_id',owner).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(limit),supabase.from('ceiling_chat_messages').select(messageFields).eq('owner_id',owner).eq('pinned',true).order('created_at',{ascending:false}).limit(30)])
   if(m.error)throw m.error;if(p.error)throw p.error;if(!visible.current||seq!==serial.current)return
   const messages=(m.data||[]) as unknown as Message[],pins=(p.data||[]) as unknown as Message[]
   setRows(messages.reverse());setPinned(pins);setLoaded(true);setError('')
   const ids=messages.map(v=>v.id)
   if(document.visibilityState==='visible'&&ids.length){const mark=await supabase.rpc('ceiling_chat_mark',{p_owner:owner,p_ids:ids});if(mark.error)throw mark.error;onRead()}
   if(ids.length){const r=await supabase.from('ceiling_chat_reads').select('message_id,reader_id,reader_name,read_at').eq('owner_id',owner).in('message_id',ids).order('read_at');if(r.error)throw r.error;if(visible.current&&seq===serial.current)setReads((r.data||[]) as Read[])}else setReads([])
  }catch(e){if(visible.current&&seq===serial.current)setError(err(e))}
 },[owner,limit,onRead])
 useEffect(()=>{visible.current=true;void refresh();const ch=supabase.channel('chat-panel-'+owner+'-'+uid).on('postgres_changes',{event:'INSERT',schema:'public',table:'ceiling_chat_messages',filter:'owner_id=eq.'+owner},()=>void refresh()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'ceiling_chat_messages',filter:'owner_id=eq.'+owner},()=>void refresh()).on('postgres_changes',{event:'INSERT',schema:'public',table:'ceiling_chat_reads',filter:'owner_id=eq.'+owner},()=>void refresh()).subscribe();const timer=setInterval(refresh,12000);const offline=()=>{setOnline(false);setRows([]);setPinned([]);setReads([])};document.addEventListener('visibilitychange',refresh);window.addEventListener('online',refresh);window.addEventListener('offline',offline);return()=>{visible.current=false;++serial.current;clearInterval(timer);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh);window.removeEventListener('offline',offline);void supabase.removeChannel(ch)}},[refresh,owner,uid])
 useEffect(()=>{if(stick.current&&list.current)list.current.scrollTop=list.current.scrollHeight},[rows.length])
 async function send(e:FormEvent){
  e.preventDefault();if(sendLock.current||busy||!online||(!body.trim()&&!photo&&!video))return;sendLock.current=true;setBusy(true);setError('');let path:string|null=null;let posted=false
  try{
   if(video){const f=videoFormat(video);path=owner+'/'+uid+'/'+crypto.randomUUID()+'.'+f.ext;setUploading(true);const r=await supabase.storage.from(videoBucket).upload(path,video,{contentType:f.mime,upsert:false,cacheControl:'0'});if(r.error)throw r.error}
   const r=await supabase.from('ceiling_chat_messages').insert({owner_id:owner,body:body.trim(),photo:photo||null,reply_to:reply?.id||null,video_path:path});if(r.error)throw r.error;posted=true
   setBody('');setPhoto('');setVideo(null);setReply(null);stick.current=true;await refresh()
  }catch(e){
   if(path&&!posted){try{const check=await supabase.from('ceiling_chat_messages').select('id').eq('owner_id',owner).eq('video_path',path).maybeSingle();if(!check.error&&check.data){posted=true;setBody('');setPhoto('');setVideo(null);setReply(null);stick.current=true;await refresh()}else if(!check.error){await supabase.storage.from(videoBucket).remove([path])}}catch{/* Preserve uncertain uploads; never delete a confirmed message. */}}
   if(!posted)setError(err(e))
  }finally{sendLock.current=false;setUploading(false);setBusy(false)}
 }
 function selectVideo(f?:File){if(!f||busy)return;try{videoFormat(f);setVideo(f);setPhoto('');setError('')}catch(e){setError(err(e))}}
 async function moderate(m:Message,remove=false){if(uid!==owner||busy||!online)return;if(remove&&!confirm('Видалити повідомлення для всієї команди?'))return;setBusy(true);try{if(remove&&m.video_path){const deleted=await supabase.storage.from(videoBucket).remove([m.video_path]);if(deleted.error)throw deleted.error}const q=supabase.from('ceiling_chat_messages');const r=await (remove?q.delete():q.update({pinned:!m.pinned})).eq('owner_id',owner).eq('id',m.id);if(r.error)throw r.error;await refresh()}catch(e){setError(err(e))}finally{setBusy(false)}}
 return <section className="panel team-chat"><header><h2>💬 Чат команди</h2><small className="muted">Власник та активні монтажники · {online?'онлайн':'офлайн'}</small></header>{error&&<p role="alert" className="team-chat-error">{error}</p>}{pinned.length>0&&<div className="team-chat-pins"><b>📌 Закріплено</b>{pinned.map(m=><div key={m.id}><span>{m.sender_name}: {messagePreview(m)}</span>{uid===owner&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void moderate(m)}>Відкріпити</button>}</div>)}</div>}
 <div className="team-chat-list" ref={list} onScroll={()=>{const n=list.current;if(n)stick.current=n.scrollHeight-n.scrollTop-n.clientHeight<80}}>{rows.length>=limit&&limit<800&&<button className="button secondary" onClick={()=>{stick.current=false;setLimit(n=>Math.min(n+pageSize,800))}}>Старіші повідомлення</button>}{!rows.length&&<p className="muted">{!online?'Потрібен інтернет.':loaded?'Поки немає повідомлень. Напиши першим.':'Завантаження…'}</p>}{rows.map(m=>{const quoted=rows.find(x=>x.id===m.reply_to)||pinned.find(x=>x.id===m.reply_to),seen=reads.filter(r=>r.message_id===m.id);return <article key={m.id} className={'team-chat-message'+(m.sender_id===uid?' own':'')}><div className="team-chat-meta"><b>{m.sender_name}</b><small>{time(m.created_at)}{m.pinned?' · 📌':''}</small></div>{m.reply_to&&<div className="team-chat-quote">{quoted?quoted.sender_name+': '+messagePreview(quoted).slice(0,180):'Відповідь на раніше надіслане повідомлення'}</div>}{m.body&&<div className="team-chat-body">{m.body}</div>}{m.has_photo&&<Photo owner={owner} id={m.id}/>} {m.video_path&&<Video path={m.video_path}/>}<div className="team-chat-actions"><button type="button" onClick={()=>setReply(m)}>Відповісти</button>{uid===owner&&<><button type="button" disabled={busy} onClick={()=>void moderate(m)}>{m.pinned?'Відкріпити':'Закріпити'}</button><button type="button" disabled={busy} onClick={()=>void moderate(m,true)}>Видалити</button></>}</div><details><summary>Прочитали: {seen.length}</summary>{seen.map(r=><small key={r.reader_id} style={{display:'block'}}>{r.reader_name} · {time(r.read_at)}</small>)}</details></article>})}<div ref={end}/></div>
 <form className="team-chat-compose" onSubmit={send}>{reply&&<div className="team-chat-quote">Відповідь: {reply.sender_name} · {messagePreview(reply).slice(0,100)} <button type="button" onClick={()=>setReply(null)}>×</button></div>}{photo&&<div><img className="team-chat-preview" src={photo} alt="Вибране фото"/><button type="button" disabled={busy} onClick={()=>setPhoto('')}>Прибрати фото</button></div>}{video&&<div className="team-chat-video-draft"><span>🎬 {video.name} · {(video.size/1048576).toFixed(1)} МБ</span><button type="button" disabled={busy} onClick={()=>setVideo(null)}>Прибрати відео</button></div>}{uploading&&<div role="status" className="team-chat-upload"><progress/><span>Завантаження відео… Не закривай чат.</span></div>}<textarea disabled={busy} rows={2} maxLength={4000} placeholder="Написати повідомлення…" value={body} onChange={e=>setBody(e.target.value)}/><div className="team-chat-actions"><input hidden type="file" accept="image/*" ref={file} onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);try{setPhoto(await preparePhoto(f));setVideo(null);setError('')}catch(e){setError(err(e))}finally{setBusy(false)}}}/><button type="button" className="button secondary" disabled={busy||!online} onClick={()=>file.current?.click()}>📎 Фото</button><input hidden type="file" accept="video/*,.mp4,.mov,.webm,.3gp,.m4v" ref={videoFile} onChange={e=>{selectVideo(e.target.files?.[0]);e.target.value=''}}/><input hidden type="file" accept="video/*" capture="environment" ref={videoCamera} onChange={e=>{selectVideo(e.target.files?.[0]);e.target.value=''}}/><button type="button" className="button secondary" disabled={busy||!online} onClick={()=>videoFile.current?.click()}>🎬 Відео</button><button type="button" className="button secondary" disabled={busy||!online} onClick={()=>videoCamera.current?.click()}>📹 Зняти відео</button><button type="submit" className="button primary" disabled={busy||!online||(!body.trim()&&!photo&&!video)}>{uploading?'Завантаження…':'Надіслати'}</button></div></form></section>
}

export function ChatUnreadBadge({count}:{count:number}){return count>0?<span className="chat-unread-badge" aria-label={'Непрочитані повідомлення: '+count}>{count>99?'99+':count}</span>:null}
