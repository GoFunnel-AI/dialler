-- push-stops (server/pushStops.ts): every phone the CRM took off the dialer's
-- lists with POST /api/v1/dialer/stops, and why ("booked: Demo Booked",
-- "lead: Bad Fit"). Server only: the crm_server login reads and writes it;
-- signed-in people can't see it.
--
-- It is how the CRM only undoes what it did: a stop is released
-- (POST /stops/release, released_at set) only for a phone in this table. A
-- phone stopped again later gets its row back (released_at cleared).

create table public.crm_dialer_stops (
  phone10 text primary key check (phone10 ~ '^[2-9][0-9]{2}[2-9][0-9]{6}$'),
  -- The CRM lead that needed the stop when it was sent.
  lead_id text not null check (length(lead_id) between 1 and 200),
  reason text not null check (length(reason) between 1 and 120),
  stopped_at timestamptz not null default now(),
  released_at timestamptz
);

alter table public.crm_dialer_stops enable row level security;
revoke all on public.crm_dialer_stops from anon, authenticated;
grant select, insert, update on public.crm_dialer_stops to crm_server;
create policy "server reads and writes" on public.crm_dialer_stops for all to crm_server using (true) with check (true);
