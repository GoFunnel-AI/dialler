# Working rules (read before any task)

Short on purpose. When the owner corrects something that applies to every task, add one line here as its own small PR.

## This project

- What it is: **License & Scale CRM**, the sales workspace Raff Talbot's team uses, white-labelling GoFunnel's dialer. React + Vite + TypeScript + Tailwind, plus Vercel Functions under `api/`. Sign-in is real (Supabase Auth). Calls are real: they happen only inside the GoFunnel dialer iframe (`src/components/DialerFrame.tsx`), and call stats come from GoFunnel's API. Leads, contacts, sets, tasks, activity, chat and notifications are saved in Supabase (`crm_*` tables, one JSON record per row, team-only access, live updates over Realtime: `src/lib/crmSync.ts`); the browser keeps only the person's own session and settings.
- Main branch: `main`.
- Start it locally: `npm install`, copy `.env` in (see `.env.example`), then `npx vite --host 127.0.0.1 --port <your port> --strictPort`. `/api/*` runs locally through the dev server (`vite.config.ts` `devApi`), the same files Vercel deploys.
- Checks: `npx tsc --noEmit` (type check), `npm run build` (prod build, runs the type check), `npm test` (unit tests).
- Outside services:
  - **GoFunnel dialer API** (`server/gofunnel.ts`, key `GOFUNNEL_API_KEY`, server-side only). REST under `/api/v1/dialer`, call stats from the dialer MCP `report` tool. Guide: `app/docs/dialer-api/guide.html` in the gofunnel repo. Click-to-call sends `"test": true` while `GOFUNNEL_TEST_CALLS` is not `0` (every check runs, no phone rings). The iframe needs this site listed in the dialer under Settings → Developers → Websites.
  - **Supabase** project `eczmgnyspekdqfrxzctw` (eu-west-1): Auth + `public.profiles` (display name, role, `dialer_agent` = the GoFunnel agent email/id a person dials as). Migrations in `supabase/migrations/`. The direct DB host is IPv6-only: use the pooler (`aws-1-eu-west-1.pooler.supabase.com`). Add people in the Supabase dashboard (Authentication → Add user); a trigger creates their profile as a `setter` with no dialer seat, then an admin sets `display_name` (must be the exact name the CRM screens use for that person, e.g. a setter name), `role` and `dialer_agent` in the `profiles` table. Public sign-ups must stay off (Authentication → Sign In / Providers). The server writes CRM records as the `crm_server` database login (`CRM_DATABASE_URL`, server-side only, `server/crmDb.ts`): it can reach the `crm_*` tables and read `profiles`, nothing else.
  - **Texts** (`api/texts.ts`, `server/texts.ts`): SMS go out through the dialer's texts API (`POST /api/v1/dialer/texts`, sent from the texting numbers of the dialer workspace `GOFUNNEL_API_KEY` belongs to). Off by default: unless `CRM_TEXTS_ENABLED` is exactly `1`, the server refuses every text and logs nothing. Only the owner turns it on. Email is not connected.
  - **Leads added in the CRM → dialer list** (`api/push/leads.ts`, `server/pushLeads*.ts`, picker in Settings via `api/push/leads-settings.ts`): referrals and other leads added in the CRM go to the dialer list an admin picks in Settings (MCP `add_leads`), once each, so the auto-dialer can call them. Off until an admin picks a list; picking one never sends leads that were already in the CRM.
  - **Dialer sends switch** (`server/dialerSends.ts`): the sends around this line (smart lists, new leads, DNC, stops) run only while the server env `CRM_DIALER_SENDS` is exactly `1`. Off until `GOFUNNEL_API_KEY` is the client's own dialer workspace.
  - **Smart lists → auto-dialer** (`api/push/lists.ts`, `api/push/lists-sync.ts`, `server/listSync*.ts`, `src/lib/dialerViews.ts`, tables `crm_list_links` / `crm_list_members`): an admin's "Send to dialer" on a smart list makes a dialer list on the campaign they pick and keeps the two the same every five minutes. Do Not Call, booked, won, bad-fit and non-US/Canada leads never go. It never switches a campaign on.
  - **CRM Do Not Call → dialer DNC list** (`api/push/dnc.ts`, `server/dncPush*.ts`, table `crm_dialer_dnc`): a lead marked DNC has its phones added to the dialer's Do Not Call list within a minute; a number comes off again only if the CRM added it and no DNC lead still has it.
  - **Booked / won / bad-fit leads → dialer stops** (`api/push/stops.ts`, `server/pushStops*.ts`, table `crm_dialer_stops`): a lead with a booked, rescheduled, completed or won set, or marked Bad Fit / Unqualified, gets `POST /stops` within a minute: unscoped (every list) while no `crm_engine_lists.gf_list_id` is set; once one is, scoped to every list `GET /lists` returns except the engine's (hand-dial and inbound lists then get no stops; no list left = no stop sent); when that ends the CRM releases only its own stop, and nobody is put back on a list.
  - **List engine → dialer lists** (`api/engine/tick.ts` every minute, `server/engineRun.ts`, facts `server/engineFacts.ts`, rules `src/lib/engine/`, sender `server/engineSync*.ts`, tables `crm_engine_*`; status `api/engine/status.ts`, go-live `api/engine/bootstrap.ts`): puts each lead on the right list (Urgent, Speed To Lead, …) and adds or removes it on that list's GoFunnel list. `CRM_ENGINE` = `off` (default) | `shadow` (works out the lists, sends nothing) | `live` (also sends, only with `CRM_DIALER_SENDS=1` and `sync_enabled` on the list), with its own key `GOFUNNEL_ENGINE_API_KEY`, never `GOFUNNEL_API_KEY`. Going live needs the owner's OK: steps in `docs/engine-go-live.md`; campaigns and lists via `scripts/engineSetup.ts` (dry run by default). Rollback (removes always go while live, even with a list's sync off) is in the same doc; the go-live Close backfills run on Vercel via `api/engine/close-backfill.ts`.
  - **Close → CRM** (`api/sync/close.ts`, `server/closeSync.ts`, rules in `server/closePlan.ts`, table `crm_close_leads`): every minute, new leads and what changed on leads, contacts and deals in Close come into the CRM. Off unless `CLOSE_SYNC` is `1`; key `CLOSE_API_KEY`. It only reads Close. Writing to Close can start one of its workflows, which text and email real leads: nothing may write there without the owner's OK.
  - **Dialer webhooks** (`api/webhooks/gofunnel.ts`, mapping in `server/dialerEvents.ts`, writes in `server/dialerStore.ts`, secret `GOFUNNEL_WEBHOOK_SECRET`): the dialer posts every call and text (`call.*`, `text.*`) here, signed; they land on the lead's timeline as `gf-call-<callId>` / `gf-text-<textId>`. Endpoint registered with the API key (`POST /api/v1/dialer/webhook-endpoints`); repeats are skipped by event id (`crm_dialer_events`).
  - **Calendly** (`api/calendly/booking.ts`, `server/calendly.ts`; sync `api/sync/calendly.ts`, `server/calendlySync*.ts`; key `CALENDLY_API_TOKEN`, server-side only): Book Them In books on the event in `CALENDLY_EVENT_TYPE` ("Agency Systems Call [OBND]"), or on a picked closer's own "DM Setter" event. A booking emails and texts the lead, so it is off unless `CALENDLY_BOOKING` is `1`; only the owner turns it on. While it is off, an admin sees it with `?calendly=preview` on a lead's page. With `CALENDLY_SYNC` = `1`, sales calls booked, cancelled or moved in Calendly come into the CRM every minute (read only: the CRM adds no webhook to Calendly, and other tools' webhooks there are never touched).
  - **Google Calendar** (`api/calendar/google.ts`, `server/googleCalls*.ts`): calls the team types straight into a closer's Google Calendar show on the CRM's calendar, read live and read-only (no set or lead is made, so they aren't in the numbers and the dialer isn't stopped for them). A service account reads the calendars each closer shares with it (`GOOGLE_CALENDAR_KEY`, `GOOGLE_CALENDARS`); off until both are set.
  - Anything new that would reach a real person — a text, an email, Slack, a payment — first gets a `C` line in `.claude/risk-classes.txt` for its SDK and wrapper, and a line here.
- Deploys: GoFunnel's Vercel (`vercel.json`: SPA rewrite that leaves `/api/` to the functions). Set the same env vars there (Production + Preview). Treat the host config as class C.
- Status file: `.agents/NEXT.md` in the main folder. From a worktree, the main folder is the first line of `git worktree list`.
- Prompts for new chats: `.agents/prompts/` in the main folder, next to the status file. Never inside a worktree: it is deleted with it.

## How we work (agent playbook)

**One manager chat, one chat per task.** A task chat (a *lane*) works through one task as a stream of small changes, each
one concern, hours not days, and merges its own PRs by class. The manager chat keeps `NEXT.md`, writes the task prompts,
decides the merge order when two PRs touch the same files, and releases (skill `manager`). A lane never takes over another
lane's task or edits its files; starting a reviewer agent for its own PR is fine.

**Plan first.** A new screen, flow or piece of the system gets a short plan (what the owner will see, the test table, what's
left out), and nothing is built until the owner says "continue". Small pieces of an approved plan need no "continue": decide
from the plan and say what you decided in the PR. A question ("can we…?", "should we…?") gets an answer, not code, and
nothing starts until the owner says go.

**Each change goes through the same loop:**
1. Start a branch from the newest `main` in your own worktree. First change of the task:
   `git fetch origin && git worktree add --no-track -b <task>/<slice> ../<project>-<task> origin/main`
   Every later change, in the same worktree:
   `git -C ../<project>-<task> fetch origin && git -C ../<project>-<task> switch --no-track -c <task>/<next-slice> origin/main`
   (no remote: drop the fetch and use `main`). Copy `.env` in the first time. Your shell goes back to the main folder after each command,
   so start every command with `cd ../<project>-<task> &&` (or use `git -C`). Never commit from the main folder.
2. Write the test table (skill `smoke`) before building.
3. Build.
4. Run the checks this change touches (type check, the test files it touches). The manager runs the full suite daily.
5. Push (`git push -u origin HEAD`) and open the PR.
6. Merge as soon as the Vercel build check is green (`gh pr merge --squash`), whatever the class: the owner's standing rule
   since 2026-12-21. AI review (skills `ship-change` and `babysit`) runs after the merge; a real finding gets a follow-up PR.
7. Test it on production (skill `smoke`, against https://dialler-client.vercel.app, signed in as the smoke account): every
   row, one screenshot each, and look at each screenshot. No local dev servers: PR previews sit behind Vercel's login, and
   the dialer frame only opens on sites on its Websites list. Broken on production: a fix PR right away, same loop.
8. Update your row in `NEXT.md`: done, the PR, what changed.

**You test, not the owner.** Never hand the owner something you haven't clicked through yourself. Same failure twice:
change the approach, don't retry the same thing.

**Say plainly what was and wasn't checked.** Fix a red test at its cause; never loosen or skip a test to make it pass.

## Never touch what's live

- While building: no production database, no live accounts, no real customers' data. Run your own copy of the app on its own
  ports with its own data and fake data that looks real ("Dana Ortiz, Ortiz Roofing", not "Test 123"). Fake phone numbers
  only from 555-0100 to 555-0199.
- **Nothing reaches a real person without the owner's OK:** no call, text, email, Slack message or payment. Tests use the
  service's test or sandbox mode; on a Twilio trial account, calling the owner's own verified number is fine. On a live
  account, stop at the button: don't press Send / Call / Pay / Delete there.
- **Keys** live only in `.env`: never in git, a commit, a PR, a screenshot or a chat. Read a key by its exact name; never
  print its value.

## Git

- Never work on `main` directly and never push to it; changes reach `main` only through PRs (no GitHub: only through
  `ship-change`'s `merge --ff-only`).
- Never `git stash`: the stash list is shared by every worktree, so one chat's stash can pop into another's work.
- `git status` first. Changes you didn't make belong to another chat: work in your own worktree.
- One commit per change, plain-English subject. Commit and push before pausing ("WIP: …").

## Shared machine

- Other chats run at the same time. Use the port block your prompt gives you; if it has none, pick one no `NEXT.md` row
  uses and write it in your row. Always set ports explicitly.
- Stop only processes you started (by PID, never by name or pattern). When done: stop your servers, remove your worktree,
  clear your row's ports. Keep the branch.
- Temporary files go in a scratch folder, not the repo. Screenshots never go in the repo.

## Don't overdo it

- Build what was asked. No new features, rewrites or "nice to haves" the owner didn't ask for: list them in one line instead.
- Before building something big, look for what already exists: the service's official SDK or integration, a maintained
  open-source project (check its licence and last commit). Build only the gap.
- At most 2 rounds of review-and-fix per PR. Still finding new problems after 2: cut it back to the smallest version, or
  park it with one line on what's left. Class B's one extra fresh review comes after those rounds; if it finds a real
  problem, treat the PR as C.
- Keep basic work basic: the smallest check that proves it works.

## Ending a chat

When a chat finishes its task, or gets long, it writes the next chat's prompt to `.agents/prompts/<task>-<date>.md` in the
main folder (what's done, what's next, branches, ports, anything not finished), adds one line to `NEXT.md` pointing at it,
and gives the owner the line to paste: `Read .agents/prompts/<file> and do it.`

## Talking to the owner

Plain English, short, outcome first. Answer the question that was asked. No preambles. When you need something from the
owner, put every ask in one list, with links and exactly what to send back.
