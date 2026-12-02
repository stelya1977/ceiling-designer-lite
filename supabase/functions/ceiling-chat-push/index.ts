import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
function equal(a:string,b:string){let n=a.length^b.length;for(let i=0;i<b.length;i++)n|=(a.charCodeAt(i)||0)^b.charCodeAt(i);return n===0}
function endpoint(s:unknown):s is string{if(typeof s!=='string'||s.length>2048)return false;try{const u=new URL(s),h=u.hostname.toLowerCase();return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h.endsWith('.push.services.mozilla.com')||h==='web.push.apple.com'||h.endsWith('.web.push.apple.com')||h.endsWith('.notify.windows.com'))}catch{return false}}
function key(s:unknown,n:number):s is string{try{return typeof s==='string'&&/^[A-Za-z0-9_-]+$/.test(s)&&atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)).length===n}catch{return false}}
function checked<T>(r:{data:T,error:unknown}):T{if(r.error)throw r.error;return r.data}
async function dispatch(id:string,config:{vapid_public:string,vapid_private:string}){
 const q=checked(await db.from('ceiling_chat_push_queue').update({state:'sending',claimed_at:new Date().toISOString()}).eq('message_id',id).eq('state','queued').select('message_id,owner_id,sender_id').maybeSingle());if(!q)return;
 try{
 const msg=checked(await db.from('ceiling_chat_messages').select('id').eq('id',id).eq('owner_id',q.owner_id).maybeSingle());
 if(!msg){checked(await db.from('ceiling_chat_push_queue').update({state:'no_device'}).eq('message_id',id));return}
 const workers=checked(await db.from('ceiling_staff').select('worker_id').eq('owner_id',q.owner_id).eq('active',true))||[];
 const ids=workers.map(w=>w.worker_id).filter(w=>w!==q.sender_id);
 const devices: {endpoint:string,p256dh:string,auth_key:string,recipient:string,role:'worker'|'owner'}[]=[];
 if(ids.length){const rows=checked(await db.from('ceiling_push_devices').select('endpoint,p256dh,auth_key,worker_id').in('worker_id',ids))||[];for(const d of rows)devices.push({...d,recipient:d.worker_id,role:'worker'})}
 if(q.sender_id!==q.owner_id){const rows=checked(await db.from('ceiling_owner_push_devices').select('endpoint,p256dh,auth_key,owner_id').eq('owner_id',q.owner_id).contains('kinds',['chat']))||[];for(const d of rows)devices.push({...d,recipient:d.owner_id,role:'owner'})}
 const unique=[...new Map(devices.filter(d=>endpoint(d.endpoint)&&key(d.p256dh,65)&&key(d.auth_key,16)).map(d=>[d.endpoint,d])).values()];
 let sent=0,failed=0;for(let i=0;i<unique.length;i+=15){await Promise.all(unique.slice(i,i+15).map(async d=>{try{await webpush.sendNotification({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth_key}},JSON.stringify({id,role:d.role,kind:'chat'}),{TTL:3600,urgency:'normal',timeout:8000,vapidDetails:{subject:'https://ceiling-designer-lite.onrender.com',publicKey:config.vapid_public,privateKey:config.vapid_private}});sent++}catch(e){const status=(e as {statusCode?:number})?.statusCode;if(status===404||status===410){const table=d.role==='owner'?'ceiling_owner_push_devices':'ceiling_push_devices';await db.from(table).delete().eq('endpoint',d.endpoint).eq(d.role==='owner'?'owner_id':'worker_id',d.recipient)}else failed++}}))}
 checked(await db.from('ceiling_chat_push_queue').update({state:failed?(sent?'partial':'failed'):sent?'sent':'no_device',sent_count:sent,failed_count:failed}).eq('message_id',id));
 }catch(e){await db.from('ceiling_chat_push_queue').update({state:'failed'}).eq('message_id',id);console.error('Chat push dispatch failed')}
}
Deno.serve(async req=>{if(req.method!=='POST')return json({error:'Method not allowed'},405);try{
 const c=checked(await db.from('ceiling_push_config').select('hook_secret,vapid_public,vapid_private').eq('id',1).single());if(!c?.hook_secret||!equal(req.headers.get('x-ceiling-hook')||'',c.hook_secret))return json({error:'Unauthorized'},401);
 if(!c.vapid_public||!c.vapid_private)return json({error:'Push not configured'},503);
 const body=await req.json();if(body.action!=='drain')return json({error:'Invalid action'},400);
 const now=Date.now();checked(await db.from('ceiling_chat_push_queue').update({state:'failed'}).eq('state','sending').lt('claimed_at',new Date(now-300000).toISOString()));checked(await db.from('ceiling_chat_push_queue').update({state:'failed'}).eq('state','queued').lt('created_at',new Date(now-3600000).toISOString()));
 const rows=checked(await db.from('ceiling_chat_push_queue').select('message_id').eq('state','queued').order('created_at').limit(10))||[];
 await Promise.allSettled(rows.map(r=>dispatch(r.message_id,c)));return json({ok:true,processed:rows.length});
 }catch(e){console.error('Chat push drain failed');return json({error:'Server error'},500)}});
