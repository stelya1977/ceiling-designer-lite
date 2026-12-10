alter table public.ceiling_worker_receipts add column if not exists corrections jsonb not null default '[]'::jsonb check(jsonb_typeof(corrections)='array');
create or replace function public.ceiling_correct_worker_payment(p_project_id text,p_expected_final numeric,p_final numeric)
returns numeric language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); ps jsonb; p jsonb; idx bigint; r record; new_amount numeric;
begin
 if u is null or not exists(select 1 from public.ceiling_admins where user_id=u) then raise exception 'Access denied'; end if;
 if p_final is null or p_final<=0 or p_final>9999999999.99 or p_final<>round(p_final,2) then raise exception 'Invalid final payment'; end if;
 select projects into strict ps from public.ceiling_workspace where user_id=u for update;
 perform 1 from public.ceiling_jobs where owner_id=u and project_id=p_project_id and completed_at is not null for update;
 if not found then raise exception 'Completed job not found'; end if;
 select x,ord into strict p,idx from jsonb_array_elements(ps) with ordinality a(x,ord) where x->>'id'=p_project_id;
 select * into strict r from public.ceiling_worker_receipts where owner_id=u and project_id=p_project_id for update;
 if p->>'completedAt' is null or p->>'archivedAt' is null or p->>'workerReceiptId' is distinct from p_project_id then raise exception 'Receipt mismatch'; end if;
 if p_expected_final is distinct from r.final_total or p_expected_final is distinct from (p->>'finalPayment')::numeric then raise exception 'Payment changed; refresh'; end if;
 new_amount:=p_final-(r.final_total-r.amount);
 if new_amount<=0 then raise exception 'Corrected worker receipt must be positive'; end if;
 if p_final=r.final_total then return p_final; end if;
 update public.ceiling_worker_receipts set amount=new_amount,final_total=p_final,corrections=corrections||jsonb_build_array(jsonb_build_object('at',now(),'by',u,'old_amount',r.amount,'new_amount',new_amount,'old_final',r.final_total,'new_final',p_final)) where owner_id=u and project_id=p_project_id;
 p:=jsonb_set(p,'{finalPayment}',to_jsonb(p_final),true);
 update public.ceiling_workspace set projects=jsonb_set(ps,array[(idx-1)::text],p,false),revision=revision+1,updated_at=now() where user_id=u;
 return p_final;
end $$;
revoke all on function public.ceiling_correct_worker_payment(text,numeric,numeric) from public,anon;
grant execute on function public.ceiling_correct_worker_payment(text,numeric,numeric) to authenticated;