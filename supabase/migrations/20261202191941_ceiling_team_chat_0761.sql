begin;
create or replace function public.ceiling_chat_member(p_owner uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select auth.uid() is not null and not public.ceiling_is_observer() and (
 (p_owner=auth.uid() and exists(select 1 from public.ceiling_admins a where a.user_id=auth.uid()))
 or exists(select 1 from public.ceiling_staff s where s.owner_id=p_owner and s.worker_id=auth.uid() and s.active))
$$;
revoke all on function public.ceiling_chat_member(uuid) from public,anon;
grant execute on function public.ceiling_chat_member(uuid) to authenticated;
create table public.ceiling_chat_messages(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.ceiling_admins(user_id) on delete cascade,
 sender_id uuid not null default auth.uid(), sender_name text not null default '', created_at timestamptz not null default now(),
 body text not null default '' check(char_length(body)<=4000),
 photo text check(photo is null or (length(photo)<=350000 and photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$')),
 reply_to uuid, pinned boolean not null default false,
 unique(owner_id,id), check(length(btrim(body))>0 or photo is not null),
 foreign key(owner_id,reply_to) references public.ceiling_chat_messages(owner_id,id) on delete set null(reply_to)
);
create index ceiling_chat_messages_team_time on public.ceiling_chat_messages(owner_id,created_at desc,id desc);
create table public.ceiling_chat_reads(
 owner_id uuid not null, message_id uuid not null, reader_id uuid not null default auth.uid(), reader_name text not null default '',
 read_at timestamptz not null default now(),
 primary key(message_id,reader_id),
 foreign key(owner_id,message_id) references public.ceiling_chat_messages(owner_id,id) on delete cascade
);
create index ceiling_chat_reads_team_reader on public.ceiling_chat_reads(owner_id,reader_id,message_id);
alter table public.ceiling_chat_messages enable row level security;
alter table public.ceiling_chat_reads enable row level security;
revoke all on public.ceiling_chat_messages,public.ceiling_chat_reads from public,anon,authenticated;
grant select on public.ceiling_chat_messages,public.ceiling_chat_reads to authenticated;
grant insert(owner_id,body,photo,reply_to) on public.ceiling_chat_messages to authenticated;
grant update(pinned) on public.ceiling_chat_messages to authenticated;
grant delete on public.ceiling_chat_messages to authenticated;
grant insert(owner_id,message_id) on public.ceiling_chat_reads to authenticated;
create policy chat_message_read on public.ceiling_chat_messages for select to authenticated using(public.ceiling_chat_member(owner_id));
create policy chat_message_send on public.ceiling_chat_messages for insert to authenticated with check(public.ceiling_chat_member(owner_id) and sender_id=auth.uid() and not pinned);
create policy chat_owner_pin on public.ceiling_chat_messages for update to authenticated using(owner_id=auth.uid() and public.ceiling_chat_member(owner_id)) with check(owner_id=auth.uid() and public.ceiling_chat_member(owner_id));
create policy chat_owner_delete on public.ceiling_chat_messages for delete to authenticated using(owner_id=auth.uid() and public.ceiling_chat_member(owner_id));
create policy chat_receipt_read on public.ceiling_chat_reads for select to authenticated using(public.ceiling_chat_member(owner_id));
create policy chat_receipt_insert on public.ceiling_chat_reads for insert to authenticated with check(public.ceiling_chat_member(owner_id) and reader_id=auth.uid() and exists(select 1 from public.ceiling_chat_messages m where m.owner_id=ceiling_chat_reads.owner_id and m.id=ceiling_chat_reads.message_id and m.sender_id<>auth.uid()));
create function public.ceiling_chat_author() returns trigger language plpgsql security invoker set search_path='' as $$
declare n text;
begin
 if not public.ceiling_chat_member(new.owner_id) then raise exception 'Chat access denied'; end if;
 if new.owner_id=auth.uid() then n:='Адміністратор'; else select s.name into n from public.ceiling_staff s where s.worker_id=auth.uid() and s.owner_id=new.owner_id and s.active; end if;
 if tg_table_name='ceiling_chat_messages' then new.sender_id:=auth.uid(); new.sender_name:=coalesce(n,'Монтажник'); new.created_at:=now(); new.body:=btrim(new.body); else new.reader_id:=auth.uid();new.reader_name:=coalesce(n,'Монтажник');new.read_at:=now(); end if;
 return new;
end $$;
revoke all on function public.ceiling_chat_author() from public,anon,authenticated;
create trigger chat_author before insert on public.ceiling_chat_messages for each row execute function public.ceiling_chat_author();
create trigger chat_reader before insert on public.ceiling_chat_reads for each row execute function public.ceiling_chat_author();
create function public.ceiling_chat_unread(p_owner uuid) returns bigint language sql stable security invoker set search_path='' as $$
 select count(*) from public.ceiling_chat_messages m where m.owner_id=p_owner and public.ceiling_chat_member(p_owner) and m.sender_id<>auth.uid()
 and not exists(select 1 from public.ceiling_chat_reads r where r.message_id=m.id and r.reader_id=auth.uid())
$$;
create function public.ceiling_chat_mark(p_owner uuid,p_ids uuid[]) returns void language sql security invoker set search_path='' as $$
 insert into public.ceiling_chat_reads(owner_id,message_id) select m.owner_id,m.id from public.ceiling_chat_messages m
 where m.owner_id=p_owner and m.id=any(p_ids) and m.sender_id<>auth.uid() and public.ceiling_chat_member(p_owner)
 on conflict(message_id,reader_id) do nothing
$$;
revoke all on function public.ceiling_chat_unread(uuid),public.ceiling_chat_mark(uuid,uuid[]) from public,anon;
grant execute on function public.ceiling_chat_unread(uuid),public.ceiling_chat_mark(uuid,uuid[]) to authenticated;
alter publication supabase_realtime add table public.ceiling_chat_messages,public.ceiling_chat_reads;
commit;

