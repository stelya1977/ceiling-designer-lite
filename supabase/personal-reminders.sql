-- Personal reminders: independent from project data and the project reminder scheduler.
create table public.ceiling_personal_reminders (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.ceiling_admins(user_id) on delete cascade,
 message text not null check (char_length(btrim(message)) between 1 and 500),
 due_local timestamp without time zone not null,
 state text not null default 'pending' check (state in ('pending','sent')),
 created_at timestamptz not null default now()
);
create index ceiling_personal_reminders_owner_state on public.ceiling_personal_reminders(owner_id,state,due_local);
create index ceiling_personal_reminders_pending_due on public.ceiling_personal_reminders(due_local) where state='pending';
alter table public.ceiling_personal_reminders enable row level security;
revoke all on public.ceiling_personal_reminders from public, anon, authenticated;
grant select, delete on public.ceiling_personal_reminders to authenticated;
grant insert(owner_id,message,due_local), update(message,due_local) on public.ceiling_personal_reminders to authenticated;
create policy personal_reminder_read on public.ceiling_personal_reminders for select to authenticated using ((select auth.uid())=owner_id);
create policy personal_reminder_insert on public.ceiling_personal_reminders for insert to authenticated with check ((select auth.uid())=owner_id and state='pending' and (due_local at time zone 'Europe/Kyiv')>now());
create policy personal_reminder_update on public.ceiling_personal_reminders for update to authenticated using ((select auth.uid())=owner_id and state='pending') with check ((select auth.uid())=owner_id and state='pending' and (due_local at time zone 'Europe/Kyiv')>now());
create policy personal_reminder_delete on public.ceiling_personal_reminders for delete to authenticated using ((select auth.uid())=owner_id);
alter table public.ceiling_owner_notices drop constraint ceiling_owner_notices_kind_check, add constraint ceiling_owner_notices_kind_check check (kind in ('attendance','completed','payment','measurement','installation','test','personal'));
alter table public.ceiling_owner_push_devices drop constraint ceiling_owner_push_devices_kinds_check, add constraint ceiling_owner_push_devices_kinds_check check (kinds <@ array['attendance','completed','payment','measurement','installation','chat','personal']::text[]);
create function public.ceiling_personal_reminder_tick() returns integer
language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
 with due as (
  select id,owner_id,message,due_local from public.ceiling_personal_reminders
  where state='pending' and due_local<=now() at time zone 'Europe/Kyiv'
  order by due_local limit 200 for update skip locked
 ), queued as (
  insert into public.ceiling_owner_notices(owner_id,kind,title,body,event_key)
  select owner_id,'personal','Особисте нагадування',message,'personal-reminder:'||id::text from due
  on conflict(owner_id,event_key) do nothing returning id
 )
 update public.ceiling_personal_reminders r set state='sent' from due where r.id=due.id;
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.ceiling_personal_reminder_tick() from public,anon,authenticated;
select cron.schedule('ceiling-personal-reminders','* * * * *','select public.ceiling_personal_reminder_tick()');
