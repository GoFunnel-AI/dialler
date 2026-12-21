-- Security: only @licenseandscale.com accounts may exist at all. A sign-up from
-- any other address is refused here (the insert into auth.users fails), so no
-- outsider can squat a profile or a display name.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) not like '%@licenseandscale.com' then
    raise exception 'Only @licenseandscale.com accounts can be created.';
  end if;
  insert into public.profiles (user_id, display_name, role, dialer_agent)
  values (
    new.id,
    coalesce(nullif(new.raw_app_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1)),
    case
      when new.raw_app_meta_data ->> 'role' in ('setter', 'closer', 'admin') then new.raw_app_meta_data ->> 'role'
      else 'setter'
    end,
    nullif(new.raw_app_meta_data ->> 'dialer_agent', '')
  );
  return new;
end;
$$;
