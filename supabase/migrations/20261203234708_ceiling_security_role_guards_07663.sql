revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
alter policy "Owner manages staff" on public.ceiling_staff using (auth.uid()=owner_id and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid())) with check (auth.uid()=owner_id and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid()));
alter policy "Owner manages jobs" on public.ceiling_jobs using (auth.uid()=owner_id and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid())) with check (auth.uid()=owner_id and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid()));
alter policy "Owner assigns workers" on public.ceiling_job_workers using (auth.uid()=owner_id and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid())) with check (auth.uid()=owner_id and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid()));
alter policy "Owner manages balances" on public.ceiling_job_balances using (auth.uid()=owner_id and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid())) with check (auth.uid()=owner_id and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid()));
alter policy "Owner payroll settings" on public.ceiling_payroll_settings using (auth.uid()=owner_id and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid()));
-- Legacy clients must use exactly the same participation checks as current clients.
create or replace function public.ceiling_complete_job(p_owner_id uuid,p_project_id text)
returns numeric language sql security invoker set search_path='' as $fn$
 select public.ceiling_complete_job_h1(p_owner_id,p_project_id);
$fn$;
revoke execute on function public.ceiling_complete_job(uuid,text) from public,anon;
grant execute on function public.ceiling_complete_job(uuid,text) to authenticated;
