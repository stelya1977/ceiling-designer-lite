import type {GeometryPoint as P} from './measuredGeometry'
type Segment={a:P;b:P;r?:number;theta?:number;c?:P}
export type Bounds={width:number;height:number}
// Width perpendicular to AB, height parallel to AB, independent of sketch rotation.
// Dimensions and geometry use metres; round to 0.1 mm to avoid numerical noise.
export function projectedBounds(base:P[],outline?:Segment[]):Bounds|null{
 if(base.length<3)return null
 const a=base[0],b=base[1],length=Math.hypot(b.x-a.x,b.y-a.y)
 if(!Number.isFinite(length)||length<=1e-10)return null
 const ux=(b.x-a.x)/length,uy=(b.y-a.y)/length
 const axes=[{x:-uy,y:ux},{x:ux,y:uy}]
 const mod=(x:number)=>((x%(2*Math.PI))+2*Math.PI)%(2*Math.PI)
 const extents=axes.map(axis=>{
  const proj=(p:P)=>(p.x-a.x)*axis.x+(p.y-a.y)*axis.y
  const values:number[]=[]
  if(outline){for(const s of outline){
    values.push(proj(s.a),proj(s.b))
    if(s.c&&s.r&&s.theta){
      const start=Math.atan2(s.a.y-s.c.y,s.a.x-s.c.x)
      const direction=Math.atan2(axis.y,axis.x)
      for(const angle of [direction,direction+Math.PI]){
        const sweep=s.theta>0?mod(angle-start):mod(start-angle)
        if(sweep<=Math.abs(s.theta)+1e-10)values.push(proj(s.c)+s.r*Math.cos(angle-direction))
      }
    }
  }}else values.push(...base.map(proj))
  const extent=Math.max(...values)-Math.min(...values)
  return Math.round(extent*10000)/10000
 })
 return extents.every(v=>Number.isFinite(v)&&v>0)?{width:extents[0],height:extents[1]}:null
}
export function effectiveBounds(mode:'auto'|'manual'|undefined,width:unknown,height:unknown,automatic:Bounds|null):Bounds|null{
 const manual=mode==='manual'||(mode!=='auto'&&(String(width??'').trim()!==''||String(height??'').trim()!==''))
 if(!manual)return automatic
 const w=Number(width),h=Number(height)
 return Number.isFinite(w)&&Number.isFinite(h)&&w>0&&h>0?{width:w,height:h}:null
}
export function usesManualBounds(mode:'auto'|'manual'|undefined,width:unknown,height:unknown){return mode==='manual'||(mode!=='auto'&&(String(width??'').trim()!==''||String(height??'').trim()!==''))}
