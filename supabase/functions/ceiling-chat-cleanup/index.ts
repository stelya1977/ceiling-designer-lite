import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
function equal(a:string,b:string){let n=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)n|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return n===0}
Deno.serve(async req=>{
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 try{
  const c=await db.from('ceiling_push_config').select('hook_secret').eq('id',1).single();
  if(c.error||!c.data?.hook_secret||!equal(req.headers.get('x-ceiling-hook')||'',c.data.hook_secret))return json({error:'Unauthorized'},401);
  const expired=await db.rpc('ceiling_chat_expire_media');if(expired.error)throw expired.error;
  const queue=await db.from('ceiling_chat_video_cleanup').select('path').order('queued_at').limit(200);if(queue.error)throw queue.error;
  let removed=0,failed=0;
  // Storage API removes actual bytes; never delete storage metadata through SQL.
  for(let i=0;i<(queue.data||[]).length;i+=20){
   const batch=queue.data!.slice(i,i+20).map(x=>x.path);
   const linked=await db.from('ceiling_chat_messages').select('video_path').in('video_path',batch);if(linked.error){failed+=batch.length;continue}
   const paths=batch.filter(p=>!linked.data?.some(m=>m.video_path===p));if(!paths.length)continue;
   const result=await db.storage.from('ceiling-chat-videos').remove(paths);
   if(result.error){failed+=paths.length;continue}
   const clear=await db.from('ceiling_chat_video_cleanup').delete().in('path',paths);if(clear.error){failed+=paths.length;continue}
   removed+=paths.length;
  }
  return json({expired:expired.data,removed,failed},failed?500:200);
 }catch(e){console.error('Chat cleanup failed',e instanceof Error?e.message:String(e));return json({error:'Cleanup failed'},500)}
});