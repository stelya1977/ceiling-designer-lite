// HUEPAR S120-G-BT: validated metric single-distance notification frames.
export const HUEPAR_SERVICE='0000ae30-0000-1000-8000-00805f9b34fb'
export const HUEPAR_NOTIFY='0000ae02-0000-1000-8000-00805f9b34fb'
export function decodeHuepar(b:Uint8Array):number|null {
 if(b.length!==14||b[0]!==0xf1||b[1]!==4||b[2]!==1||b[3]!==0||b[4]!==7||b[5]!==1||b[6]!==1||b[7]!==0x31||b[8]!==0x50||b[12]>2)return null
 let sum=0;for(let i=1;i<12;i++)sum=(sum+b[i])&255
 if(sum!==b[13])return null
 const n=b[9]*65536+b[10]*256+b[11]
 return n>0&&n<=12000000?n/1000:null
}
export type LaserRoom={shape:'rectangle'|'polygon';sides:{id:string;label:string;length:string}[];length?:number;width?:number;diagonals?:Record<string,string>;reference0?:Record<string,string>;geometryConfirmed?:string}
export type LaserTarget={id:string;label:string;kind:'side'|'diagonal'|'reference';value?:string|number;edges?:number[];pair?:[number,number];refIndex?:number;sequential:boolean}
const letter=(i:number)=>String.fromCharCode(65+i)
export function laserTargets(r:LaserRoom):LaserTarget[]{
 const n=r.shape==='rectangle'?4:r.sides.length
 const list:LaserTarget[]=r.shape==='rectangle'?
 [{id:'width',label:'AB / CD · ширина',kind:'side',value:r.width,edges:[0,2],sequential:true},{id:'length',label:'BC / DA · довжина',kind:'side',value:r.length,edges:[1,3],sequential:true}]:
 r.sides.map((s,i)=>({id:'side:'+s.id,label:letter(i)+letter((i+1)%n),kind:'side',value:s.length,edges:[i],sequential:true}))
 for(let a=0;a<n;a++)for(let b=a+2;b<n;b++){
  if(a===0&&b===n-1)continue
  const k=letter(a)+'-'+letter(b)
  list.push({id:'diag:'+k,label:letter(a)+'–'+letter(b),kind:'diagonal',value:r.diagonals?.[k],pair:[a,b],sequential:a===0||Object.prototype.hasOwnProperty.call(r.diagonals||{},k)})
 }
 if(r.shape==='polygon'&&r.reference0)for(let i=0;i<n;i++)list.push({id:'ref:'+letter(i),label:letter(i)+'0',kind:'reference',value:r.reference0[letter(i)],refIndex:i,sequential:true})
 return list
}
export function nextLaserTarget(targets:LaserTarget[],kind:LaserTarget['kind'],after?:string):string {
 const pool=targets.filter(t=>t.kind===kind)
 const start=after?pool.findIndex(t=>t.id===after)+1:0
 // Do not silently overwrite existing dimensions; do not wrap at the end.
 return pool.slice(start).find(t=>t.sequential&&!(Number(t.value)>0))?.id||''
}
export function laserPatch(r:LaserRoom,id:string,cm:number):Partial<LaserRoom>|null{
 if(!Number.isFinite(cm)||cm<=0||cm>12000)return null
 const target=laserTargets(r).find(t=>t.id===id);if(!target)return null
 const value=String(Number((cm/100).toPrecision(15)))
 if(id==='width'||id==='length')return {[id]:Number(value),geometryConfirmed:undefined}
 if(id.startsWith('side:'))return {sides:r.sides.map(s=>s.id===id.slice(5)?{...s,length:value}:s),geometryConfirmed:undefined}
 if(id.startsWith('diag:'))return {diagonals:{...r.diagonals,[id.slice(5)]:value},geometryConfirmed:undefined}
 if(id.startsWith('ref:')&&r.reference0)return {reference0:{...r.reference0,[id.slice(4)]:value},geometryConfirmed:undefined}
 return null
}
