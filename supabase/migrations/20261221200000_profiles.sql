-- CRM people: one row per Supabase Auth user.
-- display_name is the name the CRM shows (it must match the setter/closer
-- names the screens use). dialer_agent is the GoFunnel dialer agent this
-- person dials as (agent email or id); null = no dialer seat yet.
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  role text not null default 'setter' check (role in ('setter', 'closer', 'admin')),
  dialer_agent text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- A signed-in person reads only their own row. No client writes: rows are
-- created by the trigger below and edited by an admin in the dashboard.
create policy "profiles: read own row"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Every new Auth user gets a profile. display_name comes from the user's
-- metadata (set when the admin adds the user), else the email's local part.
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
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1)),
    coalesce(nullif(new.raw_user_meta_data ->> 'role', ''), 'setter'),
    nullif(new.raw_user_meta_data ->> 'dialer_agent', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
