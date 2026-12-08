alter table public.ceiling_jobs add column if not exists mounting_pauses jsonb not null default '[]'::jsonb check (jsonb_typeof(mounting_pauses)='array');
create or replace function public.ceiling_set_mounting_pause(p_project_id text,p_pause boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); d date:=(now() at time zone 'Europe/Kyiv')::date; a jsonb; n integer; last_pause jsonb; start_day date;
begin
 if u is null or p_pause is null or not exists(select 1 from public.ceiling_admins where user_id=u) then raise exception 'Access denied'; end if;
 select mounting_pauses into a from public.ceiling_jobs where owner_id=u and project_id=p_project_id and completed_at is null and paid_at is null for update;
 if not found then raise exception 'Job is closed or unavailable'; end if;
 n:=jsonb_array_length(a); last_pause:=a->(n-1);
 if p_pause then
   if n>0 and last_pause->>'to' is null then return a; end if;
   start_day:=d;
   if exists(select 1 from public.ceiling_participation where owner_id=u and project_id=p_project_id and work_day=d) then start_day:=d+1; end if;
   a:=a||jsonb_build_array(jsonb_build_object('from',start_day,'to',null));
 elsif n>0 and last_pause->>'to' is null then
   a:=jsonb_set(a,array[(n-1)::text,'to'],to_jsonb(greatest(d,(last_pause->>'from')::date)));
 end if;
 update public.ceiling_jobs set mounting_pauses=a where owner_id=u and project_id=p_project_id;
 return a;
end $$;
revoke all on function public.ceiling_set_mounting_pause(text,boolean) from public,anon;
grant execute on function public.ceiling_set_mounting_pause(text,boolean) to authenticated;
