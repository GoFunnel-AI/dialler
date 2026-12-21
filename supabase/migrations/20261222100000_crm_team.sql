-- The team, for the CRM's screens (setter and closer lists, the leaderboard,
-- the calendar): every person's display name and role, readable by any team
-- member. Nothing else from profiles: no user id, no dialer seat. The profiles
-- table itself stays "read own row".

create or replace function public.crm_team()
returns table (display_name text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.display_name, p.role
  from public.profiles p
  where (select public.is_crm_member())
  order by p.display_name;
$$;

revoke execute on function public.crm_team() from public, anon;
grant execute on function public.crm_team() to authenticated;
