-- Security fix: a person must not choose their own role, dialer seat or name.
-- user metadata (raw_user_meta_data) is writable by the person at sign-up, so the
-- profile now reads only app metadata (raw_app_meta_data), which only an admin /
-- the service role can set. With no app metadata: role 'setter', no dialer seat,
-- name from the email. Admins edit privileged fields in the profiles table.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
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

-- Two people sharing one display name would see each other's setter views.
alter table public.profiles add constraint profiles_display_name_key unique (display_name);
