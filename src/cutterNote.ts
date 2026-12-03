import {htmlEscape} from './companyDocuments'
export const CUTTER_NOTE_MAX=500
export function normalizeCutterNote(value:unknown):string{
 return typeof value==='string'?value.replace(/\r\n?/g,'\n').trim():''
}
export function cutterNoteHtml(value:unknown):string{
 const note=normalizeCutterNote(value)
 return note?'<div class="cutter-note"><b>Примітка для закрійника:</b><div>'+htmlEscape(note)+'</div></div>':''
}
