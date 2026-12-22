-- Leads added in the CRM go into the dialer list an admin picks in Settings
-- (server/pushLeads.ts). This is the push's memory: one row per CRM lead it
-- has decided about, so a lead is sent once and never again. Server only: the
-- crm_server login reads and writes it; signed-in people can't see it.
--
-- The chosen list itself lives in crm_sync_state, row 'push-leads'.
--
-- state:
--   before   was already in the CRM when pushing was switched on: never sent
--   waiting  added while on, but no usable phone yet or marked Do Not Call: checked again every run
--   sent     the dialer added it to list_id
--   on_list  the dialer said it was already on list_id
--   held     the dialer held it back (do-not-call, not a real number, ...): `reason`, not tried again
--   failed   the send failed: tried again next run (`attempts`)
--   gave_up  failed 5 times: not tried again

create table public.crm_pushed_leads (
  lead_id text primary key check (length(lead_id) between 1 and 200),
  state text not null check (state in ('before', 'waiting', 'sent', 'on_list', 'held', 'failed', 'gave_up')),
  list_id text check (list_id is null or length(list_id) <= 100),
  phone10 text check (phone10 is null or phone10 ~ '^[0-9]{10}$'),
  reason text check (reason is null or length(reason) <= 500),
  attempts integer not null default 0 check (attempts >= 0),
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index crm_pushed_leads_state_idx on public.crm_pushed_leads (state) where state in ('waiting', 'failed');

alter table public.crm_pushed_leads enable row level security;
revoke all on public.crm_pushed_leads from anon, authenticated;
grant select, insert, update on public.crm_pushed_leads to crm_server;
create policy "server reads and writes" on public.crm_pushed_leads for all to crm_server using (true) with check (true);
