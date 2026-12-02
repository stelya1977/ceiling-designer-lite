import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const url=Deno.env.get('SUPABASE_URL')!;
const db=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={'Access-Control-Allow-Origin':'https://ceiling-designer-lite.onrender.com','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Content-Type':'application/json'};
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:cors});
function equal(a:string,b:string){let n=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)n|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return n===0}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 try{
  const hook=req.headers.get('x-ceiling-hook');let diagnostic=false;
  if(hook){const c=await db.from('ceiling_push_config').select('hook_secret').eq('id',1).single();diagnostic=!c.error&&!!c.data?.hook_secret&&equal(hook,c.data.hook_secret)}
  if(!diagnostic){
   const bearer=req.headers.get('Authorization')||'';
   if(!bearer.startsWith('Bearer '))return json({error:'Unauthorized'},401);
   const jwt=bearer.slice(7);const user=await db.auth.getUser(jwt);if(user.error||!user.data.user)return json({error:'Unauthorized'},401);
   const body=await req.json();if(typeof body.owner!=='string'||!/^[0-9a-f-]{36}$/.test(body.owner))return json({error:'Invalid owner'},400);
   const client=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
   const member=await client.rpc('ceiling_chat_member',{p_owner:body.owner});
   if(member.error||member.data!==true)return json({error:'Access denied'},403);
   const rate=await db.rpc('ceiling_turn_take',{p_uid:user.data.user.id});if(rate.error)return json({error:'Rate check unavailable'},503);if(!rate.data)return json({error:'Too many calls; try later'},429);
  }
  const key=Deno.env.get('CLOUDFLARE_TURN_TOKEN_ID')?.trim(),token=Deno.env.get('CLOUDFLARE_TURN_API_TOKEN')?.trim();
  if(!key||!token||!/^[a-f0-9]{32}$/i.test(key))return json({error:'TURN secrets not configured',...(diagnostic?{keyLength:key?.length??0,tokenLength:token?.length??0,keyIsHex:/^[a-f0-9]+$/i.test(key||''),tokenIsHex:/^[a-f0-9]+$/i.test(token||'')}:{})},503);
  const response=await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+encodeURIComponent(key)+'/credentials/generate-ice-servers',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({ttl:3600}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)return json({error:'Cloudflare rejected TURN credentials',upstreamStatus:response.status,...(diagnostic?{tokenLength:token.length,keyLength:key.length,tokenIsHex:/^[a-f0-9]+$/i.test(token)}:{})},502);
  const data=await response.json();
  if(!Array.isArray(data.iceServers)||!data.iceServers.some((x:{urls:string[]|string;username?:string;credential?:string})=>x.username&&x.credential&&[x.urls].flat().some(s=>typeof s==='string'&&s.startsWith('turn'))))return json({error:'TURN response invalid'},502);
  return diagnostic?json({ok:true,upstreamStatus:response.status,turn:true}):json({iceServers:data.iceServers,ttl:3600});
 }catch(e){console.error('TURN issuance failed',e instanceof Error?e.name:'Error');return json({error:'TURN unavailable'},503)}
});