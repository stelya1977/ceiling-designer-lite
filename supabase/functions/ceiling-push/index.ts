// Supabase Edge Function: ceiling-push. Deploy with Verify JWT disabled;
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
function diagnostic(stage:string,e:unknown){const x=e as {code?:unknown,name?:unknown};const code=typeof x?.code==='string'&&/^[A-Za-z0-9_-]{1,50}$/.test(x.code)?x.code:'none';const name=typeof x?.name==='string'&&/^[A-Za-z0-9_]{1,50}$/.test(x.name)?x.name:'none';console.error('ceiling-push diagnostic: stage='+stage+' code='+code+' name='+name);}
async function getConfig(){const r=await db.from('ceiling_push_config').select('hook_secret,vapid_public,vapid_private').eq('id',1).single();if(r.error){diagnostic('config-read',r.error);throw r.error;}return r.data;}
async function getKeys(){let c=await getConfig();if(!c.vapid_public||!c.vapid_private){let k:ReturnType<typeof webpush.generateVAPIDKeys>;try{k=webpush.generateVAPIDKeys();}catch(e){diagnostic('generate-vapid',e);throw e;}const r=await db.from('ceiling_push_config').update({vapid_public:k.publicKey,vapid_private:k.privateKey}).eq('id',1).is('vapid_public',null);if(r.error){diagnostic('config-write',r.error);throw r.error;}c=await getConfig();}if(!c.vapid_public||!c.vapid_private){console.error('ceiling-push diagnostic: stage=keys-missing');throw new Error('Missing push keys');}return {publicKey:c.vapid_public,privateKey:c.vapid_private};}
async function updateState(id:string,state:string){const r=await db.from('ceiling_notifications').update({push_state:state}).eq('id',id);if(r.error)throw r.error;}
async function dispatch(id:string){
 const claim=await db.from('ceiling_notifications').update({push_state:'sending'}).eq('id',id).eq('push_state','queued').select('id,owner_id,worker_id').maybeSingle();if(claim.error)throw claim.error;if(!claim.data)return {ok:true,skipped:true};const n=claim.data;
 try{
  const a=await db.from('ceiling_staff').select('worker_id').eq('owner_id',n.owner_id).eq('worker_id',n.worker_id).eq('active',true).maybeSingle();if(a.error)throw a.error;if(!a.data){await updateState(id,'no_device');return {ok:true};}
  const r=await db.from('ceiling_push_devices').select('endpoint,p256dh,auth_key').eq('worker_id',n.worker_id).order('updated_at',{ascending:false}).limit(20);if(r.error)throw r.error;
  const devices=(r.data||[]).filter(d=>allowedEndpoint(d.endpoint)&&validKey(d.p256dh,65)&&validKey(d.auth_key,16));
  if(!devices.length){await updateState(id,'no_device');return {ok:true};}
  const keys=await getKeys();let sent=0,expired=0;
  await Promise.all(devices.map(async d=>{try{
   // No client, salary or account data in the lock-screen payload.
   await webpush.sendNotification({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth_key}},JSON.stringify({id}),{TTL:3600,urgency:'normal',timeout:8000,vapidDetails:{subject:'https://ceiling-designer-lite.onrender.com',publicKey:keys.publicKey,privateKey:keys.privateKey}});sent++;
  }catch(e){const status=(e as {statusCode?:number})?.statusCode;if(status===404||status===410){expired++;await db.from('ceiling_push_devices').delete().eq('endpoint',d.endpoint).eq('worker_id',n.worker_id);}}}));
  await updateState(id,sent?'sent':expired===devices.length?'no_device':'failed');return {ok:true,sent};
 }catch(e){await updateState(id,'failed').catch(()=>{});throw e;}
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 let stage='parse-request';
 try{
  const body=await req.json();if(!body||typeof body!=='object')return json({error:'Invalid request'},400);
  stage='dispatch-or-auth';
  if(body.action==='dispatch'){
   const config=await getConfig();if(!safeEqual(req.headers.get('x-ceiling-hook')||'',config.hook_secret))return json({error:'Unauthorized'},401);
   if(typeof body.id!=='string'||!uuid.test(body.id))return json({error:'Invalid notification'},400);
   return json(await dispatch(body.id));
  }
  const token=req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return json({error:'Unauthorized'},401);
  stage='auth-get-user';
  const auth=await db.auth.getUser(token);const uid=auth.data.user?.id;if(auth.error||!uid)return json({error:'Unauthorized'},401);
  // Disable is permitted even when the worker has been deactivated.
  if(body.action==='unsubscribe'){
   if(!allowedEndpoint(body.endpoint))return json({error:'Invalid endpoint'},400);
   const r=await db.from('ceiling_push_devices').delete().eq('endpoint',body.endpoint).eq('worker_id',uid);if(r.error)throw r.error;return json({ok:true});
  }
  stage='staff-access';
  const access=await db.from('ceiling_staff').select('owner_id').eq('worker_id',uid).eq('active',true).limit(1).maybeSingle();if(access.error)throw access.error;if(!access.data)return json({error:'Доступ лише для активного монтажника'},403);
  stage='action';
  if(body.action==='key'){stage='key';const keys=await getKeys();return json({publicKey:keys.publicKey});}
  if(body.action==='subscribe'){stage='subscribe';
   const s=body.subscription;if(!allowedEndpoint(s?.endpoint)||!validKey(s?.keys?.p256dh,65)||!validKey(s?.keys?.auth,16))return json({error:'Непідтримувана підписка браузера'},400);
   const r=await db.from('ceiling_push_devices').upsert({endpoint:s.endpoint,worker_id:uid,p256dh:s.keys.p256dh,auth_key:s.keys.auth,updated_at:new Date().toISOString()},{onConflict:'endpoint'});if(r.error)throw r.error;return json({ok:true});
  }
  if(body.action==='test'){stage='test';
   const since=new Date(Date.now()-60000).toISOString();const old=await db.from('ceiling_notifications').select('id').eq('worker_id',uid).eq('kind','test').gte('created_at',since).limit(1);if(old.error)throw old.error;if(old.data?.length)return json({error:'Зачекай хвилину перед повторним тестом'},429);
   const r=await db.from('ceiling_notifications').insert({owner_id:access.data.owner_id,worker_id:uid,kind:'test',title:'Тестове сповіщення',body:'Перевірка доставки на телефон.'}).select('id').single();if(r.error)throw r.error;await dispatch(r.data.id);return json({ok:true,id:r.data.id});
  }
  return json({error:'Unknown action'},400);
 }catch(e){diagnostic(stage,e);return json({error:'Помилка сервера сповіщень'},500);}
});
