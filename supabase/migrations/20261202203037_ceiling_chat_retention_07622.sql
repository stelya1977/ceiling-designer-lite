begin;
create table public.ceiling_chat_retention (
 owner_id uuid primary key references public.ceiling_admins(user_id) on delete cascade,
 photo_days integer default 90 check(photo_days between 1 and 3650),
 video_days integer default 30 check(video_days between 1 and 3650)
);
alter table public.ceiling_chat_retention enable row level security;
revoke all on public.ceiling_chat_retention from public,anon,authenticated;
grant select,insert(owner_id,photo_days,video_days),update(photo_days,video_days) on public.ceiling_chat_retention to authenticated;
grant select on public.ceiling_chat_retention to service_role;
create policy chat_retention_owner_read on public.ceiling_chat_retention for select to authenticated using(owner_id=auth.uid() and public.ceiling_chat_member(owner_id));
create policy chat_retention_owner_insert on public.ceiling_chat_retention for insert to authenticated with check(owner_id=auth.uid() and public.ceiling_chat_member(owner_id));
create policy chat_retention_owner_update on public.ceiling_chat_retention for update to authenticated using(owner_id=auth.uid() and public.ceiling_chat_member(owner_id)) with check(owner_id=auth.uid() and public.ceiling_chat_member(owner_id));
insert into public.ceiling_chat_retention(owner_id) select user_id from public.ceiling_admins on conflict do nothing;
alter table public.ceiling_chat_messages add column expired_media text check(expired_media in ('photo','video'));
alter table public.ceiling_chat_messages drop constraint ceiling_chat_messages_check;
alter table public.ceiling_chat_messages add constraint ceiling_chat_messages_check check(length(btrim(body))>0 or photo is not null or video_path is not null or expired_media is not null);
grant select(expired_media) on public.ceiling_chat_messages to authenticated;
grant update(photo,video_path,expired_media) on public.ceiling_chat_messages to service_role;
create table public.ceiling_chat_video_cleanup (
 path text primary key, owner_id uuid not null, queued_at timestamptz not null default now()
);
alter table public.ceiling_chat_video_cleanup enable row level security;
revoke all on public.ceiling_chat_video_cleanup from public,anon,authenticated;
grant select,insert,delete on public.ceiling_chat_video_cleanup to service_role;
create function public.ceiling_chat_expire_media() returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 with due as materialized (
 select m.id,m.owner_id,m.video_path,case when m.video_path is not null then 'video' else 'photo' end as kind
 from public.ceiling_chat_messages m join public.ceiling_chat_retention r on r.owner_id=m.owner_id
 where not m.pinned and ((m.photo is not null and r.photo_days is not null and m.created_at<now()-make_interval(days=>r.photo_days)) or (m.video_path is not null and r.video_days is not null and m.created_at<now()-make_interval(days=>r.video_days)))
 order by m.created_at limit 200 for update of m skip locked
 ), cleared as (
 update public.ceiling_chat_messages m set photo=null,video_path=null,expired_media=d.kind from due d where m.id=d.id and not m.pinned returning d.owner_id,d.video_path
 ), queued as (
 insert into public.ceiling_chat_video_cleanup(path,owner_id) select video_path,owner_id from cleared where video_path is not null on conflict do nothing returning path
 ) select count(*) into n from cleared;
 return n;
end $$;
revoke all on function public.ceiling_chat_expire_media() from public,anon,authenticated;
grant execute on function public.ceiling_chat_expire_media() to service_role;
create function public.ceiling_chat_usage(p_owner uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; vb bigint; vc bigint;
begin
 if auth.uid() is distinct from p_owner or not public.ceiling_chat_member(p_owner) then raise exception 'Access denied';end if;
 select count(*),coalesce(sum(case when (metadata->>'size') ~ '^[0-9]+$' then (metadata->>'size')::bigint else 0 end),0) into vc,vb from storage.objects where bucket_id='ceiling-chat-videos' and split_part(name,'/',1)=p_owner::text;
 select jsonb_build_object('messages',count(*),'photo_count',count(photo),'photo_bytes',coalesce(sum(octet_length(photo)),0),'text_bytes',coalesce(sum(octet_length(body)),0),'video_count',vc,'video_bytes',vb) into result from public.ceiling_chat_messages where owner_id=p_owner;
 return result;
end $$;
revoke all on function public.ceiling_chat_usage(uuid) from public,anon;
grant execute on function public.ceiling_chat_usage(uuid) to authenticated;
create function ceiling_private.chat_cleanup_wake() returns void language plpgsql security definer set search_path='' as $$
declare secret text;
begin
 select hook_secret into secret from public.ceiling_push_config where id=1;
 if secret is null or length(secret)<20 then return;end if;
 perform net.http_post(url:='https://geusdieajvcnuzgbaygj.supabase.co/functions/v1/ceiling-chat-cleanup',body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-ceiling-hook',secret),timeout_milliseconds:=60000);
end $$;
revoke all on function ceiling_private.chat_cleanup_wake() from public,anon,authenticated;
commit;
