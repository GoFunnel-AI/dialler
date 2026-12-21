-- Team profile photos, saved for the whole team (they used to live in one
-- browser's localStorage). One small square JPEG per display name, as a data
-- URL: the browser crops and shrinks it to 256x256 (~15-30 KB) before saving.
-- Every team member sees them, live. A person can set or remove their own
-- photo; an admin can set or remove anyone's.

create table public.crm_profile_photos (
  name text primary key check (length(name) between 1 and 200),
  data_url text not null check (
    octet_length(data_url) < 300000
    and data_url ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'
  ),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table public.crm_profile_photos enable row level security;

create or replace function public.crm_photo_is_mine_or_admin(photo_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = (select auth.uid())
      and (p.role = 'admin' or p.display_name = photo_name)
  );
$$;

revoke execute on function public.crm_photo_is_mine_or_admin(text) from public, anon;
grant execute on function public.crm_photo_is_mine_or_admin(text) to authenticated;

create policy "members read photos" on public.crm_profile_photos
  for select to authenticated using ((select public.is_crm_member()));
create policy "own photo or admin adds" on public.crm_profile_photos
  for insert to authenticated with check (public.crm_photo_is_mine_or_admin(name));
create policy "own photo or admin changes" on public.crm_profile_photos
  for update to authenticated
  using (public.crm_photo_is_mine_or_admin(name))
  with check (public.crm_photo_is_mine_or_admin(name));
create policy "own photo or admin removes" on public.crm_profile_photos
  for delete to authenticated using (public.crm_photo_is_mine_or_admin(name));

create or replace function public.crm_profile_photo_touch()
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

create trigger crm_profile_photo_touch
  before insert or update on public.crm_profile_photos
  for each row execute function public.crm_profile_photo_touch();

grant select, insert, update, delete on public.crm_profile_photos to authenticated;
revoke all on public.crm_profile_photos from anon;

alter publication supabase_realtime add table public.crm_profile_photos;
