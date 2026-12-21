-- The CRM's shared data. One table per kind of record (leads, contacts, sets,
-- tasks, activity, chat, notifications); each row is one CRM object, stored as
-- JSON in the same shape as the browser's types (src/types.ts), keyed by its id.
--
-- Who can do what: any signed-in team member (a row in public.profiles, which
-- only @licenseandscale.com accounts can get) reads and writes every record.
-- Deleting a lead, contact, set or activity is admin-only; tasks, chat and
-- notifications can be deleted by any member (claiming a lead clears its cards).
--
-- `writer` is the browser tab that last saved the row: a tab ignores realtime
-- echoes of its own saves. `updated_at` / `updated_by` are set by the database.

create or replace function public.is_crm_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.user_id = (select auth.uid()));
$$;

create or replace function public.is_crm_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.role = 'admin'
  );
$$;

revoke execute on function public.is_crm_member() from public, anon;
revoke execute on function public.is_crm_admin() from public, anon;
grant execute on function public.is_crm_member() to authenticated;
grant execute on function public.is_crm_admin() to authenticated;

create or replace function public.crm_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

do $$
declare
  t text;
  member_deletes constant text[] := array['crm_tasks', 'crm_chat_messages', 'crm_notifications'];
  with_lead constant text[] := array['crm_contacts', 'crm_opportunities', 'crm_tasks', 'crm_activities', 'crm_notifications'];
begin
  foreach t in array array[
    'crm_leads', 'crm_contacts', 'crm_opportunities', 'crm_tasks',
    'crm_activities', 'crm_conversations', 'crm_chat_messages', 'crm_notifications'
  ] loop
    execute format($f$
      create table public.%1$I (
        id text primary key check (length(id) between 1 and 200),
        data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 200000),
        writer text check (writer is null or length(writer) <= 100),
        updated_at timestamptz not null default now(),
        updated_by uuid default auth.uid()
      )$f$, t);

    if t = any (with_lead) then
      execute format('alter table public.%1$I add column lead_id text generated always as (data ->> %2$L) stored', t, 'leadId');
      execute format('create index %1$I on public.%2$I (lead_id)', t || '_lead_id_idx', t);
    end if;

    execute format('create trigger %1$I before insert or update on public.%2$I for each row execute function public.crm_touch()', t || '_touch', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);

    execute format('create policy "team reads" on public.%I for select to authenticated using ((select public.is_crm_member()))', t);
    execute format('create policy "team adds" on public.%I for insert to authenticated with check ((select public.is_crm_member()))', t);
    execute format('create policy "team edits" on public.%I for update to authenticated using ((select public.is_crm_member())) with check ((select public.is_crm_member()))', t);
    if t = any (member_deletes) then
      execute format('create policy "team deletes" on public.%I for delete to authenticated using ((select public.is_crm_member()))', t);
    else
      execute format('create policy "admins delete" on public.%I for delete to authenticated using ((select public.is_crm_admin()))', t);
    end if;

    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end;
$$;

-- Find a contact by phone (the last 10 digits): how a call or text from the
-- dialer finds its lead.
alter table public.crm_contacts
  add column phone10 text generated always as (right(regexp_replace(coalesce(data ->> 'phone', ''), '\D', '', 'g'), 10)) stored;
create index crm_contacts_phone10_idx on public.crm_contacts (phone10);

-- The team chat's channels exist from the start.
insert into public.crm_conversations (id, data) values
  ('chan-general', '{"id":"chan-general","kind":"channel","name":"#general"}'),
  ('chan-setters', '{"id":"chan-setters","kind":"channel","name":"#setters"}'),
  ('chan-closers', '{"id":"chan-closers","kind":"channel","name":"#closers"}'),
  ('chan-wins', '{"id":"chan-wins","kind":"channel","name":"#wins"}')
on conflict (id) do nothing;
