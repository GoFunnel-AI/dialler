-- A login for the CRM's own server code (lead sync, dialer webhooks): it can
-- read and write the crm_* tables and read profiles, nothing else.
create role crm_server login noinherit;
grant usage on schema public to crm_server;
do $$
declare t text;
begin
  foreach t in array array['crm_leads','crm_contacts','crm_opportunities','crm_tasks','crm_activities','crm_conversations','crm_chat_messages','crm_notifications'] loop
    execute format('grant select, insert, update, delete on public.%I to crm_server', t);
    execute format('create policy "server reads and writes" on public.%I for all to crm_server using (true) with check (true)', t);
  end loop;
end $$;
grant select on public.profiles to crm_server;
create policy "server reads profiles" on public.profiles for select to crm_server using (true);

-- crm_server cannot read the auth schema: the stamp trigger runs as its owner,
-- and updated_by gets no column default (the trigger sets it; null = server).
alter function public.crm_touch() security definer;
do $$
declare t text;
begin
  foreach t in array array['crm_leads','crm_contacts','crm_opportunities','crm_tasks','crm_activities','crm_conversations','crm_chat_messages','crm_notifications'] loop
    execute format('alter table public.%I alter column updated_by drop default', t);
  end loop;
end $$;
