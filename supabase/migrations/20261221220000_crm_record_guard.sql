-- Two safeguards on the shared CRM records.
--
-- 1. History: the previous copy of every lead, contact, set, task and activity
--    that is edited or deleted is kept in crm_history, so an overwrite can be
--    seen and undone. Only admins can read it; nobody can change it.
--
-- 2. Lead claims are checked by the database, not only by the browser: a
--    non-admin can make only themselves a lead's setter (or first-dial / nurture
--    holder), and not while another person holds the lead's first-dial or
--    nurture lock. Admins and the server (no signed-in user) are not limited.

create table public.crm_history (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text not null,
  op text not null check (op in ('UPDATE', 'DELETE')),
  old_data jsonb not null,
  changed_at timestamptz not null default now(),
  changed_by uuid
);
create index crm_history_record_idx on public.crm_history (table_name, record_id, changed_at desc);
alter table public.crm_history enable row level security;
revoke all on public.crm_history from anon, authenticated;
grant select on public.crm_history to authenticated;
create policy "admins read history" on public.crm_history
  for select to authenticated using ((select public.is_crm_admin()));

create or replace function public.crm_keep_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.data is not distinct from new.data then
    return null;
  end if;
  insert into public.crm_history (table_name, record_id, op, old_data, changed_by)
  values (tg_table_name, old.id, tg_op, old.data, auth.uid());
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['crm_leads', 'crm_contacts', 'crm_opportunities', 'crm_tasks', 'crm_activities'] loop
    execute format(
      'create trigger %1$I after update or delete on public.%2$I for each row execute function public.crm_keep_history()',
      t || '_history', t);
  end loop;
end;
$$;

create or replace function public.crm_guard_lead_claim()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text;
  is_admin boolean;
  held_by text;
begin
  if auth.uid() is null then
    return new; -- the server's own writes (lead sync, webhooks)
  end if;
  select p.display_name, p.role = 'admin' into me, is_admin
  from public.profiles p where p.user_id = auth.uid();
  if is_admin then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.data ->> 'setter', '') not in ('', me) then
      raise exception 'You can only add a lead as yourself.' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- Someone else's live lock on this lead (first dial, then nurture).
  if (old.data ->> 'firstDialUntil') is not null
     and (old.data ->> 'firstDialUntil')::timestamptz > now()
     and coalesce(old.data ->> 'firstDialBy', '') not in ('', me) then
    held_by := old.data ->> 'firstDialBy';
  elsif (old.data ->> 'nurtureClaimedUntil') is not null
     and (old.data ->> 'nurtureClaimedUntil')::timestamptz > now()
     and coalesce(old.data ->> 'nurtureClaimedBy', '') not in ('', me) then
    held_by := old.data ->> 'nurtureClaimedBy';
  end if;

  if new.data ->> 'setter' is distinct from old.data ->> 'setter'
     or new.data ->> 'firstDialBy' is distinct from old.data ->> 'firstDialBy'
     or new.data ->> 'nurtureClaimedBy' is distinct from old.data ->> 'nurtureClaimedBy' then
    if coalesce(new.data ->> 'setter', '') not in ('', me)
       and new.data ->> 'setter' is distinct from old.data ->> 'setter' then
      raise exception 'Only an admin can make someone else the setter.' using errcode = 'P0001';
    end if;
    if coalesce(new.data ->> 'firstDialBy', '') not in ('', me)
       and new.data ->> 'firstDialBy' is distinct from old.data ->> 'firstDialBy' then
      raise exception 'Only an admin can give someone else the first-dial lock.' using errcode = 'P0001';
    end if;
    if coalesce(new.data ->> 'nurtureClaimedBy', '') not in ('', me)
       and new.data ->> 'nurtureClaimedBy' is distinct from old.data ->> 'nurtureClaimedBy' then
      raise exception 'Only an admin can give someone else a nurture claim.' using errcode = 'P0001';
    end if;
    if held_by is not null then
      raise exception '% is holding this lead right now.', held_by using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger crm_leads_guard_claim
  before insert or update on public.crm_leads
  for each row execute function public.crm_guard_lead_claim();
