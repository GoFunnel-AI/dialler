-- The DNC push's own bookkeeping (server/dncPush.ts): every phone number of a
-- Do Not Call lead that the CRM has sent to the dialer's Do Not Call list.
-- Server only: the crm_server login reads and writes it; signed-in people
-- can't see it.
--
-- `ours` is why the CRM never takes off a number someone else put on:
--   true  = the CRM put it on (the dialer said it wasn't there yet), so the
--           CRM takes it off again when no DNC lead has the number any more;
--   false = it was already on the dialer's list (`dialer_source` says how it
--           got there), or the dialer called it invalid: the CRM never
--           removes it, and forgets the row once no DNC lead has the number.

create table public.crm_dialer_dnc (
  phone10 text primary key check (phone10 ~ '^[0-9]{10}$'),
  ours boolean not null,
  dialer_source text check (dialer_source is null or length(dialer_source) <= 60),
  sent_at timestamptz not null default now()
);

alter table public.crm_dialer_dnc enable row level security;
revoke all on public.crm_dialer_dnc from anon, authenticated;
grant select, insert, update, delete on public.crm_dialer_dnc to crm_server;
create policy "server reads and writes" on public.crm_dialer_dnc
  for all to crm_server using (true) with check (true);
