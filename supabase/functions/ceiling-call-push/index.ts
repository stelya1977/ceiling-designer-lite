import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
function equal(a:string,b:string){let n=a.length^b.length;for(let i=0;i<b.length;i++)n|=(a.charCodeAt(i)||0)^b.charCodeAt(i);return n===0}
function endpoint(s:unknown):s is string{if(typeof s!=='string'||s.length>2048)return false;try{const u=new URL(s),h=u.hostname.toLowerCase();return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h.endsWith('.push.services.mozilla.com')||h==='web.push.apple.com'||h.endsWith('.web.push.apple.com')||h.endsWith('.notify.windows.com'))}catch{return false}}
function key(s:unknown,n:number):s is string{try{return typeof s==='string'&&/^[A-Za-z0-9_-]+$/.test(s)&&atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)).length===n}catch{return false}}
function checked<T>(r:{data:T,error:unknown}):T{if(r.error)throw r.error;return r.data}
async function dispatch(id:string,kind:string,config:{vapid_public:string,vapid_private:string}){
 const q=checked(await db.from('ceiling_call_push_queue').update({state:'sending',claimed_at:new Date().toISOString()}).eq('call_id',id).eq('kind',kind).eq('state','queued').select('call_id,kind').maybeSingle());if(!q)return;
 const mark=async(state:string,sent=0,failed=0)=>checked(await db.from('ceiling_call_push_queue').update({state,sent_count:sent,failed_count:failed}).eq('call_id',id).eq('kind',kind));
 try{
 const c=checked(await db.from('ceiling_calls').select('owner_id,callee_id,caller_id,status,created_at').eq('id',id).maybeSingle());
 if(!c||(kind==='call'?(c.status!=='ringing'||Date.now()-Date.parse(c.created_at)>65000):c.status!=='missed')){await mark('expired');return}
 if(c.callee_id!==c.owner_id&&!checked(await db.from('ceiling_staff').select('worker_id').eq('owner_id',c.owner_id).eq('worker_id',c.callee_id).eq('active',true).maybeSingle())){await mark('expired');return}
 const role=c.callee_id===c.owner_id?'owner':'worker',table=role==='owner'?'ceiling_owner_push_devices':'ceiling_push_devices',column=role==='owner'?'owner_id':'worker_id';
 const rows=checked(await db.from(table).select('endpoint,p256dh,auth_key').eq(column,c.callee_id))||[];
 const unique=[...new Map(rows.filter(d=>endpoint(d.endpoint)&&key(d.p256dh,65)&&key(d.auth_key,16)).map(d=>[d.endpoint,d])).values()];
 let sent=0,failed=0;for(let i=0;i<unique.length;i+=15){await Promise.all(unique.slice(i,i+15).map(async d=>{try{await webpush.sendNotification({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth_key}},JSON.stringify({id,role,kind,expires:Date.parse(c.created_at)+65000}),{TTL:kind==='call'?Math.max(1,Math.floor((Date.parse(c.created_at)+65000-Date.now())/1000)):3600,urgency:'high',timeout:8000,vapidDetails:{subject:'https://ceiling-designer-lite.onrender.com',publicKey:config.vapid_public,privateKey:config.vapid_private}});sent++}catch(e){const status=(e as {statusCode?:number})?.statusCode;if(status===404||status===410){await db.from(table).delete().eq('endpoint',d.endpoint).eq(column,c.callee_id)}else failed++}}))}
 await mark(failed?(sent?'partial':'failed'):sent?'sent':'no_device',sent,failed);
 }catch{await mark('failed').catch(()=>{});console.error('Call push failed')}
}
Deno.serve(async req=>{if(req.method!=='POST')return json({error:'Method not allowed'},405);try{
 const c=checked(await db.from('ceiling_push_config').select('hook_secret,vapid_public,vapid_private').eq('id',1).single());if(!c?.hook_secret||!equal(req.headers.get('x-ceiling-hook')||'',c.hook_secret))return json({error:'Unauthorized'},401);
 if(!c.vapid_public||!c.vapid_private)return json({error:'Push not configured'},503);
 const body=await req.json();if(body.action!=='drain')return json({error:'Invalid action'},400);
 const now=Date.now();checked(await db.from('ceiling_call_push_queue').update({state:'failed'}).eq('state','sending').lt('claimed_at',new Date(now-300000).toISOString()));checked(await db.from('ceiling_call_push_queue').update({state:'failed'}).eq('state','queued').lt('created_at',new Date(now-3600000).toISOString()));
 const rows=checked(await db.from('ceiling_call_push_queue').select('call_id,kind').eq('state','queued').order('created_at').limit(10))||[];
 await Promise.allSettled(rows.map(r=>dispatch(r.call_id,r.kind,c)));return json({ok:true,processed:rows.length});
 }catch(e){console.error('Call push drain failed');return json({error:'Server error'},500)}});
