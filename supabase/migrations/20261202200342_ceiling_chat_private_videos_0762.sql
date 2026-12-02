begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('ceiling-chat-videos','ceiling-chat-videos',false,31457280,array['video/mp4','video/quicktime','video/webm','video/3gpp','video/x-m4v']);
alter table public.ceiling_chat_messages add column video_path text;
alter table public.ceiling_chat_messages drop constraint ceiling_chat_messages_check;
alter table public.ceiling_chat_messages add constraint ceiling_chat_messages_check check(length(btrim(body))>0 or photo is not null or video_path is not null);
alter table public.ceiling_chat_messages add constraint chat_video_path_check check(video_path is null or (photo is null and video_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}[.](mp4|mov|webm|3gp|m4v)$' and split_part(video_path,'/',1)=owner_id::text and split_part(video_path,'/',2)=sender_id::text));
alter table public.ceiling_chat_messages add constraint chat_video_path_unique unique(video_path);
grant select(video_path),insert(video_path) on public.ceiling_chat_messages to authenticated;
create function public.ceiling_chat_video_access(p_name text,p_action text) returns boolean
language plpgsql stable security invoker set search_path='' as $$
declare team uuid; uploader uuid;
begin
 if auth.uid() is null or p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](mp4|mov|webm|3gp|m4v)$' then return false; end if;
 team:=split_part(p_name,'/',1)::uuid; uploader:=split_part(p_name,'/',2)::uuid;
 if not public.ceiling_chat_member(team) then return false; end if;
 if p_action='insert' then return uploader=auth.uid(); end if;
 if p_action='select' then return uploader=auth.uid() or team=auth.uid() or exists(select 1 from public.ceiling_chat_messages m where m.owner_id=team and m.video_path=p_name); end if;
 if p_action='delete' then return team=auth.uid() or (uploader=auth.uid() and not exists(select 1 from public.ceiling_chat_messages m where m.owner_id=team and m.video_path=p_name)); end if;
 return false;
end $$;
revoke all on function public.ceiling_chat_video_access(text,text) from public,anon;
grant execute on function public.ceiling_chat_video_access(text,text) to authenticated;
create policy chat_video_read on storage.objects for select to authenticated using(bucket_id='ceiling-chat-videos' and public.ceiling_chat_video_access(name,'select'));
create policy chat_video_upload on storage.objects for insert to authenticated with check(bucket_id='ceiling-chat-videos' and public.ceiling_chat_video_access(name,'insert'));
create policy chat_video_delete on storage.objects for delete to authenticated using(bucket_id='ceiling-chat-videos' and public.ceiling_chat_video_access(name,'delete'));
create policy chat_video_read_guard on storage.objects as restrictive for select to authenticated using(bucket_id<>'ceiling-chat-videos' or public.ceiling_chat_video_access(name,'select'));
create policy chat_video_upload_guard on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'ceiling-chat-videos' or public.ceiling_chat_video_access(name,'insert'));
create policy chat_video_delete_guard on storage.objects as restrictive for delete to authenticated using(bucket_id<>'ceiling-chat-videos' or public.ceiling_chat_video_access(name,'delete'));
create policy chat_video_update_guard on storage.objects as restrictive for update to authenticated using(bucket_id<>'ceiling-chat-videos') with check(bucket_id<>'ceiling-chat-videos');
create policy chat_video_anon_guard on storage.objects as restrictive for all to anon using(bucket_id<>'ceiling-chat-videos') with check(bucket_id<>'ceiling-chat-videos');
create function public.ceiling_chat_check_video() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.video_path is not null and (not public.ceiling_chat_video_access(new.video_path,'insert') or not exists(select 1 from storage.objects o where o.bucket_id='ceiling-chat-videos' and o.name=new.video_path)) then raise exception 'Video upload not found or access denied'; end if;
 return new;
end $$;
revoke all on function public.ceiling_chat_check_video() from public,anon;
grant execute on function public.ceiling_chat_check_video() to authenticated;
create trigger chat_check_video before insert on public.ceiling_chat_messages for each row execute function public.ceiling_chat_check_video();
commit;
