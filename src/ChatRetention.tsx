import {useEffect,useState} from 'react'
import {supabase} from './cloud'
type Usage={messages:number;photo_count:number;photo_bytes:number;text_bytes:number;video_count:number;video_bytes:number}
const bytes=(value:number)=>value>=1073741824?(value/1073741824).toFixed(2)+' ГБ':value>=1048576?(value/1048576).toFixed(2)+' МБ':value>=1024?(value/1024).toFixed(1)+' КБ':value+' Б'
const errorText=(e:unknown)=>e instanceof Error?e.message:typeof e==='object'&&e&&'message' in e?String(e.message):String(e)
export default function ChatRetention({owner}:{owner:string}){
 const [photoOn,setPhotoOn]=useState(true),[videoOn,setVideoOn]=useState(true)
 const [open,setOpen]=useState(false),[loading,setLoading]=useState(false),[ready,setReady]=useState(false),[saving,setSaving]=useState(false),[photo,setPhoto]=useState('90'),[video,setVideo]=useState('30'),[usage,setUsage]=useState<Usage|null>(null),[error,setError]=useState(''),[saved,setSaved]=useState('')
 async function load(){
  setLoading(true);setReady(false);setError('');setSaved('')
  try{
   const [s,u]=await Promise.all([supabase.from('ceiling_chat_retention').select('photo_days,video_days').eq('owner_id',owner).maybeSingle(),supabase.rpc('ceiling_chat_usage',{p_owner:owner})]);if(s.error)throw s.error;if(u.error)throw u.error;
   setPhoto(String(s.data?.photo_days??90));setVideo(String(s.data?.video_days??30));setPhotoOn(!s.data||s.data.photo_days!==null);setVideoOn(!s.data||s.data.video_days!==null);setUsage(u.data as Usage);setReady(true)
  }catch(e){setError(errorText(e))}finally{setLoading(false)}
 }
 useEffect(()=>{if(open)void load()},[owner,open])
 async function save(){
  if(!ready||saving)return
  const parse=(v:string)=>{if(v==='')throw Error('Введи кількість днів.');const n=Number(v);if(!Number.isInteger(n)||n<1||n>3650)throw Error('Введи ціле число від 1 до 3650 днів або вимкни очищення.');return n}
  setError('');setSaved('');
  try{
   const p=photoOn?parse(photo):null,v=videoOn?parse(video):null;
   if(!window.confirm('Зберегти терміни? Старі незакріплені вкладення, які перевищують ці терміни, буде безповоротно очищено під час наступного серверного циклу. Текст повідомлень залишиться.'))return
   setSaving(true);
   const current=await supabase.from('ceiling_chat_retention').select('owner_id').eq('owner_id',owner).maybeSingle();if(current.error)throw current.error;
   const r=current.data?await supabase.from('ceiling_chat_retention').update({photo_days:p,video_days:v}).eq('owner_id',owner):await supabase.from('ceiling_chat_retention').insert({owner_id:owner,photo_days:p,video_days:v});if(r.error)throw r.error;
   setSaved('Збережено. Автоочищення працює на сервері щогодини.')
  }catch(e){setError(errorText(e))}finally{setSaving(false)}
 }
 return <details className="team-chat-retention" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>⚙️ Зберігання та автоочищення чату</summary>{open&&<div className="team-chat-retention-content">{loading&&<small>Завантаження…</small>}{usage&&<div className="team-chat-usage"><b>Дані чату: {bytes(Number(usage.photo_bytes)+Number(usage.text_bytes)+Number(usage.video_bytes))}</b><small>Відеосховище: {bytes(Number(usage.video_bytes))} · {usage.video_count} файлів</small><small>Фото в базі: {bytes(Number(usage.photo_bytes))} · {usage.photo_count} фото</small><small>Текст: {bytes(Number(usage.text_bytes))} · {usage.messages} повідомлень</small><small className="muted">Обсяг лише чату, без інших даних проєкту та службових витрат бази.</small></div>}{ready&&<><label>📷 Фото (днів)<input type="number" min="1" max="3650" step="1" value={photo} disabled={saving||!photoOn} onChange={e=>setPhoto(e.target.value)}/></label><label className="team-chat-retention-check"><input type="checkbox" checked={photoOn} disabled={saving} onChange={e=>setPhotoOn(e.target.checked)}/>Автоочищення фото</label><label>🎬 Відео (днів)<input type="number" min="1" max="3650" step="1" value={video} disabled={saving||!videoOn} onChange={e=>setVideo(e.target.value)}/></label><label className="team-chat-retention-check"><input type="checkbox" checked={videoOn} disabled={saving} onChange={e=>setVideoOn(e.target.checked)}/>Автоочищення відео</label><small className="muted">Текст і закріплені повідомлення не очищаються. Видалені файли відновити неможливо.</small><button type="button" className="button primary" disabled={saving||loading} onClick={()=>void save()}>Зберегти налаштування</button></>}{saved&&<small role="status">{saved}</small>}{error&&<small role="alert" className="team-chat-error">{error}</small>}<button type="button" className="button secondary" disabled={loading||saving} onClick={()=>void load()}>Оновити дані</button></div>}</details>
}
