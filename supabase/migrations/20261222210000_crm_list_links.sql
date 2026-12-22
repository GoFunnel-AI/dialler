-- CRM smart lists that feed the auto-dialer (server/listSync.ts). Server only:
-- the crm_server login reads and writes them; signed-in people can't see them.
--
-- crm_list_links: one row per smart list an admin sent to a dialer campaign,
-- with the dialer list made for it. active = false: taken off the dialer (its
-- people are removed); switching it on again uses the same dialer list.
create table public.crm_list_links (
  view_id text primary key check (length(view_id) between 1 and 80),
  list_id text not null check (length(list_id) between 1 and 100),
  campaign_id text not null check (length(campaign_id) between 1 and 100),
  campaign_name text not null check (length(campaign_name) <= 200),
  active boolean not null default true,
  created_by text not null check (length(created_by) <= 200),
  created_at timestamptz not null default now(),
  last_run jsonb
);

-- crm_list_members: every phone the CRM put on one of those dialer lists
-- ('sent'), or that the dialer held back ('held', with why: not sent again
-- while it stays on the smart list).
create table public.crm_list_members (
  view_id text not null references public.crm_list_links (view_id),
  phone10 text not null check (phone10 ~ '^[2-9][0-9]{2}[2-9][0-9]{6}$'),
  lead_id text not null check (length(lead_id) between 1 and 200),
  state text not null check (state in ('sent', 'held')),
  reason text check (reason is null or length(reason) <= 200),
  added_at timestamptz not null default now(),
  primary key (view_id, phone10)
);

alter table public.crm_list_links enable row level security;
alter table public.crm_list_members enable row level security;
revoke all on public.crm_list_links, public.crm_list_members from anon, authenticated;
grant select, insert, update on public.crm_list_links to crm_server;
grant select, insert, update, delete on public.crm_list_members to crm_server;
create policy "server reads and writes" on public.crm_list_links for all to crm_server using (true) with check (true);
create policy "server reads and writes" on public.crm_list_members for all to crm_server using (true) with check (true);
