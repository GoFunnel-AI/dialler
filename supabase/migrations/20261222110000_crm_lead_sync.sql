-- The lead sync's own bookkeeping (server/leadSync.ts): where it got to in the
-- dialer, and every dialer lead it has already seen. Server only: the
-- crm_server login reads and writes these; signed-in people can't see them.
--
-- crm_dialer_leads is why the sync never repeats itself: a dialer lead it has
-- seen is never added again (so a lead an admin deleted stays deleted), never
-- gets a second New Lead card, and `synced` (what the dialer said last time)
-- lets a later run change only what the dialer changed, so the team's own
-- edits in the CRM are kept.

create table public.crm_sync_state (
  name text primary key check (length(name) between 1 and 100),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 20000),
  updated_at timestamptz not null default now()
);

create table public.crm_dialer_leads (
  dialer_lead_id text primary key check (length(dialer_lead_id) between 1 and 100),
  -- The CRM lead it became (gf-lead-<id>), or the lead that already had its phone.
  lead_id text not null check (length(lead_id) between 1 and 200),
  synced jsonb not null check (jsonb_typeof(synced) = 'object' and octet_length(synced::text) < 20000),
  dialer_created_at timestamptz not null,
  first_seen_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['crm_sync_state', 'crm_dialer_leads'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to crm_server', t);
    execute format('create policy "server reads and writes" on public.%I for all to crm_server using (true) with check (true)', t);
  end loop;
end $$;
