-- The list engine's tables (plan §2): which dialer lists exist, what the engine
-- knows about each lead, who is on which list, what still has to be sent to the
-- dialer, which leads changed, and which webhook events were already handled.
--
-- Server only (the crm_server login), like crm_list_links, except two tables
-- the team can read: crm_engine_lists and crm_engine_members (who is on which
-- list, for the chips and list counts). Nothing here is on Realtime yet: the
-- members table is published only after the go-live bootstrap.
--
-- Ships dark: nothing reads or writes these tables until the engine is
-- switched on (CRM_ENGINE). The capture triggers at the bottom only note which
-- lead changed, and can never fail or block a CRM save.

-- ---------------------------------------------------------------------------
-- crm_engine_lists: one row per engine list. gf_* are the GoFunnel campaign
-- and list it is sent to (filled by the setup script; null until then, and
-- always null for Nurture, which is worked by hand). sync_enabled switches
-- sending on one list at a time.
create table public.crm_engine_lists (
  list_id text primary key check (list_id in (
    'urgent', 'stl', 'direct', 'optin', 'organic7', 'paid7', 'organic730', 'paid730',
    'web_optin', 'web_direct', 'nscars', 'snc14', 'rga', 'frt7', 'nurture')),
  name text not null check (length(name) between 1 and 200),
  sort integer not null,
  family text not null check (family in ('chain', 'webinar', 'post', 'parallel', 'claim')),
  gf_campaign_id text check (gf_campaign_id is null or length(gf_campaign_id) between 1 and 100),
  gf_list_id text check (gf_list_id is null or length(gf_list_id) between 1 and 100),
  dialed boolean not null default true,
  dial_settings jsonb not null default '{}'::jsonb
    check (jsonb_typeof(dial_settings) = 'object' and octet_length(dial_settings::text) < 20000),
  sync_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  -- Nurture has no campaign (§8a.17).
  check (list_id <> 'nurture' or (gf_campaign_id is null and gf_list_id is null and not dialed and not sync_enabled))
);

-- ---------------------------------------------------------------------------
-- crm_engine_leads: the facts the rules read for one lead (§2, §4), refreshed
-- when the lead changes. next_due_at is when the lead next crosses a time
-- boundary (e.g. Urgent ends at A+3m), so the tick re-checks it then.
create table public.crm_engine_leads (
  lead_id text primary key check (length(lead_id) between 1 and 200),
  -- Arrival
  arrived_at timestamptz,
  arrival_kind text check (arrival_kind in ('first', 'return', 'self_booking', 'webinar')),
  chain_start_at timestamptz,
  -- Classification
  path text check (path in ('webinar_direct', 'direct', 'webinar', 'optin', 'standard')),
  paid boolean,
  label_source text check (label_source is null or length(label_source) <= 500),
  opted_into text check (opted_into is null or length(opted_into) <= 500),
  -- Webinar
  webinar_joined_at timestamptz,
  -- Phone
  phone10 text check (phone10 is null or phone10 ~ '^[0-9]{10}$'),
  phone_state text check (phone_state is null or length(phone_state) <= 100),
  -- Bookings
  live_booking boolean not null default false,
  live_booking_by_setter boolean not null default false,
  untriaged_future_direct boolean not null default false,
  direct_set_at timestamptz,
  direct_demo_at timestamptz,
  direct_calendar text check (direct_calendar is null or length(direct_calendar) <= 200),
  -- Outcomes
  latest_set_status text check (latest_set_status is null or length(latest_set_status) <= 100),
  latest_set_demo_at timestamptz,
  won_at timestamptz,
  -- Connection and claims
  connected_at timestamptz,
  claimed_by text check (claimed_by is null or length(claimed_by) <= 200),
  claimed_until timestamptz,
  -- Exits
  dnc boolean not null default false,
  exit_status text check (exit_status is null or length(exit_status) <= 100),
  exit_status_at timestamptz,
  gone boolean not null default false,
  -- 7FRT
  frt7 boolean not null default false,
  -- Bookkeeping
  funnels_seen_at timestamptz,
  evaluated_at timestamptz,
  next_due_at timestamptz,
  updated_at timestamptz not null default now()
);
create index crm_engine_leads_next_due_idx on public.crm_engine_leads (next_due_at) where next_due_at is not null;

-- ---------------------------------------------------------------------------
-- crm_engine_members: one row per time a lead is on a list. A row is never
-- deleted: leaving the list sets exited_at (and exit_reason). dialer_status /
-- dialer_reason are what the dialer answered (e.g. in_dialer, or not_in_dialer
-- with the reason shown on the chip).
--
-- "group" keeps a lead on at most one flow list (chain and post-booking lists)
-- and at most one webinar list at a time; it is set from the list's family by
-- the trigger below, so a caller can't get it wrong.
create table public.crm_engine_members (
  id bigint generated always as identity primary key,
  list_id text not null references public.crm_engine_lists (list_id),
  lead_id text not null check (length(lead_id) between 1 and 200),
  phone10 text check (phone10 is null or phone10 ~ '^[0-9]{10}$'),
  entered_at timestamptz not null default now(),
  due_exit_at timestamptz,
  exited_at timestamptz,
  exit_reason text check (exit_reason is null or length(exit_reason) <= 200),
  dialer_status text check (dialer_status is null or length(dialer_status) <= 50),
  dialer_reason text check (dialer_reason is null or length(dialer_reason) <= 500),
  "group" text check ("group" in ('flow', 'webinar')),
  updated_at timestamptz not null default now()
);
-- Among members who haven't left: once per list, and one list per group.
create unique index crm_engine_members_on_list_once on public.crm_engine_members (list_id, lead_id)
  where exited_at is null;
create unique index crm_engine_members_one_per_group on public.crm_engine_members (lead_id, "group")
  where "group" is not null and exited_at is null;
create index crm_engine_members_lead_idx on public.crm_engine_members (lead_id);

create or replace function public.crm_engine_member_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select case l.family when 'chain' then 'flow' when 'post' then 'flow' when 'webinar' then 'webinar' end
    into new."group"
  from public.crm_engine_lists l where l.list_id = new.list_id;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.crm_engine_member_group() from public, anon, authenticated;
create trigger crm_engine_members_group
  before insert or update on public.crm_engine_members
  for each row execute function public.crm_engine_member_group();

-- ---------------------------------------------------------------------------
-- crm_engine_outbox: adds and removes waiting to go to the dialer (§5.5).
-- after_outbox_id: an add that must wait until that remove is done (a person
-- can be in a campaign only once). batch_key: the Idempotency-Key, saved
-- before sending.
create table public.crm_engine_outbox (
  id bigint generated always as identity primary key,
  member_id bigint not null references public.crm_engine_members (id),
  op text not null check (op in ('add', 'remove')),
  phone10 text check (phone10 is null or phone10 ~ '^[0-9]{10}$'),
  after_outbox_id bigint references public.crm_engine_outbox (id),
  batch_key text check (batch_key is null or length(batch_key) <= 200),
  state text not null default 'pending' check (state in ('pending', 'sending', 'done', 'failed', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  last_error text check (last_error is null or length(last_error) <= 2000),
  result jsonb check (result is null or octet_length(result::text) < 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index crm_engine_outbox_open_idx on public.crm_engine_outbox (next_attempt_at)
  where state in ('pending', 'sending', 'failed');
create index crm_engine_outbox_member_idx on public.crm_engine_outbox (member_id);

-- ---------------------------------------------------------------------------
-- crm_engine_dirty: leads that changed since the engine last looked. Filled by
-- the capture triggers (and the webhooks); the tick deletes what it takes.
create table public.crm_engine_dirty (
  lead_id text primary key check (length(lead_id) between 1 and 200),
  marked_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- crm_engine_inbound_events: webhook events already handled, so a repeat is
-- skipped. Dedupe only: no payload is kept, and rows older than 14 days are
-- purged by the engine. version is e.g. Close's date_updated ('' when none).
create table public.crm_engine_inbound_events (
  source text not null check (length(source) between 1 and 50),
  event_id text not null check (length(event_id) between 1 and 200),
  version text not null default '' check (length(version) <= 100),
  received_at timestamptz not null default now(),
  primary key (source, event_id, version)
);
create index crm_engine_inbound_events_received_idx on public.crm_engine_inbound_events (received_at);

-- ---------------------------------------------------------------------------
-- Who can do what.
do $$
declare t text;
begin
  foreach t in array array[
    'crm_engine_lists', 'crm_engine_leads', 'crm_engine_members', 'crm_engine_outbox',
    'crm_engine_dirty', 'crm_engine_inbound_events'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create policy "server reads and writes" on public.%I for all to crm_server using (true) with check (true)', t);
  end loop;
end $$;

grant select, insert, update on public.crm_engine_lists to crm_server;
grant select, insert, update on public.crm_engine_leads to crm_server;
grant select, insert, update on public.crm_engine_members to crm_server;
grant select, insert, update on public.crm_engine_outbox to crm_server;
grant select, insert, update, delete on public.crm_engine_dirty to crm_server;
grant select, insert, delete on public.crm_engine_inbound_events to crm_server;

-- The team reads the lists and who is on them; nothing else, and no writes.
grant select on public.crm_engine_lists, public.crm_engine_members to authenticated;
create policy "team reads" on public.crm_engine_lists
  for select to authenticated using ((select public.is_crm_member()));
create policy "team reads" on public.crm_engine_members
  for select to authenticated using ((select public.is_crm_member()));

-- ---------------------------------------------------------------------------
-- The lists (§2, §3). Names are the CRM's view names. Every list is dialed
-- except Nurture (§8a.17). Sending stays off until each list's cutover.
-- Urgent and Speed To Lead share ONE GoFunnel campaign (Urgent priority 1,
-- Speed To Lead priority 2) and sit on no other campaign (§8a.21): the setup
-- script gives both rows the same gf_campaign_id.
insert into public.crm_engine_lists (list_id, name, sort, family, dialed) values
  ('urgent',     'Urgent Dials 3m',                1, 'chain',    true),
  ('stl',        'Speed To Lead (<24 Hr)',         2, 'chain',    true),
  ('direct',     'Direct Bookings (No Triage)',    3, 'chain',    true),
  ('optin',      'Resource Opt-Ins',               4, 'chain',    true),
  ('organic7',   'Organic Leads (<7 Days)',        5, 'chain',    true),
  ('paid7',      'Paid Leads (<7 Days)',           6, 'chain',    true),
  ('organic730', 'Organic Leads (7–30 Days)',      7, 'chain',    true),
  ('paid730',    'Paid Leads (7–30 Days)',         8, 'chain',    true),
  ('web_optin',  'Webinar [Opt-In/NS]',            9, 'webinar',  true),
  ('web_direct', 'Webinar [Direct Bookings]',     10, 'webinar',  true),
  ('nscars',     'NS / CA / RS',                  11, 'post',     true),
  ('snc14',      'Show, No Close (14 Days+)',     12, 'post',     true),
  ('rga',        'RGA Signed Clients',            13, 'post',     true),
  ('frt7',       '7FRT Lifetime',                 14, 'parallel', true),
  ('nurture',    'Nurture / Callback / WhatsApp', 15, 'claim',    false)
on conflict (list_id) do nothing;

-- ---------------------------------------------------------------------------
-- Write counter: GoFunnel allows 10 writes a minute per key, so the engine
-- caps itself at 8 (§1). The count lives in crm_sync_state, row
-- 'engine-writes': data = {"minute": "<start of the current UTC minute, ISO>",
-- "used": <writes sent in that minute>}. A send takes a slot with one
-- conditional update of this row (a new minute resets "used" to 1); no slot,
-- no send until the next minute.
insert into public.crm_sync_state (name, data) values ('engine-writes', '{"minute": null, "used": 0}'::jsonb)
on conflict (name) do nothing;

-- ---------------------------------------------------------------------------
-- Capture triggers: any change to a lead, contact, set or activity marks its
-- lead dirty, so the engine re-checks it on the next tick. The lead id is the
-- row's id on crm_leads and the lead_id column (data.leadId) on the others;
-- a row with no lead id (e.g. an activity not tied to a lead) is skipped. An
-- update that changes nothing is skipped. If the row moved to another lead,
-- both leads are marked.
--
-- Guarded: runs as the owner with an empty search_path, gives up after 1s if
-- the mark is locked, and swallows every error, so a CRM save can never fail
-- or hang because of the engine. A lost mark is caught by the next due check.
create or replace function public.crm_engine_capture()
returns trigger
language plpgsql
security definer
set search_path = ''
set lock_timeout = '1s'
as $$
declare
  old_lead text;
  new_lead text;
begin
  begin
    if tg_op = 'UPDATE' and old.data is not distinct from new.data then
      return null;
    end if;

    if tg_table_name = 'crm_leads' then
      if tg_op <> 'INSERT' then old_lead := old.id; end if;
      if tg_op <> 'DELETE' then new_lead := new.id; end if;
    else
      if tg_op <> 'INSERT' then old_lead := old.lead_id; end if;
      if tg_op <> 'DELETE' then new_lead := new.lead_id; end if;
    end if;

    insert into public.crm_engine_dirty as d (lead_id)
    select distinct l from unnest(array[old_lead, new_lead]) as l
    where l is not null and l <> ''
    on conflict (lead_id) do update set marked_at = least(d.marked_at, excluded.marked_at);
  exception when others then
    raise warning 'crm_engine_capture skipped on %: %', tg_table_name, sqlerrm;
  end;
  return null;
end;
$$;
revoke execute on function public.crm_engine_capture() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['crm_leads', 'crm_contacts', 'crm_opportunities', 'crm_activities'] loop
    execute format(
      'create trigger %1$I after insert or update or delete on public.%2$I for each row execute function public.crm_engine_capture()',
      t || '_engine_capture', t);
  end loop;
end $$;
