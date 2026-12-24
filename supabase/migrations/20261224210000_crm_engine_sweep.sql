-- The list engine's safety sweep (server/engineRun.ts, plan §5.1): every tick it re-checks leads whose crm_* rows
-- changed since the last sweep, walking (updated_at, id) forward from a watermark. These indexes keep that walk
-- from reading the whole table every minute. Read only by the engine; nothing else changes.
create index if not exists crm_leads_updated_idx on public.crm_leads (updated_at, id);
create index if not exists crm_contacts_updated_idx on public.crm_contacts (updated_at, id);
create index if not exists crm_opportunities_updated_idx on public.crm_opportunities (updated_at, id);
create index if not exists crm_activities_updated_idx on public.crm_activities (updated_at, id);
