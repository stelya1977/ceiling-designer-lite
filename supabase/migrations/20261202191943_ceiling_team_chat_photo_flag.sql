alter table public.ceiling_chat_messages add column has_photo boolean generated always as (photo is not null) stored;

