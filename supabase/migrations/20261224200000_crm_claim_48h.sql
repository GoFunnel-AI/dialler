-- Claims last 48 hours and can't be renewed while live (list engine plan
-- §4.2 Claims, §7 PR 7, §8a.12). Replaces the function from
-- 20261222000000_crm_claim_lock_length.sql; the trigger stays as it is.
--
-- For a non-admin signed-in person:
-- - a first-dial lock lasts 30 minutes at most (unchanged);
-- - a nurture claim lasts 48 hours at most (was 24), NURTURE_HOLD_MS in
--   src/state/CrmContext.tsx, with 5 minutes' slack for clock skew;
-- - while their own claim is live, they can't push its end later (no
--   renewal). Someone else's live claim is already locked by
--   crm_guard_lead_claim.
-- Admins and the server (no auth.uid()) are not limited.
create or replace function public.crm_guard_lock_length()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me text;
  is_admin boolean;
  old_until timestamptz;
begin
  if auth.uid() is null then
    return new;
  end if;
  select p.display_name, p.role = 'admin' into me, is_admin
  from public.profiles p where p.user_id = auth.uid();
  if is_admin then
    return new;
  end if;
  if (tg_op = 'INSERT' or new.data ->> 'firstDialUntil' is distinct from old.data ->> 'firstDialUntil')
     and public.crm_try_timestamptz(new.data ->> 'firstDialUntil') > now() + interval '35 minutes' then
    raise exception 'A first-dial lock lasts 30 minutes at most.' using errcode = 'P0001';
  end if;
  if (tg_op = 'INSERT' or new.data ->> 'nurtureClaimedUntil' is distinct from old.data ->> 'nurtureClaimedUntil')
     and public.crm_try_timestamptz(new.data ->> 'nurtureClaimedUntil') > now() + interval '48 hours 5 minutes' then
    raise exception 'A claim lasts 48 hours at most.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.data ->> 'nurtureClaimedUntil' is distinct from old.data ->> 'nurtureClaimedUntil' then
    old_until := public.crm_try_timestamptz(old.data ->> 'nurtureClaimedUntil');
    if old_until > now()
       and coalesce(old.data ->> 'nurtureClaimedBy', '') = coalesce(me, '')
       and coalesce(me, '') <> ''
       and public.crm_try_timestamptz(new.data ->> 'nurtureClaimedUntil') > old_until then
      raise exception 'You already claimed this lead. A claim can''t be renewed while it''s live.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
