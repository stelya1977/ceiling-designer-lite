import {useEffect,useRef,useState} from 'react'

export function holidayForDate(date:Date){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date)
 const get=(type:string)=>Number(parts.find(p=>p.type===type)?.value)
 const month=get('month'),day=get('day'),year=get('year')
 return {snow:month===12||month===1||month===2,key:year+'-'+month+'-'+day,
  greeting:month===12&&day===25?'З Різдвом Христовим!':month===12&&day===31?'З прийдешнім Новим роком!':month===1&&day===1?'З Новим роком!':'',
  music:month===1&&day===1,year:month===12?year+1:year}
}
function readDisabled(){try{return localStorage.getItem('ceiling-holiday-disabled')==='1'}catch{return false}}
function readMusicDisabled(){try{return localStorage.getItem('ceiling-holiday-music-off')==='1'}catch{return false}}
// Keep a user-selected, authorised audio file on this device, not in the company database.
function audioDb():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const r=indexedDB.open('ceiling-holiday-audio',1);r.onupgradeneeded=()=>r.result.createObjectStore('audio');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function audioFile(file?:File|null):Promise<File|null>{
 const db=await audioDb()
 try{return await new Promise<File|null>((resolve,reject)=>{const tx=db.transaction('audio',file===undefined?'readonly':'readwrite'),store=tx.objectStore('audio');const r=file===undefined?store.get('new-year'):file===null?store.delete('new-year'):store.put(file,'new-year');tx.oncomplete=()=>resolve(file===undefined?(r.result||null):file);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}
}
// Original short bell melody, synthesized offline; not the ABBA recording.
function festiveChime():Blob{
 const notes=[72,76,79,81,79,74,77,81,84,83,79,76,74,72,76,79,84]
 const rate=22050,step=.42,seconds=notes.length*step+1.4,n=Math.ceil(rate*seconds)
 const bytes=new ArrayBuffer(44+n*2),v=new DataView(bytes),s=new Float32Array(n)
 const str=(at:number,t:string)=>{for(let i=0;i<t.length;i++)v.setUint8(at+i,t.charCodeAt(i))}
 str(0,'RIFF');v.setUint32(4,36+n*2,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,n*2,true)
 notes.forEach((note,i)=>{const hz=440*2**((note-69)/12),start=Math.round(i*step*rate);for(let j=0;j<Math.min(n-start,Math.floor(rate*1.4));j++){const t=j/rate,a=Math.min(1,t/.012)*Math.exp(-t*4.2);s[start+j]+=.25*a*(Math.sin(2*Math.PI*hz*t)+.28*Math.sin(2*Math.PI*hz*2.01*t)+.12*Math.sin(2*Math.PI*hz*3.99*t))}})
 for(let i=0;i<n;i++)v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,s[i]))*32767),true)
 return new Blob([bytes],{type:'audio/wav'})
}
const flakes=Array.from({length:22},(_,i)=>({left:(i*37.1+3)%100,delay:-(i*1.73)%16,duration:10+(i*7%11),size:11+i*13%13,opacity:.18+(i%5)*.08}))
export default function HolidayEffects({owner=false}:{owner?:boolean}){
 const [date,setDate]=useState(()=>holidayForDate(new Date()))
 const [disabled,setDisabled]=useState(readDisabled)
 const [musicOff,setMusicOff]=useState(readMusicDisabled)
 const [dismissed,setDismissed]=useState('')
 const [musicDismissed,setMusicDismissed]=useState('')
 const [file,setFile]=useState<File|null>(null)
 const [ready,setReady]=useState(false)
 const [settings,setSettings]=useState(false)
 const [playing,setPlaying]=useState(false)
 const [audioMessage,setAudioMessage]=useState('')
 const audioRef=useRef<HTMLAudioElement|null>(null)
 const fileRef=useRef<HTMLInputElement|null>(null)
 useEffect(()=>{if(!owner){setFile(null);setReady(true);return}let active=true;audioFile().then(f=>{if(active)setFile(f)}).catch(()=>{}).finally(()=>{if(active)setReady(true)});return()=>{active=false}},[owner])
 const allowMusic=date.music&&!disabled&&!musicOff&&musicDismissed!==date.key&&ready
 useEffect(()=>{
  if(!allowMusic){setPlaying(false);return}
  const url=URL.createObjectURL(file||festiveChime()),audio=new Audio(url)
  audio.volume=.35;audio.preload='auto';audioRef.current=audio
  const play=()=>{void audio.play().catch(()=>{if(audioRef.current===audio)setAudioMessage('Натисни ▶, щоб увімкнути музику.')})}
  audio.onplay=()=>{setPlaying(true);setAudioMessage('')}
  audio.onpause=()=>setPlaying(false);audio.onended=()=>setPlaying(false)
  audio.onerror=()=>{setPlaying(false);setAudioMessage('Не вдалося відтворити аудіо. Обери інший файл.')}
  play()
  return()=>{audio.onplay=null;audio.onpause=null;audio.onended=null;audio.onerror=null;audio.pause();audioRef.current=null;URL.revokeObjectURL(url)}
 },[allowMusic,file,date.key])
 function playMusic(){const a=audioRef.current;if(!a)return;if(a.paused){if(a.ended)a.currentTime=0;void a.play().catch(()=>setAudioMessage('Не вдалося запустити звук.'))}else a.pause()}
 async function chooseAudio(f:File|null){
  if(f&&(f.size>30*1024*1024||(!f.type.startsWith('audio/')&&!/\\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(f.name)))){setAudioMessage('Обери аудіофайл до 30 МБ.');return}
  try{await audioFile(f);setFile(f);setAudioMessage(f?'Файл збережено на цьому пристрої.':'Відновлено стандартну мелодію.')}catch{setAudioMessage('Не вдалося зберегти аудіофайл на пристрої.')}
 }
 useEffect(()=>{const tick=()=>setDate(holidayForDate(new Date()));const id=window.setInterval(tick,30000);window.addEventListener('focus',tick);document.addEventListener('visibilitychange',tick);return()=>{window.clearInterval(id);window.removeEventListener('focus',tick);document.removeEventListener('visibilitychange',tick)}},[])
 useEffect(()=>{if(!date.greeting||date.music)return;const id=window.setTimeout(()=>setDismissed(date.key),14000);return()=>window.clearTimeout(id)},[date.key,date.greeting,date.music])
 function toggle(){const next=!disabled;setDisabled(next);try{localStorage.setItem('ceiling-holiday-disabled',next?'1':'0')}catch{}}
 function toggleMusic(){const next=!musicOff;setMusicOff(next);if(!next)setMusicDismissed('');try{localStorage.setItem('ceiling-holiday-music-off',next?'1':'0')}catch{}}
 if(!date.snow)return null
 const showGreeting=!disabled&&!!date.greeting&&dismissed!==date.key
 const showMusic=!disabled&&date.music&&!musicOff&&musicDismissed!==date.key
 return <>
  <style>{`
  .nsk-holiday-snow{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:30}
  .nsk-holiday-flake{position:absolute;top:-32px;color:#dcefff;line-height:1;text-shadow:0 0 5px #8ac5ff;animation:nsk-flake-fall linear infinite;will-change:transform}
  @keyframes nsk-flake-fall{0%{transform:translate3d(-10px,0,0) rotate(0)}50%{transform:translate3d(15px,55vh,0) rotate(130deg)}100%{transform:translate3d(-8px,110vh,0) rotate(260deg)}}
  .nsk-holiday-greeting{position:fixed;z-index:1100;top:calc(env(safe-area-inset-top,0px) + 12px);left:50%;transform:translateX(-50%);width:min(420px,calc(100vw - 24px));box-sizing:border-box;padding:16px 16px 12px;border:1px solid #e7b640;border-radius:18px;background:linear-gradient(145deg,#152b40,#101c2d);color:#fff;box-shadow:0 10px 35px #0007;text-align:center;animation:nsk-greet-in .65s ease-out}
  .nsk-holiday-greeting h2{color:#ffdb77;margin:8px 0;font-size:clamp(20px,5vw,29px);line-height:1.2}
  .nsk-holiday-greeting p{font-size:13px;color:#d6e5f2;margin:8px 0}
  .nsk-holiday-greeting button,.nsk-holiday-toggle{font:inherit;cursor:pointer;border:1px solid #658096;background:#243c50;color:#fff;border-radius:10px;padding:8px 12px}
  .nsk-holiday-toggle{position:fixed;right:8px;bottom:calc(env(safe-area-inset-bottom,0px) + 8px);z-index:1100;padding:5px 8px;font-size:12px;opacity:.85}
  .nsk-holiday-greeting .nsk-holiday-close{position:absolute;right:8px;top:8px;padding:4px 9px}
  .nsk-holiday-actions{position:fixed;right:8px;bottom:calc(env(safe-area-inset-bottom,0px) + 8px);display:flex;gap:5px;z-index:1100}\n  .nsk-holiday-actions .nsk-holiday-toggle{position:static}\n  .nsk-holiday-greeting .nsk-holiday-controls{display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:10px}
  @keyframes nsk-greet-in{from{opacity:0;transform:translate(-50%,-15px) scale(.96)}to{opacity:1;transform:translate(-50%,0) scale(1)}}
  @media(prefers-reduced-motion:reduce){.nsk-holiday-snow{display:none}.nsk-holiday-greeting{animation:none}}
  @media print{.nsk-holiday-snow,.nsk-holiday-greeting,.nsk-holiday-actions{display:none!important}}
  `}</style>
  {!disabled&&<div className="nsk-holiday-snow" aria-hidden="true">{flakes.map((f,i)=><span key={i} className="nsk-holiday-flake" style={{left:f.left+'%',fontSize:f.size,opacity:f.opacity,animationDuration:f.duration+'s',animationDelay:f.delay+'s'}}>❄</span>)}</div>}
  <div className="nsk-holiday-actions">{owner&&<button className="nsk-holiday-toggle" onClick={()=>setSettings(v=>!v)} aria-label="Святкова музика">♫ Музика</button>}<button className="nsk-holiday-toggle" onClick={toggle} aria-label={disabled?'Увімкнути святкові ефекти':'Вимкнути святкові ефекти'}>{disabled?'❄ Увімкнути':'❄ Вимкнути'}</button></div>
  {(showGreeting||(owner&&settings))&&<aside className="nsk-holiday-greeting" aria-label="Святкове привітання">
   <button className="nsk-holiday-close" aria-label="Закрити привітання і музику" onClick={()=>{setDismissed(date.key);setSettings(false)}}>×</button>
   <div aria-hidden="true" style={{fontSize:25,letterSpacing:8}}>{date.music?'✨🎄✨':'❄ ⭐ ❄'}</div>
   <h2>{showGreeting?date.greeting:'Святкова музика'}</h2>
   {date.music&&<div style={{fontSize:30,fontWeight:800,color:'#ffdb77'}}>{date.year}</div>}
   <p>Миру, здоров’я та добробуту!<br/>CEILING DESIGNER PRO · НСК</p>
   {showMusic&&<div className="nsk-holiday-controls"><button onClick={playMusic}>{playing?'⏸ Пауза':'▶ Музика'}</button><button onClick={toggleMusic}>Вимкнути звук</button></div>}
   {owner&&settings&&<><p>{file?file.name:'Стандартна святкова мелодія'}</p><input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg" style={{display:'none'}} onChange={e=>{const f=e.currentTarget.files?.[0];if(f)void chooseAudio(f);e.currentTarget.value=''}}/><div className="nsk-holiday-controls"><button onClick={()=>fileRef.current?.click()}>Обрати аудіофайл</button>{file&&<button onClick={()=>void chooseAudio(null)}>Стандартна мелодія</button>}<button onClick={toggleMusic}>{musicOff?'Увімкнути звук':'Вимкнути звук'}</button></div><p>Аудіофайл залишається на цьому пристрої. Музика запускається 1 січня.</p></>}
   {audioMessage&&(showMusic||settings)&&<p role="status">{audioMessage}</p>}
  </aside>}
 </>
}
