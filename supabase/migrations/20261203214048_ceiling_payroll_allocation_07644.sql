alter table public.ceiling_payroll_claims add column if not exists allocated_cents bigint check (allocated_cents>=0);
-- Historic single-object payments can be attributed without estimating.
update public.ceiling_payroll_claims c set allocated_cents=round(p.amount*100)::bigint from public.ceiling_payroll_payments p where p.id=c.payment_id and p.owner_id=c.owner_id and c.allocated_cents is null and (select count(*) from public.ceiling_payroll_claims z where z.payment_id=p.id)=1;
CREATE OR REPLACE FUNCTION public.ceiling_payroll_save_0759(p_worker uuid, p_from date, p_to date, p_paid_on date, p_amount numeric, p_token text, p_values jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_owner uuid:=auth.uid(); v_today date:=(now() AT TIME ZONE 'Europe/Kyiv')::date; v_name text; v_preview jsonb; v_rows jsonb; v_row jsonb; v_value jsonb; v_id uuid; v_base bigint; v_fixed bigint;
BEGIN
 IF v_owner IS NULL OR NOT EXISTS(SELECT 1 FROM public.ceiling_admins WHERE user_id=v_owner) THEN RAISE EXCEPTION 'Access denied'; END IF;
 SELECT name INTO STRICT v_name FROM public.ceiling_staff WHERE owner_id=v_owner AND worker_id=p_worker;
 IF p_paid_on IS NULL OR p_paid_on<p_to OR p_paid_on>v_today OR p_amount IS NULL OR p_amount<0 OR p_amount>999999999999.99 OR p_amount<>round(p_amount,2) OR p_values IS NULL OR jsonb_typeof(p_values)<>'array' THEN RAISE EXCEPTION 'Invalid payment'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text,722));
 PERFORM 1 FROM public.ceiling_workspace WHERE user_id=v_owner FOR UPDATE;
 PERFORM 1 FROM public.ceiling_jobs WHERE owner_id=v_owner ORDER BY project_id FOR UPDATE;
 v_preview:=public.ceiling_payroll_preview_0759(p_worker,p_from,p_to); v_rows:=v_preview->'rows';
 IF p_token IS DISTINCT FROM v_preview->>'token' THEN RAISE EXCEPTION 'Payroll data changed; refresh'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(v_rows) x WHERE coalesce((x->>'worker_days')::integer,0)<1 OR coalesce((x->>'total_days')::integer,0)<(x->>'worker_days')::integer) THEN RAISE EXCEPTION 'Invalid participation days'; END IF;
 IF jsonb_array_length(v_rows)=0 OR jsonb_array_length(v_rows)<>jsonb_array_length(p_values) THEN RAISE EXCEPTION 'No eligible jobs or invalid selection'; END IF;
 INSERT INTO public.ceiling_payroll_payments(owner_id,worker_id,worker_name,period_start,period_end,paid_on,amount) VALUES(v_owner,p_worker,v_name,p_from,p_to,p_paid_on,p_amount) RETURNING id INTO v_id;
 FOR v_row IN SELECT value FROM jsonb_array_elements(v_rows) LOOP
   SELECT x INTO STRICT v_value FROM jsonb_array_elements(p_values) x WHERE x->>'project_id'=v_row->>'project_id';
   v_base:=(v_value->>'base_cents')::bigint; v_fixed:=(v_value->>'fixed_cents')::bigint;
   IF v_base IS NULL OR v_fixed IS NULL OR v_base<0 OR v_fixed<0 OR v_base>99999999999999 OR v_fixed>99999999999999 THEN RAISE EXCEPTION 'Invalid job amount'; END IF;
   IF v_row->>'base_cents' IS NOT NULL AND (v_base<>(v_row->>'base_cents')::bigint OR v_fixed<>(v_row->>'fixed_cents')::bigint) THEN RAISE EXCEPTION 'Job payroll amounts changed'; END IF;
   INSERT INTO public.ceiling_payroll_jobs(owner_id,project_id,completion_day,client_name,team,base_cents,fixed_cents) VALUES(v_owner,v_row->>'project_id',(v_row->>'completion_day')::date,v_row->>'client',v_row->'team',v_base,v_fixed) ON CONFLICT(owner_id,project_id) DO NOTHING;
   INSERT INTO public.ceiling_payroll_claims(owner_id,worker_id,project_id,payment_id) VALUES(v_owner,p_worker,v_row->>'project_id',v_id);
 END LOOP;
 -- Distribute the actual payment, including corrections, using the calculated wage weights.
 WITH weights AS (
  SELECT c.project_id,round(j.base_cents::numeric * coalesce((s.config->'rates'->>p_worker::text)::numeric,0)/100 * (x->>'worker_days')::numeric/(x->>'total_days')::numeric)
   + (j.fixed_cents / jsonb_array_length(j.team)) + CASE WHEN (SELECT count(*) FROM jsonb_array_elements_text(j.team) t(member) WHERE t.member<p_worker::text) < j.fixed_cents % jsonb_array_length(j.team) THEN 1 ELSE 0 END AS weight
  FROM public.ceiling_payroll_claims c JOIN public.ceiling_payroll_jobs j USING(owner_id,project_id)
  JOIN LATERAL (SELECT x FROM jsonb_array_elements(v_rows) x WHERE x->>'project_id'=c.project_id) v ON true
  LEFT JOIN public.ceiling_payroll_settings s ON s.owner_id=c.owner_id
  WHERE c.payment_id=v_id
 ), totals AS (SELECT *,sum(weight) over() as total_weight,count(*) over() as n FROM weights),
 exact AS (SELECT project_id,round(p_amount*100)*CASE WHEN total_weight>0 THEN weight ELSE 1 END / CASE WHEN total_weight>0 THEN total_weight ELSE n END AS share FROM totals),
 floored AS (SELECT project_id,floor(share)::bigint AS amount,share-floor(share) AS fraction FROM exact),
 ranked AS (SELECT *,row_number() over(order by fraction desc,project_id) AS rn,sum(amount) over() AS allocated FROM floored)
 UPDATE public.ceiling_payroll_claims c SET allocated_cents=r.amount+CASE WHEN r.rn<=round(p_amount*100)-r.allocated THEN 1 ELSE 0 END FROM ranked r WHERE c.payment_id=v_id AND c.project_id=r.project_id;
 IF (SELECT sum(allocated_cents) FROM public.ceiling_payroll_claims WHERE payment_id=v_id) IS DISTINCT FROM round(p_amount*100) THEN RAISE EXCEPTION 'Payroll allocation mismatch'; END IF;
 RETURN v_id;
END; $function$
;
create or replace function public.ceiling_payroll_finance_07644()
returns jsonb language plpgsql security definer set search_path to '' as $$
declare o uuid:=auth.uid(); result jsonb;
begin
 if o is null or not exists(select 1 from public.ceiling_admins where user_id=o) then raise exception 'Access denied'; end if;
 select jsonb_build_object(
 'allocations',coalesce((select jsonb_agg(jsonb_build_object('payment_id',c.payment_id,'project_id',c.project_id,'day',j.completion_day,'cents',c.allocated_cents,'client',j.client_name,'worker_name',p.worker_name)) from public.ceiling_payroll_claims c join public.ceiling_payroll_jobs j using(owner_id,project_id) join public.ceiling_payroll_payments p on p.id=c.payment_id and p.owner_id=c.owner_id where c.owner_id=o),'[]'::jsonb),
 'pending',coalesce((select jsonb_agg(jsonb_build_object('project_id',q.project_id,'day',q.day,'client',q.client)) from (
 select j.project_id,coalesce(f.completion_day,(j.completed_at at time zone 'Europe/Kyiv')::date) as day,coalesce(f.client_name,j.payload->>'client',j.project_id) as client
 from public.ceiling_jobs j left join public.ceiling_payroll_jobs f using(owner_id,project_id)
 where j.owner_id=o and coalesce(f.completion_day,(j.completed_at at time zone 'Europe/Kyiv')::date) is not null
 and (not exists(select 1 from public.ceiling_participation t where t.owner_id=o and t.project_id=j.project_id) or exists(select 1 from public.ceiling_participation t where t.owner_id=o and t.project_id=j.project_id and not exists(select 1 from public.ceiling_payroll_claims c where c.owner_id=o and c.project_id=j.project_id and c.worker_id=t.worker_id)))
 ) q),'[]'::jsonb)
 ) into result;return result;
end $$;
revoke all on function public.ceiling_payroll_finance_07644() from public,anon;
grant execute on function public.ceiling_payroll_finance_07644() to authenticated;
