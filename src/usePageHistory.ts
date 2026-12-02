import {useLayoutEffect,useRef} from 'react'
// Browser entries contain only an opaque session identifier and index, not business data.
// The current React screen remains the source of truth; restoration uses fresh application data.
type Entry<T>={key:string;route:T}
type Marker={scope:string;index:number}
const markerKey='ceilingNavigation'
function marker(value:unknown):Marker|undefined{if(!value||typeof value!=='object')return;const m=(value as Record<string,unknown>)[markerKey] as Marker|undefined;return m&&typeof m.scope==='string'&&Number.isInteger(m.index)?m:undefined}
function state(m:Marker){return {...(window.history.state||{}),[markerKey]:m}}
export function usePageHistory<T>(route:T,restore:(route:T)=>boolean|void,enabled=true,initialParent?:T){
 const latest=useRef({route,restore});latest.current={route,restore}
 const session=useRef<{scope:string;entries:Entry<T>[];index:number;restoring:boolean;moving:boolean}|null>(null)
 const routeKey=JSON.stringify(route)
 useLayoutEffect(()=>{
  if(!enabled)return
  const scope=Math.random().toString(36).slice(2)+Date.now().toString(36)
  const current=latest.current.route
  const first=initialParent===undefined?current:initialParent
  const entries=[{key:JSON.stringify(first),route:first}]
  const nav={scope,entries,index:0,restoring:false,moving:false};session.current=nav
  try{window.history.replaceState(state({scope,index:0}),'')
   if(JSON.stringify(current)!==entries[0].key){nav.entries.push({key:JSON.stringify(current),route:current});nav.index=1;window.history.pushState(state({scope,index:1}),'')}
  }catch{session.current=null;return}
  function pop(e:PopStateEvent){
   const m=marker(e.state);if(!m||m.scope!==scope||!nav.entries[m.index])return
   const previous=nav.index;nav.index=m.index;nav.moving=false
   if(JSON.stringify(latest.current.route)===nav.entries[m.index].key)return
   nav.restoring=true
   if(latest.current.restore(nav.entries[m.index].route)===false){
    nav.restoring=false;nav.index=previous;nav.moving=true
    if(previous!==m.index)window.history.go(previous-m.index)
   }
  }
  window.addEventListener('popstate',pop)
  return()=>{window.removeEventListener('popstate',pop);if(session.current===nav)session.current=null}
 },[enabled])
 useLayoutEffect(()=>{
  const nav=session.current;if(!enabled||!nav)return
  const entry={key:routeKey,route:latest.current.route}
  if(nav.restoring){nav.restoring=false;nav.entries[nav.index]=entry;return}
  if(nav.moving)return
  if(nav.entries[nav.index]?.key===routeKey)return
  // An explicit in-app Back to the immediately preceding page should consume,
  // not append, a browser entry.
  if(nav.index>0&&nav.entries[nav.index-1].key===routeKey){nav.moving=true;window.history.back();return}
  try{const index=nav.index+1;window.history.pushState(state({scope:nav.scope,index}),'');nav.entries=nav.entries.slice(0,index);nav.entries.push(entry);nav.index=index}catch{/* Navigation within the app still works. */}
 },[routeKey,enabled])
}
