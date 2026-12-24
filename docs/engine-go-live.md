# Engine go-live runbook

How the list engine (plan §4.5, §7 PR 8) goes from switched off to dialing, in order. Each step needs the one
before it. Nothing here reaches a lead until step 7, and step 7 is one list at a time.

Env vars are set on Vercel (Production). `sync_enabled` is a column in `crm_engine_lists` (Supabase SQL editor).
"Status" = `GET /api/engine/status` signed in as an admin; "dry-run report" = `GET /api/engine/bootstrap`.

0. **Before anything.** Apply `supabase/migrations/20261224210000_crm_engine_sweep.sql` and
   `20261224220000_crm_engine_fixes.sql` (the engine reads and writes `close_seen_at` / `fail_count`). Then fill every
   lead's Close copy: an admin sends `POST /api/engine/close-backfill?kind=copy` (GET only to Close; `&dry=1` first to
   see the counts) again and again until it answers `done: true`; `GET /api/engine/close-backfill` shows progress.
1. **Shadow mode.** Set `CRM_ENGINE=shadow` and `GOFUNNEL_ENGINE_API_KEY` (the engine's own key, never
   `GOFUNNEL_API_KEY`). The tick works out the lists every minute and sends nothing.
   *Check:* status shows mode `shadow` and a recent tick with no error.
2. **Bootstrap.** An admin sends `POST /api/engine/bootstrap`. Every lead is marked; the ticks place 300 a minute
   from each lead's history. New arrivals and real changes go first; the go-live marks wait behind them.
   *Check:* the dry-run report's `waitingToBeEvaluated` reaches 0.
   Then the **Close call history** (§4.5): `POST /api/engine/close-backfill?kind=calls` (25 leads a call, `&batch=`
   up to 100) until `done: true`. It raises `connected_at` for leads someone already spoke to in Close and marks
   them; the next ticks re-place them.
3. **Dry-run counts review.** Send the owner the per-list counts from the dry-run report (who is on each list, who
   is held back and why), and the split by where leads came from (`byLeadSource`: `close`, `dialer`, `crm`):
   a crowd of `dialer` leads on Urgent / Speed To Lead means bulk-imported dialer leads with recent dates. Urgent and Speed To Lead should hold only the last 3 minutes / 24 hours; past bookings
   with no outcome are on no list. **Owner OK before going on.**
4. **Setup script.** `npx tsx --env-file=.env scripts/engineSetup.ts` (dry run: read-only, prints what it would
   create and the manual steps). Review it, get the **owner's OK**, then run it again with `--apply`. It creates
   the campaigns (paused, 8am–7pm lead-local) and the lists with their cadences, and saves their ids in
   `crm_engine_lists` (Urgent and Speed To Lead share one campaign, §8a.21). Then do the manual steps it prints in
   the dialer: attach each list to its campaign in order, rosters, caller ID. Leave every campaign **paused**.
   Confirm the placeholder cadences with Raff. *Check:* re-run the dry run: nothing left to create, no attach steps
   left, no problems. Note: once `gf_list_id` is set, the stops job scopes its stops to the non-engine lists (§6).
5. **Close webhook subscription (owner).** Once the Close webhook PR (plan §5.2, PR 5) is live, the owner creates
   the subscription in Close and sets its secret on Vercel. *Check:* a new Close lead is in the CRM and on Urgent
   (shadow) within a minute; a repeated event does nothing.
6. **`CRM_ENGINE=live`** (with `CRM_DIALER_SENDS=1`). Still nothing is sent: every list's `sync_enabled` is off.
   *Check:* status shows mode `live`, no pending or failed sends.
7. **`sync_enabled` one list at a time.** `update crm_engine_lists set sync_enabled = true where list_id = '<id>'`,
   then switch that list's campaign on in the dialer (owner's OK each time). Suggested order: Urgent + Speed To Lead
   (one campaign) first, then the chain lists, then webinar, post-booking and 7FRT. Before Direct Bookings or Webinar
   Direct: Calendly sync is on and covers the closers' calendars (§8.8).
8. **Checks after each list.** In status: members `in_dialer`, no failed sends, the last error empty, Urgent speed
   (p50/p95 from Close event to first call). In the dialer: the list's count matches, the first live lead rings, an
   answered call takes the lead off every chain and webinar list, and nobody is dialed by two chain campaigns.
   Anything wrong: set that list's `sync_enabled` back to false and pause its campaign.

## Rollback

Sends need `CRM_ENGINE=live` and `CRM_DIALER_SENDS=1`. While both hold, the engine always sends its **removes**,
whatever a list's `sync_enabled` says, so nobody is left in the dialer by a switch-off.

- **Take one list back** (people off it, nothing new added): `update crm_engine_lists set sync_enabled = false where
  list_id = '<id>'`, and pause its campaign. Within a few minutes the engine cancels that list's unsent adds and
  removes everyone it put there. *Check:* status shows no `in_dialer` / `pending` members on that list and no open
  removes. Switching it back on re-adds the current members.
- **Take everything back:** do the above for every list, wait until status shows no `in_dialer` / `pending` members
  and no open sends, then set `CRM_ENGINE=shadow` (or `off`).
- **Stop all sends at once** (emergency): `CRM_ENGINE=shadow` or `CRM_DIALER_SENDS=0`. Nothing is sent, and people
  already in the dialer STAY there; removes for leads that leave their lists queue up and go out when sends are
  back on. Use the per-list steps above to empty the lists.
