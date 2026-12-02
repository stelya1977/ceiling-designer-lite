grant select on public.ceiling_calls to service_role;
create table public.ceiling_call_push_queue(call_id uuid not null references public.ceiling_calls(id) on delete cascade,kind text not null check(kind in ('call','missed_call')),created_at timestamptz not null default now(),state text not null default 'queued' check(state in ('queued','sending','sent','partial','failed','no_device','expired')),claimed_at timestamptz,sent_count integer not null default 0,failed_count integer not null default 0,primary key(call_id,kind));
alter table public.ceiling_call_push_queue enable row level security;
revoke all on public.ceiling_call_push_queue from public,anon,authenticated;
grant select,update on public.ceiling_call_push_queue to service_role;
create index ceiling_call_push_pending on public.ceiling_call_push_queue(created_at) where state='queued';
create function ceiling_private.call_push_wake() returns void language plpgsql security definer set search_path='' as $$
declare secret text;
begin
 select hook_secret into secret from public.ceiling_push_config where id=1;
 if secret is null or length(secret)<20 then return; end if;
 perform net.http_post(url:='https://geusdieajvcnuzgbaygj.supabase.co/functions/v1/ceiling-call-push',body:='{"action":"drain"}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-ceiling-hook',secret),timeout_milliseconds:=20000);
end $$;
revoke all on function ceiling_private.call_push_wake() from public,anon,authenticated;
create function ceiling_private.call_push_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
declare k text;
begin
 if TG_OP='INSERT' then
  if new.caller_id is distinct from auth.uid() then return new;end if;
  k:='call';
 elsif new.status='missed' and old.status='ringing' then k:='missed_call';
 else return new;end if;
 insert into public.ceiling_call_push_queue(call_id,kind) values(new.id,k) on conflict do nothing;
 begin perform ceiling_private.call_push_wake(); exception when others then null;end;
 return new;
end $$;
revoke all on function ceiling_private.call_push_enqueue() from public,anon,authenticated;
create trigger call_push_after_change after insert or update on public.ceiling_calls for each row execute function ceiling_private.call_push_enqueue();
create function ceiling_private.call_rate_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.caller_id is distinct from auth.uid() then raise exception 'Invalid caller';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.caller_id::text,0));
 if exists(select 1 from public.ceiling_calls where caller_id=new.caller_id and created_at>now()-interval '10 seconds') then raise exception 'Зачекайте 10 секунд перед новим дзвінком';end if;
 if (select count(*) from public.ceiling_calls where caller_id=new.caller_id and created_at>now()-interval '1 hour')>=20 then raise exception 'Ліміт дзвінків на годину';end if;
 return new;
end $$;
revoke all on function ceiling_private.call_rate_guard() from public,anon,authenticated;
create trigger call_rate_before_insert before insert on public.ceiling_calls for each row execute function ceiling_private.call_rate_guard();
create function ceiling_private.call_expire() returns void language plpgsql security definer set search_path='' as $$
begin
 update public.ceiling_calls set status='missed' where status='ringing' and created_at<now()-interval '65 seconds';
 if exists(select 1 from public.ceiling_call_push_queue where state='queued') then perform ceiling_private.call_push_wake();end if;
end $$;
revoke all on function ceiling_private.call_expire() from public,anon,authenticated;
select cron.schedule('ceiling-call-push-07631','* * * * *',$job$select ceiling_private.call_expire();$job$);
