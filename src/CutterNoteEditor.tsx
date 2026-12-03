import {useState} from 'react'
import {ClipboardList,Pencil} from 'lucide-react'
import {CUTTER_NOTE_MAX,normalizeCutterNote} from './cutterNote'
export default function CutterNoteEditor({value,onSave}:{value?:string;onSave:(note:string)=>void}){
 const saved=normalizeCutterNote(value),[open,setOpen]=useState(false),[draft,setDraft]=useState('')
 return <div className="panel" style={{marginBottom:18}}>
 <button type="button" className={'button '+(saved?'primary':'secondary')} aria-expanded={open} onClick={()=>{if(open){setOpen(false);return}setDraft(saved);setOpen(true)}}>{saved?<Pencil size={16}/>:<ClipboardList size={16}/>} Примітка для закрійника {saved?' ✓':''}</button>
 {!open&&saved&&<p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',margin:'10px 0 0'}}>{saved}</p>}
 {open&&<div className="form-panel" style={{marginTop:10}}><label>Примітка до цієї стелі<textarea rows={4} maxLength={CUTTER_NOTE_MAX} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Наприклад: спецрозкрій, напрямок гарпуна, особливості виготовлення…"/></label><small className="muted">{draft.length}/{CUTTER_NOTE_MAX} · Відображається під кресленням у PDF для закрійника.</small><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button type="button" className="button primary" onClick={()=>{onSave(normalizeCutterNote(draft));setOpen(false)}}>Зберегти примітку</button><button type="button" className="button secondary" onClick={()=>setOpen(false)}>Скасувати</button>{saved&&<button type="button" className="button secondary" onClick={()=>{if(confirm('Видалити примітку до цієї стелі?')){onSave('');setDraft('');setOpen(false)}}}>Видалити примітку</button>}</div></div>}
 </div>
}
