CREATE OR REPLACE FUNCTION public.ceiling_complete_job_h1(p_owner_id uuid, p_project_id text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  u uuid:=auth.uid(); ps jsonb; p jsonb; idx bigint; done_at timestamptz; paid_at_new timestamptz;
  b numeric; snap jsonb; now_at timestamptz:=now();
BEGIN
  IF u IS NULL OR NOT EXISTS(SELECT 1 FROM public.ceiling_job_workers w JOIN public.ceiling_staff s ON s.owner_id=w.owner_id AND s.worker_id=w.worker_id WHERE w.owner_id=p_owner_id AND w.project_id=p_project_id AND w.worker_id=u AND s.active) THEN RAISE EXCEPTION 'Access denied'; END IF;
  SELECT projects INTO STRICT ps FROM public.ceiling_workspace WHERE user_id=p_owner_id FOR UPDATE;
  SELECT completed_at,paid_at INTO STRICT done_at,paid_at_new FROM public.ceiling_jobs WHERE owner_id=p_owner_id AND project_id=p_project_id FOR UPDATE;
  PERFORM 1 FROM public.ceiling_job_workers w JOIN public.ceiling_staff s ON s.owner_id=w.owner_id AND s.worker_id=w.worker_id WHERE w.owner_id=p_owner_id AND w.project_id=p_project_id AND w.worker_id=u AND s.active FOR SHARE OF s,w;
  IF NOT FOUND THEN RAISE EXCEPTION 'Access denied'; END IF;
  IF paid_at_new IS NOT NULL OR EXISTS(SELECT 1 FROM public.ceiling_worker_receipts WHERE owner_id=p_owner_id AND project_id=p_project_id) THEN RETURN 0; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.ceiling_participation a WHERE a.owner_id=p_owner_id AND a.project_id=p_project_id AND a.worker_id=u) THEN RAISE EXCEPTION 'Mark participation first'; END IF;
  SELECT x,ord INTO STRICT p,idx FROM jsonb_array_elements(ps) WITH ORDINALITY a(x,ord) WHERE x->>'id'=p_project_id;
  IF p->>'archivedAt' IS NOT NULL AND p->>'completedAt' IS NULL THEN RAISE EXCEPTION 'Job is closed'; END IF;
  done_at:=coalesce(done_at,nullif(p->>'completedAt','')::timestamptz,now_at);
  IF p->>'completedAt' IS NULL OR p->>'archivedAt' IS NULL OR p->>'status' IS DISTINCT FROM 'Виконано' THEN
    p:=p||jsonb_build_object('status','Виконано','previousStatus',CASE WHEN p->>'status'='Виконано' THEN p->>'previousStatus' ELSE p->>'status' END,
      'completedAt',to_char(done_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'archivedAt',to_char(done_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
    UPDATE public.ceiling_workspace SET projects=jsonb_set(ps,ARRAY[(idx-1)::text],p,false),revision=revision+1,updated_at=now_at WHERE user_id=p_owner_id;
  END IF;
  UPDATE public.ceiling_jobs SET completed_at=done_at WHERE owner_id=p_owner_id AND project_id=p_project_id AND completed_at IS NULL;
  SELECT balance,project_snapshot INTO b,snap FROM public.ceiling_job_balances WHERE owner_id=p_owner_id AND project_id=p_project_id FOR UPDATE;
  IF NOT FOUND OR snap IS NULL OR snap IS DISTINCT FROM (p-ARRAY['status','archivedAt','completedAt','previousStatus']) THEN RETURN NULL; END IF;
  RETURN b;
END $function$;

CREATE OR REPLACE FUNCTION public.ceiling_save_workspace_jobs_h1(p_revision bigint, p_projects jsonb, p_catalog jsonb, p_jobs jsonb)
 RETURNS TABLE(revision bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  u uuid:=auth.uid(); old_projects jsonb; actual_revision bigint;
  j record; p jsonb; old_p jsonb; q jsonb; new_payload jsonb;
  b numeric; tot numeric; fin numeric; dep numeric; old_fin numeric;
  done_at timestamptz; paid_at_new timestamptz; snap jsonb; now_at timestamptz:=now();
  workflow_keys text[]:=ARRAY['status','archivedAt','completedAt','previousStatus'];
BEGIN
  IF u IS NULL OR NOT EXISTS(SELECT 1 FROM public.ceiling_admins a WHERE a.user_id=u) THEN RAISE EXCEPTION 'Access denied'; END IF;
  IF jsonb_typeof(p_projects) IS DISTINCT FROM 'array' OR jsonb_typeof(p_catalog) IS DISTINCT FROM 'array' OR jsonb_typeof(p_jobs) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid workspace'; END IF;
  SELECT w.projects,w.revision INTO old_projects,actual_revision FROM public.ceiling_workspace w WHERE w.user_id=u FOR UPDATE;
  IF NOT FOUND OR actual_revision IS DISTINCT FROM p_revision THEN RETURN; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_projects) a WHERE nullif(a->>'id','') IS NULL)
     OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_projects) a GROUP BY a->>'id' HAVING count(*)>1)
     OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_jobs) a GROUP BY a->>'project_id' HAVING count(*)>1) THEN RAISE EXCEPTION 'Invalid project identifiers'; END IF;
  FOR j IN SELECT x.owner_id,x.project_id,x.payload,x.completed_at,x.paid_at
           FROM public.ceiling_jobs x WHERE x.owner_id=u ORDER BY x.project_id FOR UPDATE
  LOOP
    SELECT a INTO p FROM jsonb_array_elements(p_projects) a WHERE a->>'id'=j.project_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'A published project is missing; synchronize first'; END IF;
    SELECT a INTO old_p FROM jsonb_array_elements(old_projects) a WHERE a->>'id'=j.project_id;
    IF EXISTS(SELECT 1 FROM public.ceiling_worker_receipts r WHERE r.owner_id=u AND r.project_id=j.project_id) THEN
      IF p->>'completedAt' IS NULL OR p->>'archivedAt' IS NULL THEN RAISE EXCEPTION 'Worker payment is recorded in cloud; completed project cannot be reopened'; END IF;
      CONTINUE;
    END IF;
    SELECT a INTO q FROM jsonb_array_elements(p_jobs) a WHERE a->>'project_id'=j.project_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Job changed; synchronize again'; END IF;
    IF jsonb_typeof(q->'balance') IS DISTINCT FROM 'number' OR jsonb_typeof(q->'total') IS DISTINCT FROM 'number' OR jsonb_typeof(q->'final') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid job amount'; END IF;
    b:=(q->>'balance')::numeric; tot:=(q->>'total')::numeric; fin:=(q->>'final')::numeric;
    dep:=CASE WHEN coalesce(replace(p->>'deposit',',','.'),'') ~ '^[0-9]+([.][0-9]+)?$' THEN (replace(p->>'deposit',',','.'))::numeric ELSE 0 END;
    old_fin:=CASE WHEN coalesce(old_p->>'finalPayment','') ~ '^[0-9]+([.][0-9]+)?$' THEN (old_p->>'finalPayment')::numeric ELSE 0 END;
    IF least(b,tot,fin,dep)<0 OR greatest(b,tot,fin,dep)>9999999999.99 OR b<>round(b,2) OR tot<>round(tot,2) OR fin<>round(fin,2)
      OR abs(b-greatest(0,tot-dep-fin))>0.005 THEN RAISE EXCEPTION 'Invalid job balance'; END IF;
    IF fin IS DISTINCT FROM round((CASE WHEN coalesce(p->>'finalPayment','') ~ '^[0-9]+([.][0-9]+)?$' THEN (p->>'finalPayment')::numeric ELSE 0 END),2) THEN RAISE EXCEPTION 'Payment changed; synchronize first'; END IF;
    done_at:=j.completed_at; paid_at_new:=j.paid_at;
    IF p->>'status'='Виконано' AND nullif(p->>'completedAt','') IS NOT NULL AND nullif(p->>'archivedAt','') IS NOT NULL THEN
      done_at:=coalesce(done_at,(p->>'completedAt')::timestamptz);
    ELSIF j.completed_at IS NOT NULL AND old_p->>'completedAt' IS NOT NULL AND p->>'completedAt' IS NULL THEN
      IF j.paid_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.ceiling_payroll_jobs f WHERE f.owner_id=u AND f.project_id=j.project_id) THEN RAISE EXCEPTION 'Paid or payroll-settled job cannot be reopened'; END IF;
      done_at:=NULL;
    END IF;
    IF j.paid_at IS NOT NULL THEN
      -- Only explicit cancellation of the owner's final payment may reopen collection.
      IF old_fin>0 AND fin=0 AND p->'finalParts'='[]'::jsonb AND old_p->'finalParts' IS DISTINCT FROM p->'finalParts' THEN paid_at_new:=NULL;
      ELSE CONTINUE; END IF;
    END IF;
    IF done_at IS NOT NULL AND tot>0 AND b=0 THEN paid_at_new:=coalesce(paid_at_new,now_at); END IF;
    IF jsonb_typeof(q->'payload')='object' THEN
      new_payload:=(q->'payload')||jsonb_build_object('installationDate',coalesce(j.payload->>'installationDate',''),'allWorkers',coalesce(j.payload->'allWorkers','false'::jsonb));
      snap:=p-workflow_keys;
    ELSE
      new_payload:=j.payload;
      snap:=NULL;
    END IF;
    UPDATE public.ceiling_jobs x SET payload=new_payload,completed_at=done_at,paid_at=paid_at_new
      WHERE x.owner_id=u AND x.project_id=j.project_id AND (x.payload IS DISTINCT FROM new_payload OR x.completed_at IS DISTINCT FROM done_at OR x.paid_at IS DISTINCT FROM paid_at_new);
    INSERT INTO public.ceiling_job_balances(owner_id,project_id,balance,project_snapshot)
      VALUES(u,j.project_id,CASE WHEN paid_at_new IS NOT NULL THEN 0 ELSE b END,snap)
      ON CONFLICT(owner_id,project_id) DO UPDATE SET balance=excluded.balance,project_snapshot=excluded.project_snapshot;
  END LOOP;
  UPDATE public.ceiling_workspace w SET projects=p_projects,catalog=p_catalog,revision=actual_revision+1,updated_at=now_at WHERE w.user_id=u;
  RETURN QUERY SELECT actual_revision+1;
END $function$;
REVOKE ALL ON FUNCTION public.ceiling_save_workspace_jobs_h1(bigint,jsonb,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ceiling_save_workspace_jobs_h1(bigint,jsonb,jsonb,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.ceiling_complete_job_h1(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ceiling_complete_job_h1(uuid,text) TO authenticated;
