export type MountingPause={from:string;to:string|null}
type CalendarJob={payload:{installationDate?:string};completed_at?:string|null;paid_at?:string|null;mounting_pauses?:MountingPause[]}
export function mountingPaused(j:CalendarJob){return !j.completed_at&&!j.paid_at&&(j.mounting_pauses||[]).some(p=>p.to===null)}
export function mountingOnDay(j:CalendarJob,d:string,today:string,completionDay:string){
 const start=j.payload.installationDate;if(!start||d<start)return false
 if(d!==start&&(j.completed_at?d>completionDay:j.paid_at||d>today))return false
 return !(j.mounting_pauses||[]).some(p=>d>=p.from&&(p.to===null||d<p.to))
}
