-- Apply only after verified release 0.7.59 is live. Existing payroll claims are preserved.
REVOKE EXECUTE ON FUNCTION public.ceiling_payroll_save(uuid,date,date,date,numeric,text,jsonb) FROM PUBLIC,anon,authenticated;
