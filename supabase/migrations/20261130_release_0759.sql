-- Ceiling Designer 0.7.59: additive production migration. Apply to verified production only.
DO $release_guard$
BEGIN
 IF to_regclass('public.ceiling_workspace') IS NULL
 OR to_regprocedure('public.ceiling_save_workspace_jobs_h1(bigint,jsonb,jsonb,jsonb)') IS NULL
 OR to_regprocedure('public.ceiling_complete_job_h1(uuid,text)') IS NULL
 OR NOT EXISTS (SELECT 1 FROM public.ceiling_admins) THEN
 RAISE EXCEPTION 'STOP: production baseline or 0.7.58-hotfix.1 missing'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'ceiling\_%' ESCAPE '\') <> 20 THEN RAISE EXCEPTION 'STOP: expected original 20 tables'; END IF;
END;
$release_guard$;
-- SQL_0759_DOCUMENTS_DRAFT.sql
-- DRAFT: stage and test before production. Owner-only settings.

CREATE TABLE IF NOT EXISTS public.ceiling_company_documents (
 owner_id uuid PRIMARY KEY REFERENCES public.ceiling_admins(user_id),
 profile jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(profile)='object' AND octet_length(profile::text)<=370000)
);
ALTER TABLE public.ceiling_company_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ceiling_company_documents FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.ceiling_company_documents TO authenticated;
DROP POLICY IF EXISTS "Own company documents" ON public.ceiling_company_documents;
CREATE POLICY "Own company documents" ON public.ceiling_company_documents FOR ALL TO authenticated
 USING(owner_id=auth.uid() AND EXISTS(SELECT 1 FROM public.ceiling_admins a WHERE a.user_id=auth.uid()))
 WITH CHECK(owner_id=auth.uid() AND EXISTS(SELECT 1 FROM public.ceiling_admins a WHERE a.user_id=auth.uid()));

-- SQL_0759_OWNER_NOTICES_DRAFT.sql
-- DRAFT: test against a separate Supabase project before deploying. No live changes made.

CREATE TABLE IF NOT EXISTS public.ceiling_owner_notices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid NOT NULL REFERENCES public.ceiling_admins(user_id),
 kind text NOT NULL CHECK(kind IN ('attendance','completed','payment','measurement','installation')),
 title text NOT NULL,body text NOT NULL,project_id text, event_key text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),read_at timestamptz,
 UNIQUE(owner_id,event_key)
);
CREATE INDEX IF NOT EXISTS ceiling_owner_notices_recent ON public.ceiling_owner_notices(owner_id,created_at DESC);
ALTER TABLE public.ceiling_owner_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ceiling_owner_notices FROM PUBLIC,anon,authenticated;
GRANT SELECT,UPDATE(read_at) ON public.ceiling_owner_notices TO authenticated;
DROP POLICY IF EXISTS ceiling_owner_notice_read ON public.ceiling_owner_notices;
CREATE POLICY ceiling_owner_notice_read ON public.ceiling_owner_notices FOR SELECT TO authenticated USING(owner_id=auth.uid());
DROP POLICY IF EXISTS ceiling_owner_notice_mark ON public.ceiling_owner_notices;
CREATE POLICY ceiling_owner_notice_mark ON public.ceiling_owner_notices FOR UPDATE TO authenticated USING(owner_id=auth.uid()) WITH CHECK(owner_id=auth.uid());
CREATE OR REPLACE FUNCTION public.ceiling_owner_notice_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_name text; v_team text;
BEGIN
 IF TG_TABLE_NAME='ceiling_attendance' THEN
  INSERT INTO public.ceiling_owner_notices(owner_id,kind,title,body,event_key,created_at) VALUES(NEW.owner_id,'attendance',NEW.worker_name||' — на роботі','Відмітився о '||to_char(NEW.checked_at AT TIME ZONE 'Europe/Kyiv','HH24:MI'),'attendance:'||NEW.worker_id||':'||NEW.work_day,NEW.checked_at) ON CONFLICT DO NOTHING;
 ELSIF TG_TABLE_NAME='ceiling_jobs' THEN
  IF OLD.completed_at IS NULL AND NEW.completed_at IS NOT NULL THEN
   v_name:=coalesce(nullif(NEW.payload->>'objectName',''),nullif(NEW.payload->>'client',''),NEW.project_id);
   SELECT string_agg(DISTINCT s.name,', ' ORDER BY s.name) INTO v_team FROM public.ceiling_participation p JOIN public.ceiling_staff s ON s.owner_id=p.owner_id AND s.worker_id=p.worker_id WHERE p.owner_id=NEW.owner_id AND p.project_id=NEW.project_id;
   INSERT INTO public.ceiling_owner_notices(owner_id,kind,title,body,project_id,event_key,created_at) VALUES(NEW.owner_id,'completed','Об’єкт завершено',v_name||coalesce(' · '||v_team,''),NEW.project_id,'completed:'||NEW.project_id||':'||NEW.completed_at,NEW.completed_at) ON CONFLICT DO NOTHING;
  END IF;
 ELSIF TG_TABLE_NAME='ceiling_worker_receipts' THEN
  INSERT INTO public.ceiling_owner_notices(owner_id,kind,title,body,project_id,event_key,created_at) VALUES(NEW.owner_id,'payment','Отримано оплату',NEW.client_name||' · '||NEW.amount||' грн · '||NEW.worker_name,NEW.project_id,'payment:'||NEW.project_id,NEW.collected_at) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ceiling_owner_notice_event() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS ceiling_owner_attendance_notice ON public.ceiling_attendance;
CREATE TRIGGER ceiling_owner_attendance_notice AFTER INSERT ON public.ceiling_attendance FOR EACH ROW EXECUTE FUNCTION public.ceiling_owner_notice_event();
DROP TRIGGER IF EXISTS ceiling_owner_completed_notice ON public.ceiling_jobs;
CREATE TRIGGER ceiling_owner_completed_notice AFTER UPDATE OF completed_at ON public.ceiling_jobs FOR EACH ROW EXECUTE FUNCTION public.ceiling_owner_notice_event();
DROP TRIGGER IF EXISTS ceiling_owner_payment_notice ON public.ceiling_worker_receipts;
CREATE TRIGGER ceiling_owner_payment_notice AFTER INSERT ON public.ceiling_worker_receipts FOR EACH ROW EXECUTE FUNCTION public.ceiling_owner_notice_event();
CREATE TABLE IF NOT EXISTS public.ceiling_owner_reminders (
 owner_id uuid NOT NULL REFERENCES public.ceiling_admins(user_id),project_id text NOT NULL,kind text NOT NULL CHECK(kind IN ('measurement','installation')),
 event_day date NOT NULL,event_time time NOT NULL,mode text NOT NULL CHECK(mode IN ('day','morning','two','one','custom')),
 custom_at timestamp,due_at timestamptz NOT NULL,state text NOT NULL CHECK(state IN ('pending','sent','cancelled')),
 revision uuid NOT NULL DEFAULT gen_random_uuid(),PRIMARY KEY(owner_id,project_id,kind)
);
ALTER TABLE public.ceiling_owner_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ceiling_owner_reminders FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.ceiling_owner_reminders TO authenticated;
DROP POLICY IF EXISTS ceiling_owner_reminder_read ON public.ceiling_owner_reminders;
CREATE POLICY ceiling_owner_reminder_read ON public.ceiling_owner_reminders FOR SELECT TO authenticated USING(owner_id=auth.uid());
CREATE INDEX IF NOT EXISTS ceiling_owner_reminder_pending ON public.ceiling_owner_reminders(due_at) WHERE state='pending';
CREATE OR REPLACE FUNCTION public.ceiling_owner_due(p_day date,p_time time,p_mode text,p_custom timestamp) RETURNS timestamptz LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT (CASE p_mode WHEN 'day' THEN p_day+p_time-interval '1 day' WHEN 'morning' THEN p_day+time '08:00' WHEN 'two' THEN p_day+p_time-interval '2 hours' WHEN 'one' THEN p_day+p_time-interval '1 hour' WHEN 'custom' THEN p_custom ELSE NULL END) AT TIME ZONE 'Europe/Kyiv'
$$;
-- Only the authenticated owner may create reminders, and only for an existing active project.
CREATE OR REPLACE FUNCTION public.ceiling_owner_set_reminder(p_project text,p_kind text,p_day date,p_time time,p_mode text,p_custom timestamp) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid(); v_project jsonb; v_date text; v_due timestamptz;
BEGIN
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM public.ceiling_admins WHERE user_id=uid) THEN RAISE EXCEPTION 'Access denied'; END IF;
 SELECT p INTO v_project FROM public.ceiling_workspace w CROSS JOIN LATERAL jsonb_array_elements(w.projects) p WHERE w.user_id=uid AND p->>'id'=p_project LIMIT 1;
 IF v_project IS NULL OR (nullif(v_project->>'archivedAt','') IS NOT NULL OR v_project->>'status'='Відмовлено') THEN RAISE EXCEPTION 'Active project not found'; END IF;
 IF p_kind='measurement' THEN v_date:=v_project->>'measurementDate'; ELSIF p_kind='installation' THEN SELECT payload->>'installationDate' INTO v_date FROM public.ceiling_jobs WHERE owner_id=uid AND project_id=p_project AND completed_at IS NULL AND paid_at IS NULL; ELSE RAISE EXCEPTION 'Invalid reminder kind'; END IF;
 IF p_day IS NULL OR v_date IS DISTINCT FROM p_day::text THEN RAISE EXCEPTION 'Дата змінилася. Онови об’єкт.'; END IF;
 v_due:=public.ceiling_owner_due(p_day,p_time,p_mode,p_custom);
 IF v_due IS NULL OR v_due<=now() OR v_due>((p_day+p_time) AT TIME ZONE 'Europe/Kyiv') THEN RAISE EXCEPTION 'Нагадування має бути в майбутньому до події'; END IF;
 INSERT INTO public.ceiling_owner_reminders(owner_id,project_id,kind,event_day,event_time,mode,custom_at,due_at,state) VALUES(uid,p_project,p_kind,p_day,p_time,p_mode,p_custom,v_due,'pending') ON CONFLICT(owner_id,project_id,kind) DO UPDATE SET event_day=excluded.event_day,event_time=excluded.event_time,mode=excluded.mode,custom_at=excluded.custom_at,due_at=excluded.due_at,state='pending',revision=gen_random_uuid();
END $$;
CREATE OR REPLACE FUNCTION public.ceiling_owner_cancel_reminder(p_project text,p_kind text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ UPDATE public.ceiling_owner_reminders SET state='cancelled' WHERE owner_id=auth.uid() AND project_id=p_project AND kind=p_kind AND state='pending' $$;
REVOKE ALL ON FUNCTION public.ceiling_owner_set_reminder(text,text,date,time,text,timestamp),public.ceiling_owner_cancel_reminder(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ceiling_owner_set_reminder(text,text,date,time,text,timestamp),public.ceiling_owner_cancel_reminder(text,text) TO authenticated;
-- Scheduler revalidates all pending rows before delivery. Rescheduled relative reminders move; custom ones cancel.
CREATE OR REPLACE FUNCTION public.ceiling_owner_reminder_tick() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r record; p jsonb; v_date text; v_day date; v_due timestamptz; n integer:=0;
BEGIN
 FOR r IN SELECT * FROM public.ceiling_owner_reminders WHERE state='pending' FOR UPDATE SKIP LOCKED LOOP
  p:=NULL; v_date:=NULL;
  SELECT x INTO p FROM public.ceiling_workspace w CROSS JOIN LATERAL jsonb_array_elements(w.projects) x WHERE w.user_id=r.owner_id AND x->>'id'=r.project_id LIMIT 1;
  IF p IS NOT NULL AND nullif(p->>'archivedAt','') IS NULL AND coalesce(p->>'status','')<>'Відмовлено' THEN
   IF r.kind='measurement' THEN v_date:=p->>'measurementDate'; ELSE SELECT payload->>'installationDate' INTO v_date FROM public.ceiling_jobs WHERE owner_id=r.owner_id AND project_id=r.project_id AND completed_at IS NULL AND paid_at IS NULL; END IF;
  END IF;
  IF v_date IS NULL OR v_date='' OR v_date !~ '^\d{4}-\d{2}-\d{2}$' THEN UPDATE public.ceiling_owner_reminders SET state='cancelled' WHERE owner_id=r.owner_id AND project_id=r.project_id AND kind=r.kind AND revision=r.revision; CONTINUE; END IF;
  BEGIN v_day:=v_date::date; EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN UPDATE public.ceiling_owner_reminders SET state='cancelled' WHERE owner_id=r.owner_id AND project_id=r.project_id AND kind=r.kind AND revision=r.revision; CONTINUE; END;
  v_due:=r.due_at;
  IF v_day<>r.event_day THEN
   IF r.mode='custom' THEN UPDATE public.ceiling_owner_reminders SET state='cancelled' WHERE owner_id=r.owner_id AND project_id=r.project_id AND kind=r.kind AND revision=r.revision; CONTINUE; END IF;
   v_due:=public.ceiling_owner_due(v_day,r.event_time,r.mode,NULL);
   IF v_due<=now() THEN UPDATE public.ceiling_owner_reminders SET state='cancelled' WHERE owner_id=r.owner_id AND project_id=r.project_id AND kind=r.kind AND revision=r.revision; CONTINUE; END IF;
   UPDATE public.ceiling_owner_reminders SET event_day=v_day,due_at=v_due WHERE owner_id=r.owner_id AND project_id=r.project_id AND kind=r.kind AND revision=r.revision;
  END IF;
  IF v_due<=now() THEN
   INSERT INTO public.ceiling_owner_notices(owner_id,kind,title,body,project_id,event_key) VALUES(r.owner_id,r.kind,CASE WHEN r.kind='measurement' THEN 'Нагадування: замір' ELSE 'Нагадування: монтаж' END,coalesce(nullif(p->>'client',''),r.project_id)||' · '||to_char(v_day,'DD.MM.YYYY')||' '||to_char(r.event_time,'HH24:MI'),r.project_id,'reminder:'||r.revision) ON CONFLICT DO NOTHING;
   UPDATE public.ceiling_owner_reminders SET state='sent' WHERE owner_id=r.owner_id AND project_id=r.project_id AND kind=r.kind AND revision=r.revision;n:=n+1;
  END IF;
 END LOOP;RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.ceiling_owner_reminder_tick() FROM PUBLIC,anon,authenticated;

-- Run separately on test server after enabling pg_cron (not automatically installed here):
-- SELECT cron.schedule('ceiling-owner-reminders-0759','* * * * *','SELECT public.ceiling_owner_reminder_tick()');

-- SQL_0759_OWNER_PUSH_DRAFT.sql
-- Apply after SQL_0759_OWNER_NOTICES_DRAFT.sql, in a test project first.

ALTER TABLE public.ceiling_owner_notices DROP CONSTRAINT IF EXISTS ceiling_owner_notices_kind_check;
ALTER TABLE public.ceiling_owner_notices ADD CONSTRAINT ceiling_owner_notices_kind_check CHECK(kind IN ('attendance','completed','payment','measurement','installation','test'));
-- Existing inbox records are not sent retrospectively.
ALTER TABLE public.ceiling_owner_notices ADD COLUMN IF NOT EXISTS push_state text NOT NULL DEFAULT 'no_device' CHECK(push_state IN ('queued','sending','sent','no_device','failed'));
ALTER TABLE public.ceiling_owner_notices ALTER COLUMN push_state SET DEFAULT 'queued';
ALTER TABLE public.ceiling_owner_notices ADD COLUMN IF NOT EXISTS push_claimed_at timestamptz;
CREATE INDEX IF NOT EXISTS ceiling_owner_push_queue ON public.ceiling_owner_notices(created_at) WHERE push_state='queued';
GRANT SELECT,INSERT,UPDATE ON public.ceiling_owner_notices TO service_role;
DROP POLICY IF EXISTS ceiling_owner_notice_read ON public.ceiling_owner_notices;
CREATE POLICY ceiling_owner_notice_read ON public.ceiling_owner_notices FOR SELECT TO authenticated USING(owner_id=auth.uid() AND EXISTS(SELECT 1 FROM public.ceiling_admins a WHERE a.user_id=auth.uid()));
DROP POLICY IF EXISTS ceiling_owner_notice_mark ON public.ceiling_owner_notices;
CREATE POLICY ceiling_owner_notice_mark ON public.ceiling_owner_notices FOR UPDATE TO authenticated USING(owner_id=auth.uid() AND EXISTS(SELECT 1 FROM public.ceiling_admins a WHERE a.user_id=auth.uid())) WITH CHECK(owner_id=auth.uid() AND EXISTS(SELECT 1 FROM public.ceiling_admins a WHERE a.user_id=auth.uid()));
CREATE TABLE IF NOT EXISTS public.ceiling_owner_push_devices(
 endpoint text PRIMARY KEY,owner_id uuid NOT NULL REFERENCES public.ceiling_admins(user_id) ON DELETE CASCADE,
 p256dh text NOT NULL,auth_key text NOT NULL,kinds text[] NOT NULL DEFAULT ARRAY['attendance','completed','payment','measurement','installation'],updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(kinds <@ ARRAY['attendance','completed','payment','measurement','installation']::text[])
);
CREATE INDEX IF NOT EXISTS ceiling_owner_push_device_owner ON public.ceiling_owner_push_devices(owner_id);
ALTER TABLE public.ceiling_owner_push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ceiling_owner_push_devices FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.ceiling_owner_push_devices TO service_role;
CREATE OR REPLACE FUNCTION public.ceiling_owner_register_push(p_endpoint text,p256 text,p_auth text,p_owner uuid,p_kinds text[]) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.ceiling_admins WHERE user_id=p_owner) OR EXISTS(SELECT 1 FROM public.ceiling_push_devices WHERE endpoint=p_endpoint) THEN RETURN false; END IF;
 INSERT INTO public.ceiling_owner_push_devices(endpoint,owner_id,p256dh,auth_key,kinds) VALUES(p_endpoint,p_owner,p256,p_auth,p_kinds)
 ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth_key=excluded.auth_key,kinds=excluded.kinds,updated_at=now() WHERE ceiling_owner_push_devices.owner_id=excluded.owner_id;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.ceiling_owner_register_push(text,text,text,uuid,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ceiling_owner_register_push(text,text,text,uuid,text[]) TO service_role;
-- One server-side tick for reminders and owner push. Only privileged scheduler may run it.
CREATE OR REPLACE FUNCTION public.ceiling_owner_push_tick(p_url text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s text;
BEGIN
 IF p_url !~ '^https://[a-z0-9]+\.supabase\.co/functions/v1/ceiling-owner-push$' THEN RAISE EXCEPTION 'Invalid endpoint'; END IF;
 PERFORM public.ceiling_owner_reminder_tick();
 IF EXISTS(SELECT 1 FROM public.ceiling_owner_notices WHERE push_state IN ('queued','sending')) THEN
  SELECT hook_secret INTO STRICT s FROM public.ceiling_push_config WHERE id=1;
  PERFORM net.http_post(url:=p_url,headers:=jsonb_build_object('Content-Type','application/json','x-ceiling-hook',s),body:=jsonb_build_object('action','drain'),timeout_milliseconds:=25000);
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.ceiling_owner_push_tick(text) FROM PUBLIC,anon,authenticated;

-- Separately configure cron, only AFTER deploying ceiling-owner-push and testing:
-- SELECT cron.schedule('ceiling-owner-push-0759','* * * * *', $$SELECT public.ceiling_owner_push_tick('https://YOURPROJECT.supabase.co/functions/v1/ceiling-owner-push')$$);
-- Do not also schedule ceiling-owner-reminders-0759; this tick already invokes it.

-- SQL_0759_PAYROLL_DRAFT.sql
-- DRAFT: test on staging; run only with matching frontend. Existing claims remain untouched.

CREATE OR REPLACE FUNCTION public.ceiling_payroll_preview_0759(p_worker uuid,p_from date,p_to date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid:=auth.uid(); v_rows jsonb; v_projects jsonb;
BEGIN
 IF v_owner IS NULL OR NOT EXISTS(SELECT 1 FROM public.ceiling_admins WHERE user_id=v_owner) OR NOT EXISTS(SELECT 1 FROM public.ceiling_staff WHERE owner_id=v_owner AND worker_id=p_worker) THEN RAISE EXCEPTION 'Access denied'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR p_to>(now() AT TIME ZONE 'Europe/Kyiv')::date THEN RAISE EXCEPTION 'Invalid payroll period'; END IF;
 SELECT projects INTO STRICT v_projects FROM public.ceiling_workspace WHERE user_id=v_owner;
 WITH teams AS (
   SELECT project_id,jsonb_agg(DISTINCT worker_id::text ORDER BY worker_id::text) AS team, count(DISTINCT work_day)::integer AS total_days, (count(DISTINCT work_day) FILTER (WHERE worker_id=p_worker))::integer AS worker_days
   FROM public.ceiling_participation WHERE owner_id=v_owner GROUP BY project_id
 ), job_ids AS (
   SELECT project_id FROM public.ceiling_jobs WHERE owner_id=v_owner
   UNION SELECT project_id FROM public.ceiling_payroll_jobs WHERE owner_id=v_owner
 ), candidates AS (
   SELECT ids.project_id,coalesce(f.completion_day,(coalesce(j.completed_at,nullif(p.project->>'completedAt','')::timestamptz) AT TIME ZONE 'Europe/Kyiv')::date) AS completion_day,
     coalesce(f.team,t.team) AS team,CASE WHEN f.project_id IS NULL THEN p.project ELSE NULL END AS project,coalesce(f.client_name,j.payload->>'client',ids.project_id) AS client,
     f.base_cents,f.fixed_cents,t.worker_days,t.total_days
   FROM job_ids ids LEFT JOIN public.ceiling_jobs j ON j.owner_id=v_owner AND j.project_id=ids.project_id
   LEFT JOIN teams t ON t.project_id=ids.project_id
   LEFT JOIN public.ceiling_payroll_jobs f ON f.owner_id=v_owner AND f.project_id=ids.project_id
   LEFT JOIN LATERAL (SELECT x AS project FROM jsonb_array_elements(v_projects) x WHERE x->>'id'=ids.project_id LIMIT 1) p ON true
   WHERE coalesce(f.team,t.team) ? p_worker::text
     AND NOT EXISTS(SELECT 1 FROM public.ceiling_payroll_claims c WHERE c.owner_id=v_owner AND c.worker_id=p_worker AND c.project_id=ids.project_id)
 ) SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.completion_day,c.project_id),'[]'::jsonb) INTO v_rows FROM candidates c WHERE c.completion_day BETWEEN p_from AND p_to;
 RETURN jsonb_build_object('rows',v_rows,'token',md5(v_rows::text));
END; $$;
REVOKE ALL ON FUNCTION public.ceiling_payroll_preview_0759(uuid,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ceiling_payroll_preview_0759(uuid,date,date) TO authenticated;

-- Atomic final payout + unique worker/object claim. No individual adjustments stored.
CREATE OR REPLACE FUNCTION public.ceiling_payroll_save_0759(p_worker uuid,p_from date,p_to date,p_paid_on date,p_amount numeric,p_token text,p_values jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 RETURN v_id;
END; $$;
REVOKE ALL ON FUNCTION public.ceiling_payroll_save_0759(uuid,date,date,date,numeric,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ceiling_payroll_save_0759(uuid,date,date,date,numeric,text,jsonb) TO authenticated;



GRANT SELECT(user_id) ON public.ceiling_admins TO service_role;
