begin;
alter table public.ceiling_owner_push_devices drop constraint ceiling_owner_push_devices_kinds_check;
alter table public.ceiling_owner_push_devices add constraint ceiling_owner_push_devices_kinds_check check(kinds <@ array['attendance','completed','payment','measurement','installation','chat']::text[]);
update public.ceiling_owner_push_devices set kinds=array_append(kinds,'chat') where not ('chat'=any(kinds));
commit;
