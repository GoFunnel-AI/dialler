-- Calendly bookings (server/calendly.ts, server/calendlySync.ts). Server only:
-- the crm_server login reads and writes them; signed-in people can't see them.
--
-- crm_calendly_events: the last version of each Calendly event the sync has
-- handled, so a run only reads the ones that changed.
create table public.crm_calendly_events (
  event_id text primary key check (length(event_id) between 1 and 100),
  version text not null check (length(version) <= 100),
  seen_at timestamptz not null default now()
);

-- crm_calendly_bookings: which CRM set each Calendly booking (invitee) is.
create table public.crm_calendly_bookings (
  invitee_id text primary key check (length(invitee_id) between 1 and 100),
  opp_id text not null check (length(opp_id) between 1 and 200),
  lead_id text not null check (length(lead_id) between 1 and 200),
  created_at timestamptz not null default now()
);

-- crm_calendly_requests: every booking the CRM asked Calendly for. 'unknown':
-- Calendly didn't answer, so it may or may not be booked.
create table public.crm_calendly_requests (
  id bigint generated always as identity primary key,
  lead_id text not null check (length(lead_id) between 1 and 200),
  start_time timestamptz not null,
  email text not null check (length(email) <= 320),
  booked_via text not null check (length(booked_via) <= 40),
  booked_by text not null check (length(booked_by) <= 200),
  state text not null default 'sending' check (state in ('sending', 'booked', 'unknown', 'failed', 'cancelled')),
  invitee_id text check (invitee_id is null or length(invitee_id) <= 100),
  created_at timestamptz not null default now()
);
-- One live booking per lead and time: a double click can't book twice.
create unique index crm_calendly_requests_live_idx on public.crm_calendly_requests (lead_id, start_time)
  where state in ('sending', 'booked', 'unknown');
create index crm_calendly_requests_email_idx on public.crm_calendly_requests (lower(email), start_time);

-- How a Calendly booking finds its lead when the phone doesn't match.
create index crm_contacts_email_idx on public.crm_contacts (lower(data ->> 'email'));

alter table public.crm_calendly_events enable row level security;
alter table public.crm_calendly_bookings enable row level security;
alter table public.crm_calendly_requests enable row level security;
revoke all on public.crm_calendly_events, public.crm_calendly_bookings, public.crm_calendly_requests from anon, authenticated;
grant select, insert, update on public.crm_calendly_events, public.crm_calendly_bookings, public.crm_calendly_requests to crm_server;
create policy "server reads and writes" on public.crm_calendly_events for all to crm_server using (true) with check (true);
create policy "server reads and writes" on public.crm_calendly_bookings for all to crm_server using (true) with check (true);
create policy "server reads and writes" on public.crm_calendly_requests for all to crm_server using (true) with check (true);
