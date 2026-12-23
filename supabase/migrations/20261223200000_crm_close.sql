-- The Close mirror (server/closeSync.ts). Server only: the crm_server login
-- reads and writes it; signed-in people can't see it.
--
-- One row per Close lead: the CRM lead it is (several Close leads of one person
-- are one CRM lead), and what Close said last time (`snapshot`, null until the
-- sync has read it once), so a run only writes what changed in Close.
create table public.crm_close_leads (
  close_id text primary key check (length(close_id) between 1 and 100),
  lead_id text not null check (length(lead_id) between 1 and 200),
  snapshot jsonb,
  close_updated_at timestamptz,
  seen_at timestamptz not null default now()
);
create index crm_close_leads_lead_idx on public.crm_close_leads (lead_id);

alter table public.crm_close_leads enable row level security;
revoke all on public.crm_close_leads from anon, authenticated;
grant select, insert, update on public.crm_close_leads to crm_server;
create policy "server reads and writes" on public.crm_close_leads for all to crm_server using (true) with check (true);

-- The import of 22 December: each lead's note links every Close lead it was made from.
insert into public.crm_close_leads (close_id, lead_id)
select distinct on (m[1]) m[1], a.data ->> 'leadId'
from public.crm_activities a
cross join lateral regexp_matches(a.data ->> 'body', 'Close: https://[^[:space:]]*/(lead_[A-Za-z0-9]+)', 'g') m
where a.id like 'close-%-note'
on conflict (close_id) do nothing;
insert into public.crm_close_leads (close_id, lead_id)
select substr(id, 7), id from public.crm_leads where id like 'close-lead\_%'
on conflict (close_id) do nothing;

-- A lead as it was before its first change, so the first read of a lead can
-- tell which fields the team has changed since the import. The history table
-- itself stays closed to the server login.
create function public.crm_close_original(lead text)
returns table (old_data jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select h.old_data from public.crm_history h
  where h.table_name = 'crm_leads' and h.record_id = lead and h.op = 'UPDATE'
  order by h.id limit 1
$$;
revoke all on function public.crm_close_original(text) from public, anon, authenticated;
grant execute on function public.crm_close_original(text) to crm_server;
