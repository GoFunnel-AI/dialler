-- Tightens the lead-claim rule from 20261221220000_crm_record_guard.sql.
--
-- 1. While another person holds a lead (first-dial or nurture lock), a
--    non-admin can't change any claim field: setter, firstDialBy/Until,
--    nurtureClaimedBy/Until (so a lock can't be shortened and then taken).
-- 2. A non-admin can set or move a lock's end time only on a lock that is
--    their own (its holder is them after the change).
-- 3. Lock times must be real timestamps: a bad value is refused on write, and
--    a bad stored value counts as "no lock" instead of breaking every edit.

create or replace function public.crm_try_timestamptz(value text)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
begin
  if value is null or value = '' then
    return null;
  end if;
  return value::timestamptz;
exception when others then
  return null;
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
  f text;
begin
  -- A lock time being written must parse, whoever writes it (an old bad
  -- value already stored doesn't block other edits).
  foreach f in array array['firstDialUntil', 'nurtureClaimedUntil'] loop
    if (tg_op = 'INSERT' or new.data ->> f is distinct from old.data ->> f)
       and coalesce(new.data ->> f, '') <> '' and public.crm_try_timestamptz(new.data ->> f) is null then
      raise exception '% must be a date and time.', f using errcode = 'P0001';
    end if;
  end loop;

  if auth.uid() is null then
    return new; -- the server's own writes (lead sync, webhooks)
  end if;
  select p.display_name, p.role = 'admin' into me, is_admin
  from public.profiles p where p.user_id = auth.uid();
  if is_admin then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.data ->> 'setter', '') not in ('', me)
       or coalesce(new.data ->> 'firstDialBy', '') not in ('', me)
       or coalesce(new.data ->> 'nurtureClaimedBy', '') not in ('', me) then
      raise exception 'You can only add a lead as yourself.' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- Someone else's live lock on this lead (first dial, then nurture).
  if public.crm_try_timestamptz(old.data ->> 'firstDialUntil') > now()
     and coalesce(old.data ->> 'firstDialBy', '') not in ('', me) then
    held_by := old.data ->> 'firstDialBy';
  elsif public.crm_try_timestamptz(old.data ->> 'nurtureClaimedUntil') > now()
     and coalesce(old.data ->> 'nurtureClaimedBy', '') not in ('', me) then
    held_by := old.data ->> 'nurtureClaimedBy';
  end if;

  if held_by is not null then
    foreach f in array array['setter', 'firstDialBy', 'firstDialUntil', 'nurtureClaimedBy', 'nurtureClaimedUntil'] loop
      if new.data ->> f is distinct from old.data ->> f then
        raise exception '% is holding this lead right now.', held_by using errcode = 'P0001';
      end if;
    end loop;
    return new;
  end if;

  if new.data ->> 'setter' is distinct from old.data ->> 'setter'
     and coalesce(new.data ->> 'setter', '') not in ('', me) then
    raise exception 'Only an admin can make someone else the setter.' using errcode = 'P0001';
  end if;
  if (new.data ->> 'firstDialBy' is distinct from old.data ->> 'firstDialBy'
      or new.data ->> 'firstDialUntil' is distinct from old.data ->> 'firstDialUntil')
     and coalesce(new.data ->> 'firstDialUntil', '') <> ''
     and coalesce(new.data ->> 'firstDialBy', '') <> me then
    raise exception 'Only an admin can give someone else the first-dial lock.' using errcode = 'P0001';
  end if;
  if (new.data ->> 'nurtureClaimedBy' is distinct from old.data ->> 'nurtureClaimedBy'
      or new.data ->> 'nurtureClaimedUntil' is distinct from old.data ->> 'nurtureClaimedUntil')
     and coalesce(new.data ->> 'nurtureClaimedUntil', '') <> ''
     and coalesce(new.data ->> 'nurtureClaimedBy', '') <> me then
    raise exception 'Only an admin can give someone else a nurture claim.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
