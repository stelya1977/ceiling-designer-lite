begin;
create table public.ceiling_chat_push_queue(
 message_id uuid primary key references public.ceiling_chat_messages(id) on delete cascade,
 owner_id uuid not null,sender_id uuid not null,created_at timestamptz not null default now(),
 state text not null default 'queued' check(state in ('queued','sending','sent','partial','failed','no_device')),
 claimed_at timestamptz,sent_count integer not null default 0,failed_count integer not null default 0
);
alter table public.ceiling_chat_push_queue enable row level security;
revoke all on public.ceiling_chat_push_queue from public,anon,authenticated;
grant select,insert,update,delete on public.ceiling_chat_push_queue to service_role;
create index ceiling_chat_push_pending on public.ceiling_chat_push_queue(created_at) where state='queued';
create schema if not exists ceiling_private;
revoke all on schema ceiling_private from public,anon,authenticated;
create function ceiling_private.chat_push_wake() returns void language plpgsql security definer set search_path='' as $$
declare secret text;
begin
 select hook_secret into secret from public.ceiling_push_config where id=1;
 if secret is null or length(secret)<20 then return; end if;
 perform net.http_post(url:='https://geusdieajvcnuzgbaygj.supabase.co/functions/v1/ceiling-chat-push',body:='{"action":"drain"}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-ceiling-hook',secret),timeout_milliseconds:=20000);
end $$;
revoke all on function ceiling_private.chat_push_wake() from public,anon,authenticated;
create function ceiling_private.chat_push_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.sender_id is distinct from auth.uid() or new.sender_id is null then return new; end if;
 insert into public.ceiling_chat_push_queue(message_id,owner_id,sender_id) values(new.id,new.owner_id,new.sender_id) on conflict do nothing;
 begin perform ceiling_private.chat_push_wake(); exception when others then null; end;
 return new;
end $$;
revoke all on function ceiling_private.chat_push_enqueue() from public,anon,authenticated;
create trigger chat_push_after_send after insert on public.ceiling_chat_messages for each row execute function ceiling_private.chat_push_enqueue();
select cron.schedule('ceiling-chat-push-0761','* * * * *',$job$select ceiling_private.chat_push_wake() where exists(select 1 from public.ceiling_chat_push_queue where state='queued');$job$);
commit;

