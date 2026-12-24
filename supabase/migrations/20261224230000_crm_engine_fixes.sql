-- List engine fixes after review (server/engineRun.ts, server/engineFacts.ts, server/engineSync.ts). Apply BEFORE
-- CRM_ENGINE is set to shadow or live: the engine reads and writes these columns.
--
-- close_seen_at: when the engine first evaluated the lead WITH its Close copy (lead.close). A webinar registration
--   first seen after that joined "now"; one seen on the first look with the copy comes from the lead's history
--   (plan §4.5), so a copy that lands late never makes old registrants look brand new.
-- fail_count: evaluations of this lead that failed in a row; the tick backs off (next_due_at) instead of retrying
--   it every minute. Back to 0 on the next success.
alter table public.crm_engine_leads
  add column if not exists close_seen_at timestamptz,
  add column if not exists fail_count integer not null default 0 check (fail_count >= 0);

-- Who has this phone on a list right now (shared phones, the sender's remove check). The table is empty today.
create index if not exists crm_engine_members_active_phone_idx on public.crm_engine_members (phone10, list_id) where exited_at is null;
create index if not exists crm_engine_members_list_phone_idx on public.crm_engine_members (list_id, phone10);
