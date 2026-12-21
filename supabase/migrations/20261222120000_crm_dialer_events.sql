-- The dialer's webhook events the CRM has already saved (api/webhooks/gofunnel.ts,
-- server/dialerStore.ts). The dialer may deliver an event more than once; an id
-- already here is a repeat, and the repeat saves nothing.
--
-- Server only: the crm_server login reads and writes it; signed-in people can't
-- see it. It holds no customer data: the event id, its type, when it came, and
-- the CRM records it wrote.

create table public.crm_dialer_events (
  id text primary key check (length(id) between 1 and 200),
  type text not null check (length(type) between 1 and 60),
  received_at timestamptz not null default now(),
  record_ids text[] not null default '{}'
);

alter table public.crm_dialer_events enable row level security;
revoke all on public.crm_dialer_events from anon, authenticated;
grant select, insert, update, delete on public.crm_dialer_events to crm_server;
create policy "server reads and writes" on public.crm_dialer_events
  for all to crm_server using (true) with check (true);
