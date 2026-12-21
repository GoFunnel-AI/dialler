-- A non-admin can't set a lock longer than the CRM's own holds: first dial is
-- 30 min (EXCLUSIVE_HOLD_MS), nurture 24 h (NURTURE_HOLD_MS); 5 min slack for
-- clock skew. Also rules out 'infinity'. Admins and the server are not limited.
create or replace function public.crm_guard_lock_length()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_admin boolean;
begin
  if auth.uid() is null then
    return new;
  end if;
  select p.role = 'admin' into is_admin from public.profiles p where p.user_id = auth.uid();
  if is_admin then
    return new;
  end if;
  if (tg_op = 'INSERT' or new.data ->> 'firstDialUntil' is distinct from old.data ->> 'firstDialUntil')
     and public.crm_try_timestamptz(new.data ->> 'firstDialUntil') > now() + interval '35 minutes' then
    raise exception 'A first-dial lock lasts 30 minutes at most.' using errcode = 'P0001';
  end if;
  if (tg_op = 'INSERT' or new.data ->> 'nurtureClaimedUntil' is distinct from old.data ->> 'nurtureClaimedUntil')
     and public.crm_try_timestamptz(new.data ->> 'nurtureClaimedUntil') > now() + interval '24 hours 5 minutes' then
    raise exception 'A nurture claim lasts 24 hours at most.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger crm_leads_guard_lock_length
  before insert or update on public.crm_leads
  for each row execute function public.crm_guard_lock_length();
