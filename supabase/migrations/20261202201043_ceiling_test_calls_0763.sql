begin;
create table public.ceiling_calls (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.ceiling_admins(user_id) on delete cascade,
 caller_id uuid not null default auth.uid(),
 callee_id uuid not null,
 mode text not null check(mode in ('video','audio')),
 status text not null default 'ringing' check(status in ('ringing','accepted','declined','ended','missed')),
 offer jsonb, answer jsonb,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(caller_id<>callee_id),
 check(caller_id=owner_id or callee_id=owner_id),
 check(offer is null or (offer->>'type'='offer' and length(offer->>'sdp') between 1 and 65536)),
 check(answer is null or (answer->>'type'='answer' and length(answer->>'sdp') between 1 and 65536))
);
create index ceiling_calls_callee on public.ceiling_calls(callee_id,created_at desc);
create index ceiling_calls_caller on public.ceiling_calls(caller_id,created_at desc);
alter table public.ceiling_calls enable row level security;
revoke all on public.ceiling_calls from public,anon,authenticated;
grant select on public.ceiling_calls to authenticated;
grant insert(owner_id,callee_id,mode,offer),update(status,answer) on public.ceiling_calls to authenticated;
create policy calls_read on public.ceiling_calls for select to authenticated using(auth.uid() in (caller_id,callee_id) and public.ceiling_chat_member(owner_id));
create policy calls_insert on public.ceiling_calls for insert to authenticated with check(caller_id=auth.uid() and public.ceiling_chat_member(owner_id) and status='ringing' and offer is not null and answer is null and (callee_id=owner_id or exists(select 1 from public.ceiling_staff s where s.owner_id=ceiling_calls.owner_id and s.worker_id=callee_id and s.active)));
create policy calls_update on public.ceiling_calls for update to authenticated using(auth.uid() in (caller_id,callee_id) and public.ceiling_chat_member(owner_id)) with check(auth.uid() in (caller_id,callee_id) and public.ceiling_chat_member(owner_id));
create function public.ceiling_call_transition() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.status='ringing' then
  if new.status='accepted' then
   if auth.uid()<>old.callee_id or old.created_at<now()-interval '90 seconds' or new.answer is null then raise exception 'Call cannot be accepted';end if;
  elsif new.status='declined' then
   if auth.uid()<>old.callee_id then raise exception 'Only recipient may decline';end if;
  elsif new.status='missed' then
   if old.created_at>now()-interval '60 seconds' then raise exception 'Call still ringing';end if;
  elsif new.status<>'ended' then raise exception 'Invalid call transition';end if;
 elsif old.status='accepted' then
  if new.status<>'ended' then raise exception 'Invalid call transition';end if;
 else raise exception 'Call already finished';end if;
 if new.status in ('declined','ended','missed') then new.offer:=null;new.answer:=null;end if;
 new.updated_at:=now();return new;
end $$;
revoke all on function public.ceiling_call_transition() from public,anon;
grant execute on function public.ceiling_call_transition() to authenticated;
create trigger ceiling_call_transition before update on public.ceiling_calls for each row execute function public.ceiling_call_transition();
commit;
