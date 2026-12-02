create or replace function public.ceiling_publish_job_v36(p_project_id text,p_payload jsonb,p_balance numeric,p_workers uuid[],p_final numeric,p_project jsonb)
returns void language plpgsql security invoker set search_path to '' as $$
declare v_owner uuid:=auth.uid(); v_workers uuid[]; v_job record; v_payload jsonb;
begin
 if v_owner is null or not exists(select 1 from public.ceiling_admins where user_id=v_owner) then raise exception 'Access denied'; end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid job'; end if;
 perform 1 from public.ceiling_workspace where user_id=v_owner for update;
 select completed_at,paid_at,payload into v_job from public.ceiling_jobs where owner_id=v_owner and project_id=p_project_id for update;
 if found and v_job.completed_at is not null then
  select array_agg(worker_id order by worker_id) into v_workers from public.ceiling_job_workers where owner_id=v_owner and project_id=p_project_id;
  v_payload:=p_payload||jsonb_build_object('allWorkers',coalesce(v_job.payload->'allWorkers','false'::jsonb));
 else
  select array_agg(distinct w order by w) into v_workers from unnest(p_workers) as u(w);
  v_payload:=p_payload||jsonb_build_object('allWorkers',false);
 end if;
 if coalesce(cardinality(v_workers),0)=0 then raise exception 'Select at least one worker'; end if;
 perform public.ceiling_publish_job_v18(p_project_id,v_payload,p_balance,v_workers,p_final,p_project);
end $$;
revoke all on function public.ceiling_publish_job_v36(text,jsonb,numeric,uuid[],numeric,jsonb) from public,anon;
grant execute on function public.ceiling_publish_job_v36(text,jsonb,numeric,uuid[],numeric,jsonb) to authenticated;
-- Keep participation protection for explicitly assigned teams as well as legacy broadcast jobs.
create or replace function public.ceiling_broadcast_participation_guard()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
 if auth.uid() is not null and auth.uid()<>old.owner_id
 and not exists(select 1 from public.ceiling_participation p where p.owner_id=old.owner_id and p.project_id=old.project_id and p.worker_id=auth.uid()) then
  raise exception 'Mark participation first';
 end if;
 return new;
end $$;
-- Old clients cannot silently expand an already explicitly assigned team.
create or replace function public.ceiling_publish_job_v35(p_project_id text,p_payload jsonb,p_balance numeric,p_final numeric,p_project jsonb)
returns void language plpgsql security invoker set search_path to '' as $$
declare v_owner uuid:=auth.uid();v_workers uuid[];v_job record;v_payload jsonb;
begin
 if v_owner is null or not exists(select 1 from public.ceiling_admins where user_id=v_owner) then raise exception 'Access denied';end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid job';end if;
 perform 1 from public.ceiling_workspace where user_id=v_owner for update;
 select completed_at,paid_at,payload into v_job from public.ceiling_jobs where owner_id=v_owner and project_id=p_project_id for update;
 if found and (v_job.completed_at is not null or v_job.payload->'allWorkers'='false'::jsonb) then
  select array_agg(worker_id order by worker_id) into v_workers from public.ceiling_job_workers where owner_id=v_owner and project_id=p_project_id;
  v_payload:=p_payload||jsonb_build_object('allWorkers',coalesce(v_job.payload->'allWorkers','false'::jsonb));
 else
  select array_agg(worker_id order by worker_id) into v_workers from public.ceiling_staff where owner_id=v_owner and active;
  v_payload:=p_payload||jsonb_build_object('allWorkers',true);
 end if;
 if coalesce(cardinality(v_workers),0)=0 then raise exception 'No active workers';end if;
 perform public.ceiling_publish_job_v18(p_project_id,v_payload,p_balance,v_workers,p_final,p_project);
end $$;
