create table public.ceiling_turn_rate (uid uuid primary key, window_start timestamptz not null default now(), requests integer not null default 1);
alter table public.ceiling_turn_rate enable row level security;
revoke all on public.ceiling_turn_rate from public,anon,authenticated;
grant select,insert,update on public.ceiling_turn_rate to service_role;
create function public.ceiling_turn_take(p_uid uuid) returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 insert into public.ceiling_turn_rate(uid) values(p_uid)
 on conflict(uid) do update set window_start=case when ceiling_turn_rate.window_start<now()-interval '1 hour' then now() else ceiling_turn_rate.window_start end, requests=case when ceiling_turn_rate.window_start<now()-interval '1 hour' then 1 else least(ceiling_turn_rate.requests+1,21) end returning requests into n;
 return n<=20;
end $$;
revoke all on function public.ceiling_turn_take(uuid) from public,anon,authenticated;
grant execute on function public.ceiling_turn_take(uuid) to service_role;
