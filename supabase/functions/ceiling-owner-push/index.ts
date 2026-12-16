// Supabase Edge Function: ceiling-owner-push. Deploy with Verify JWT disabled;
// user requests are verified below with auth.getUser, DB calls use a private hook secret.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';
const url = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(url, serviceKey, {auth:{persistSession:false,autoRefreshToken:false}});
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json = (value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64 = /^[A-Za-z0-9_-]+$/;
function allowedEndpoint(s:unknown):s is string {
 if(typeof s!=='string'||s.length>2048) return false;
 try {const u=new URL(s);const h=u.hostname.toLowerCase();return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(
   h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h.endsWith('.push.services.mozilla.com')||h==='web.push.apple.com'||h.endsWith('.web.push.apple.com')||h.endsWith('.notify.windows.com'));
 }catch{return false;}
}
function validKey(v:unknown,bytes:number):v is string {
 if(typeof v!=='string'||!b64.test(v))return false;
 try {return atob(v.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-v.length%4)%4)).length===bytes;}catch{return false;}
}
function safeEqual(a:string,b:string){let mismatch=a.length^b.length;for(let i=0;i<b.length;i++)mismatch|=(a.charCodeAt(i)||0)^b.charCodeAt(i);return mismatch===0;}
function diagnostic(stage:string,e:unknown){const x=e as {code?:unknown,name?:unknown};const code=typeof x?.code==='string'&&/^[A-Za-z0-9_-]{1,50}$/.test(x.code)?x.code:'none';const name=typeof x?.name==='string'&&/^[A-Za-z0-9_]{1,50}$/.test(x.name)?x.name:'none';console.error('ceiling-owner-push diagnostic: stage='+stage+' code='+code+' name='+name);}
async function getConfig(){const r=await db.from('ceiling_push_config').select('hook_secret,vapid_public,vapid_private').eq('id',1).single();if(r.error){diagnostic('config-read',r.error);throw r.error;}return r.data;}
async function getKeys(){
 let c=await getConfig();
 // Initialize a fresh project's keys only when both are absent. Never rotate existing keys.
 if(c.vapid_public===null && c.vapid_private===null){
  const k=webpush.generateVAPIDKeys();
  const r=await db.from('ceiling_push_config').update({vapid_public:k.publicKey,vapid_private:k.privateKey}).eq('id',1).is('vapid_public',null).is('vapid_private',null);
  if(r.error){diagnostic('config-write',r.error);throw r.error;}
  c=await getConfig();
 }
 if(!c.vapid_public||!c.vapid_private){diagnostic('keys-missing',new Error());throw new Error('Incomplete VAPID keys');}
 return {publicKey:c.vapid_public,privateKey:c.vapid_private};
}
const kinds=['attendance','completed','payment','measurement','installation','chat','personal'] as const;
async function state(id:string,value:string){const r=await db.from('ceiling_owner_notices').update({push_state:value}).eq('id',id);if(r.error)throw r.error;}
async function dispatch(id:string){
 const q=await db.from('ceiling_owner_notices').update({push_state:'sending',push_claimed_at:new Date().toISOString()}).eq('id',id).eq('push_state','queued').select('id,owner_id,kind').maybeSingle();if(q.error)throw q.error;if(!q.data)return;const n=q.data;
 try{
  const a=await db.from('ceiling_admins').select('user_id').eq('user_id',n.owner_id).maybeSingle();if(a.error)throw a.error;if(!a.data){await state(id,'no_device');return;}
  const r=await db.from('ceiling_owner_push_devices').select('endpoint,p256dh,auth_key,kinds').eq('owner_id',n.owner_id).order('updated_at',{ascending:false}).limit(20);if(r.error)throw r.error;
  const devices=(r.data||[]).filter(d=>allowedEndpoint(d.endpoint)&&validKey(d.p256dh,65)&&validKey(d.auth_key,16)&&(n.kind==='test'||d.kinds.includes(n.kind)));
  if(!devices.length){await state(id,'no_device');return;}
  const keys=await getKeys();let sent=0,expired=0;
  await Promise.all(devices.map(async d=>{try{await webpush.sendNotification({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth_key}},JSON.stringify({id,role:'owner',kind:n.kind}),{TTL:3600,urgency:n.kind==='personal'?'high':'normal',timeout:8000,vapidDetails:{subject:'https://ceiling-designer-lite.onrender.com',...keys}});sent++;}catch(e){const status=(e as {statusCode?:number})?.statusCode;if(status===404||status===410){expired++;await db.from('ceiling_owner_push_devices').delete().eq('owner_id',n.owner_id).eq('endpoint',d.endpoint);}}}));
  await state(id,sent?'sent':expired===devices.length?'no_device':'failed');
 }catch(e){await state(id,'failed').catch(()=>{});throw e;}
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});if(req.method!=='POST')return json({error:'Method not allowed'},405);
 let stage='parse';try{
 const body=await req.json();if(!body||typeof body!=='object')return json({error:'Invalid request'},400);
 if(body.action==='drain'){
  stage='hook';const c=await getConfig();if(!c.hook_secret||!safeEqual(req.headers.get('x-ceiling-hook')||'',c.hook_secret))return json({error:'Unauthorized'},401);
  const now=Date.now();const expired=await db.from('ceiling_owner_notices').update({push_state:'failed'}).eq('push_state','sending').lt('push_claimed_at',new Date(now-300000).toISOString());if(expired.error)throw expired.error;
  const stale=await db.from('ceiling_owner_notices').update({push_state:'failed'}).eq('push_state','queued').lt('created_at',new Date(now-3600000).toISOString());if(stale.error)throw stale.error;
  const r=await db.from('ceiling_owner_notices').select('id').eq('push_state','queued').order('created_at').limit(10);if(r.error)throw r.error;
  await Promise.allSettled((r.data||[]).map(n=>dispatch(n.id)));return json({ok:true,processed:r.data?.length||0});
 }
 const token=req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return json({error:'Unauthorized'},401);
 stage='auth';const a=await db.auth.getUser(token);const uid=a.data.user?.id;if(a.error||!uid)return json({error:'Unauthorized'},401);
 if(body.action==='unsubscribe'){if(!allowedEndpoint(body.endpoint))return json({error:'Invalid endpoint'},400);const r=await db.from('ceiling_owner_push_devices').delete().eq('owner_id',uid).eq('endpoint',body.endpoint);if(r.error)throw r.error;return json({ok:true});}
 stage='owner-check';const owner=await db.from('ceiling_admins').select('user_id').eq('user_id',uid).maybeSingle();if(owner.error)throw owner.error;if(!owner.data)return json({error:'Доступ лише для адміністратора'},403);
 if(body.action==='key'){stage='vapid-key';const keys=await getKeys();return json({publicKey:keys.publicKey});}
 if(body.action==='subscribe'){
  stage='subscribe';
  const s=body.subscription;const selected=body.kinds;if(!allowedEndpoint(s?.endpoint)||!validKey(s?.keys?.p256dh,65)||!validKey(s?.keys?.auth,16)||!Array.isArray(selected)||selected.length>7||!selected.every(k=>kinds.includes(k)))return json({error:'Некоректна підписка'},400);
  // Never transfer an endpoint already registered to another account or the worker system.
  let preferences=[...new Set<string>(selected)];if(body.chatPreferenceVersion!==1&&!preferences.includes('chat')){const previous=await db.from('ceiling_owner_push_devices').select('kinds').eq('owner_id',uid).eq('endpoint',s.endpoint).maybeSingle();if(previous.error)throw previous.error;if(!previous.data||previous.data.kinds.includes('chat'))preferences.push('chat');}const r=await db.rpc('ceiling_owner_register_push',{p_endpoint:s.endpoint,p256:s.keys.p256dh,p_auth:s.keys.auth,p_owner:uid,p_kinds:preferences});if(r.error)throw r.error;if(!r.data)return json({error:'Створи нову підписку на цьому пристрої'},409);return json({ok:true});
 }
 if(body.action==='test'){
  stage='test';
  const event='test:'+Math.floor(Date.now()/60000);const r=await db.from('ceiling_owner_notices').insert({owner_id:uid,kind:'test',title:'Тестове сповіщення',body:'Перевірка доставки на телефон.',event_key:event}).select('id').single();if(r.error?.code==='23505')return json({error:'Зачекай до наступної хвилини'},429);if(r.error)throw r.error;return json({ok:true,id:r.data.id});
 }
 return json({error:'Unknown action'},400);
 }catch(e){diagnostic(stage,e);return json({error:'Помилка сервера сповіщень адміністратора'},500);}
});
