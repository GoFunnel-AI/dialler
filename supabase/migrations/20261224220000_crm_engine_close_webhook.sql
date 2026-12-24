-- The Close webhook and the dialer's list ids for the list engine (plan §5.2, §5.4, §5.6, §4.4). Columns only:
-- nothing is backfilled and nothing changes until the webhook gets events (the Close subscription doesn't exist yet).
--
-- crm_close_leads.deleted_at: the Close lead was deleted or merged away (lead.deleted / lead.merged). The row stays
-- (a merged-away row is re-pointed to the destination's CRM lead); a CRM lead whose Close rows are all deleted is
-- "gone", and the engine takes it off every list.
alter table public.crm_close_leads add column if not exists deleted_at timestamptz;
-- merged_from_lead_id: the CRM lead a merged-away row belonged to before it was re-pointed, so that CRM lead still
-- counts as having had a Close lead (and is gone once it has none left).
alter table public.crm_close_leads add column if not exists merged_from_lead_id text
  check (merged_from_lead_id is null or length(merged_from_lead_id) between 1 and 200);
create index if not exists crm_close_leads_merged_from_idx on public.crm_close_leads (merged_from_lead_id)
  where merged_from_lead_id is not null;

-- crm_engine_leads.returned_at: the latest dated return (§4.4), a Close lead.created that matched this CRM lead
-- (closePlan.sameLead). Written only by the Close webhook; the engine reads it as an arrival.
alter table public.crm_engine_leads add column if not exists returned_at timestamptz;

-- Urgent speed (§5.6), per member: when the Close event that brought the lead in happened, and when the dialer
-- first called the lead while it was on the list. The add's confirmation time is the outbox row's.
alter table public.crm_engine_members add column if not exists arrival_event_at timestamptz;
alter table public.crm_engine_members add column if not exists first_call_at timestamptz;
