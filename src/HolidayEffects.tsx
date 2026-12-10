import {useEffect,useState} from 'react'

export function holidayForDate(date:Date){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date)
 const get=(type:string)=>Number(parts.find(p=>p.type===type)?.value)
 const month=get('month'),day=get('day'),year=get('year')
 return {snow:month===12||(month===1&&day<=7),key:year+'-'+month+'-'+day,
  greeting:month===12&&day===25?'З Різдвом Христовим!':month===12&&day===31?'З прийдешнім Новим роком!':month===1&&day===1?'З Новим роком!':'',
  music:month===1&&day===1,year:month===12?year+1:year}
}
function readDisabled(){try{return localStorage.getItem('ceiling-holiday-disabled')==='1'}catch{return false}}
function readMusicDisabled(){try{return localStorage.getItem('ceiling-holiday-music-off')==='1'}catch{return false}}
const flakes=Array.from({length:22},(_,i)=>({left:(i*37.1+3)%100,delay:-(i*1.73)%16,duration:10+(i*7%11),size:11+i*13%13,opacity:.18+(i%5)*.08}))
export default function HolidayEffects(){
 const [date,setDate]=useState(()=>holidayForDate(new Date()))
 const [disabled,setDisabled]=useState(readDisabled)
 const [musicOff,setMusicOff]=useState(readMusicDisabled)
 const [dismissed,setDismissed]=useState('')
 const [musicDismissed,setMusicDismissed]=useState('')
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
  .nsk-holiday-greeting iframe{display:block;width:100%;height:210px;border:0;border-radius:9px;margin:10px 0}
  @keyframes nsk-greet-in{from{opacity:0;transform:translate(-50%,-15px) scale(.96)}to{opacity:1;transform:translate(-50%,0) scale(1)}}
  @media(prefers-reduced-motion:reduce){.nsk-holiday-snow{display:none}.nsk-holiday-greeting{animation:none}}
  @media print{.nsk-holiday-snow,.nsk-holiday-greeting,.nsk-holiday-toggle{display:none!important}}
  `}</style>
  {!disabled&&<div className="nsk-holiday-snow" aria-hidden="true">{flakes.map((f,i)=><span key={i} className="nsk-holiday-flake" style={{left:f.left+'%',fontSize:f.size,opacity:f.opacity,animationDuration:f.duration+'s',animationDelay:f.delay+'s'}}>❄</span>)}</div>}
  <button className="nsk-holiday-toggle" onClick={toggle} aria-label={disabled?'Увімкнути святкові ефекти':'Вимкнути святкові ефекти'} title={disabled?'Увімкнути святкові ефекти':'Вимкнути святкові ефекти'}>{disabled?'❄ Увімкнути':'❄ Вимкнути'}</button>
  {(showGreeting||showMusic)&&<aside className="nsk-holiday-greeting" aria-label="Святкове привітання">
   <button className="nsk-holiday-close" aria-label="Закрити привітання і музику" onClick={()=>{setDismissed(date.key);setMusicDismissed(date.key)}}>×</button>
   <div aria-hidden="true" style={{fontSize:25,letterSpacing:8}}>{date.music?'✨🎄✨':'❄ ⭐ ❄'}</div>
   <h2>{date.greeting}</h2>
   {date.music&&<div style={{fontSize:30,fontWeight:800,color:'#ffdb77'}}>{date.year}</div>}
   <p>Миру, здоров’я та добробуту!<br/>CEILING DESIGNER PRO · НСК</p>
   {showMusic&&<><iframe title="ABBA – Happy New Year (офіційний кліп)" src="https://www.youtube-nocookie.com/embed/3Uo0JAUWijM?autoplay=1&playsinline=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/><p>Якщо звук не запустився, натисни ▶ у плеєрі. <a href="https://www.youtube.com/watch?v=3Uo0JAUWijM" target="_blank" rel="noopener noreferrer" style={{color:'#ffdb77'}}>YouTube</a></p></>}
   {date.music&&<button onClick={toggleMusic}>{musicOff?'Увімкнути музику':'Вимкнути музику'}</button>}
  </aside>}
 </>
}
