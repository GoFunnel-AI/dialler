-- The lead sync links a new dialer lead to an earlier one with the same phone
-- only when the sync itself made that earlier lead. crm_dialer_leads is
-- written by the server alone, so its phones can be trusted; a contact any
-- team member can save (crm_contacts.phone10) can't decide where a lead goes.
alter table public.crm_dialer_leads
  add column phone10 text generated always as (right(regexp_replace(coalesce(synced ->> 'phone', ''), '\D', '', 'g'), 10)) stored;
create index crm_dialer_leads_phone10_idx on public.crm_dialer_leads (phone10);
