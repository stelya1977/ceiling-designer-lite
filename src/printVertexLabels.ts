// Print-only annotations. The measured contour is never moved.
type Point={x:number;y:number}
export type PrintLabel={point:Point;x:number;y:number;letter:string}
export function printVertexLabels(points:Point[],w=360,h=230):PrintLabel[]{
 const R=9,gap=20
 const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
 const sd=(p:Point,a:Point,b:Point)=>{const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)}
 const center={x:points.reduce((s,p)=>s+p.x,0)/(points.length||1),y:points.reduce((s,p)=>s+p.y,0)/(points.length||1)}
 const crowded=(i:number)=>points.reduce((m,p,j)=>i===j?m:Math.min(m,dist(p,points[i])),Infinity)
 const order=points.map((_,i)=>i).sort((a,b)=>crowded(a)-crowded(b)||a-b)
 const placed:PrintLabel[]=[]
 for(const i of order){
  const point=points[i],out=Math.atan2(point.y-center.y,point.x-center.x)
  const candidates:{p:Point;score:number}[]=[]
  for(const radius of [15,22,30,40,52,65,80,100,125])for(let k=0;k<16;k++){
   const a=out+k*Math.PI/8,p={x:point.x+radius*Math.cos(a),y:point.y+radius*Math.sin(a)}
   if(p.x<R||p.x>w-R||p.y<R||p.y>h-R)continue
   if(placed.some(q=>dist(p,q)<gap)||points.some(q=>dist(p,q)<R+3))continue
   if(points.some((q,j)=>sd(p,q,points[(j+1)%points.length])<R+2))continue
   if(points.some((q,j)=>j!==i&&sd(q,point,p)<1.5&&dist(q,point)>1.5))continue
   if(placed.some(q=>sd(q,point,p)<R+1||sd(p,q.point,q)<R+1))continue
   candidates.push({p,score:radius+10*(1-Math.cos(a-out))})
  }
  candidates.sort((a,b)=>a.score-b.score)
  if(!candidates.length){
   const sorted=points.map((p,j)=>({p,j})).sort((a,b)=>a.p.x-b.p.x||a.p.y-b.p.y||a.j-b.j)
   return [sorted.slice(0,Math.ceil(sorted.length/2)),sorted.slice(Math.ceil(sorted.length/2))].flatMap((group,side)=>{
    group.sort((a,b)=>a.p.y-b.p.y||a.p.x-b.p.x||a.j-b.j)
    return group.map(({p,j},k)=>({point:p,x:side?w-10:10,y:20+(h-40)*(k+.5)/group.length,letter:String.fromCharCode(65+j)}))
   }).sort((a,b)=>a.letter.localeCompare(b.letter))
  }
  placed.push({point,x:candidates[0].p.x,y:candidates[0].p.y,letter:String.fromCharCode(65+i)})
 }
 return placed.sort((a,b)=>a.letter.localeCompare(b.letter))
}
export function printVertexSvg(points:Point[],w=360,h=230):string{
 const labels=printVertexLabels(points,w,h),f=(n:number)=>n.toFixed(3)
 return labels.map(v=>`<line x1="${f(v.point.x)}" y1="${f(v.point.y)}" x2="${f(v.x)}" y2="${f(v.y)}" stroke="#333" stroke-width="0.8"/>`).join('')+
 labels.map(v=>`<circle cx="${f(v.point.x)}" cy="${f(v.point.y)}" r="1.5" fill="#111"/>`).join('')+
 labels.map(v=>`<circle cx="${f(v.x)}" cy="${f(v.y)}" r="9" fill="white"/><text x="${f(v.x)}" y="${f(v.y)}" dominant-baseline="central" text-anchor="middle" font-size="14" font-weight="bold" fill="#111">${v.letter}</text>`).join('')
}
