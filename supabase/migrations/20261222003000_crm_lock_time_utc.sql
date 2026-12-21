-- Lock end times are stored in one form: UTC, "YYYY-MM-DDTHH:MI:SS.MSZ" (what
-- the browser's toISOString writes). A value written without a time zone is
-- read by the database as UTC but by browsers as local time, so two readers
-- could disagree on when a lock ends; normalising on write removes that.
-- Runs for every writer (people, admins, the server), before the length cap.
create or replace function public.crm_normalize_lock_times()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
  ts timestamptz;
begin
  foreach f in array array['firstDialUntil', 'nurtureClaimedUntil'] loop
    if coalesce(new.data ->> f, '') <> '' then
      ts := public.crm_try_timestamptz(new.data ->> f);
      if ts is not null and isfinite(ts) then
        new.data := jsonb_set(new.data, array[f],
          to_jsonb(to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
      end if;
    end if;
  end loop;
  return new;
end;
$$;

-- Trigger order is by name: crm_leads_guard_claim (rejects unparseable values),
-- crm_leads_guard_lock_length, then this, then crm_leads_touch. The length cap
-- reads the same instant either way; this only fixes the stored text.
create trigger crm_leads_normalize_lock_times
  before insert or update on public.crm_leads
  for each row execute function public.crm_normalize_lock_times();
