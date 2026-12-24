/**
 * One-time GoFunnel setup for the list engine (plan §3, §7 PR 8; campaigns per §8a.17 and §8a.21). Rules and the
 * plan itself: server/engineSetupPlan.ts. Go-live order: docs/engine-go-live.md.
 *
 *   npx tsx --env-file=.env scripts/engineSetup.ts                    # DRY RUN (default): reads, prints, writes nothing
 *   npx tsx --env-file=.env scripts/engineSetup.ts --apply            # creates what's missing (owner's OK first)
 *   npx tsx --env-file=.env scripts/engineSetup.ts --apply --recadence  # also re-sends every list's cadence
 *   npx tsx scripts/engineSetup.ts --offline                          # the plan from nothing: no key, no reads
 *
 * Reads (GET only, also in the dry run): GoFunnel campaigns and lists with GOFUNNEL_ENGINE_API_KEY, and
 * `crm_engine_lists` with CRM_DATABASE_URL. Writes, only with --apply:
 * - GoFunnel MCP `create_campaign` (born paused, calling 8am–7pm lead-local), `create_list` (empty, on no campaign,
 *   with its cadence), `set_list_cadence` (only with --recadence), paced to stay under 10 writes a minute;
 * - `crm_engine_lists.gf_campaign_id` / `gf_list_id` (Urgent and Speed To Lead get the same campaign).
 * It never switches a campaign on, attaches a list, sets a roster or adds a person: it prints those as the
 * manual runbook. Re-running is safe: what exists (by the id in crm_engine_lists, else by name) is reused.
 *
 * Note: once any gf_list_id is set, the stops job (server/pushStops.ts) scopes its stops to the non-engine lists
 * (plan §6, PR 6). That is intended, and is one more reason --apply needs the owner's OK.
 */

import { crmDb } from "../server/crmDb.js";
import { gofunnelRest, gofunnelTool } from "../server/gofunnel.js";
import {
  cadenceSummary,
  dbUpdates,
  existingIds,
  manualSteps,
  planSetup,
  type DialerCampaign,
  type DialerList,
  type DialerState,
  type EngineListRow,
  type ResolvedIds,
  type SetupPlan,
} from "../server/engineSetupPlan.js";

const flag = (name: string) => process.argv.includes(`--${name}`);
const APPLY = flag("apply");
const OFFLINE = flag("offline");
const RECADENCE = flag("recadence");

/** GoFunnel allows 10 writes a minute per key (plan §1): one write every 7 s stays under it. */
const WRITE_GAP_MS = 7_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Page<T> = { data?: T[]; has_more?: boolean; next_after?: string | null; error?: { code?: string; message?: string } };

async function readAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const q: string = `${path}?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`;
    const { status, body } = await gofunnelRest<Page<T>>("GET", q, undefined, { key: "engine" });
    if (status !== 200 || !Array.isArray(body.data)) throw new Error(`GET ${path}: ${status} ${body.error?.code ?? ""} ${body.error?.message ?? ""}`.trim());
    out.push(...body.data);
    if (!body.has_more || !body.next_after) return out;
    after = body.next_after;
  }
  throw new Error(`GET ${path}: more than 2,000 rows`);
}

async function readDialer(): Promise<DialerState> {
  return { campaigns: await readAll<DialerCampaign>("/campaigns"), lists: await readAll<DialerList>("/lists") };
}

async function readRows(): Promise<EngineListRow[]> {
  return crmDb()<EngineListRow[]>`select list_id, gf_campaign_id, gf_list_id from crm_engine_lists order by sort`;
}

/** The id in create_campaign's / create_list's answer. */
function idIn(answer: unknown, keys: string[]): string | null {
  const a = (answer ?? {}) as Record<string, unknown>;
  for (const k of keys) if (typeof a[k] === "string" && a[k]) return a[k] as string;
  return null;
}

function printPlan(plan: SetupPlan, rows: readonly EngineListRow[]) {
  console.log(`\n# List engine setup: ${APPLY ? "APPLY" : "DRY RUN (nothing is written; --apply to create)"}${OFFLINE ? " — OFFLINE: assumed nothing exists yet" : ""}\n`);
  console.log("## Campaigns (created PAUSED, calling 8:00–19:00 lead-local, state calling hours off)");
  for (const c of plan.campaigns) {
    const order = c.spec.lists.map((l) => `${l.priority}. ${l.listId}`).join(", ");
    console.log(`- ${c.existing ? `exists ${c.existing.id} (${c.existing.status})` : "CREATE"}  "${c.spec.name}"  lists: ${order}`);
  }
  console.log("\n## Lists (empty, made on no campaign; cadence below)");
  for (const l of plan.lists) {
    const cad = (l.args.cadence ?? null) as Parameters<typeof cadenceSummary>[0];
    const what = l.existing ? `exists ${l.existing.id}${RECADENCE ? " (cadence re-sent)" : ""}` : "CREATE";
    console.log(`- ${what}  "${l.name}"  →  ${cadenceSummary(cad)}${l.placeholder ? "  [PLACEHOLDER: Raff's settings, to confirm]" : ""}`);
  }
  const ids = existingIds(plan);
  const pending: ResolvedIds = {
    campaigns: Object.fromEntries(plan.campaigns.map((c) => [c.spec.key, ids.campaigns[c.spec.key] ?? `<new ${c.spec.key} campaign>`])),
    lists: Object.fromEntries(plan.lists.map((l) => [l.listId, ids.lists[l.listId] ?? `<new ${l.listId} list>`])),
  };
  console.log("\n## crm_engine_lists updates");
  const ups = dbUpdates(plan, pending, rows);
  if (!ups.length) console.log("- none");
  for (const u of ups) console.log(`- ${u.list_id}: gf_campaign_id=${u.gf_campaign_id} gf_list_id=${u.gf_list_id}`);
  if (plan.notes.length) console.log(`\n## Notes\n${plan.notes.map((n) => `- ${n}`).join("\n")}`);
  if (plan.problems.length) console.log(`\n## PROBLEMS (--apply refuses until these are sorted)\n${plan.problems.map((p) => `- ${p}`).join("\n")}`);
}

function printRunbook(plan: SetupPlan, state: DialerState, ids: ResolvedIds) {
  console.log("\n## Still to do by hand in the dialer (no API for these)");
  manualSteps(plan, state, ids).forEach((s, i) => console.log(`${i + 1}. ${s}`));
}

async function apply(plan: SetupPlan, rows: readonly EngineListRow[]): Promise<ResolvedIds> {
  const ids = existingIds(plan);
  let writes = 0;
  const write = async <T>(tool: string, args: Record<string, unknown>): Promise<T> => {
    if (writes++ > 0) await sleep(WRITE_GAP_MS);
    return gofunnelTool<T>(tool, args, { key: "engine" });
  };
  for (const c of plan.campaigns) {
    if (c.existing) continue;
    const id = idIn(await write("create_campaign", c.args), ["campaignId", "id"]);
    if (!id) throw new Error(`create_campaign "${c.spec.name}" answered without an id. Re-run: it will be found by name.`);
    ids.campaigns[c.spec.key] = id;
    console.log(`created campaign "${c.spec.name}" ${id}`);
  }
  for (const l of plan.lists) {
    if (l.existing) {
      if (RECADENCE) {
        await write("set_list_cadence", { listId: l.existing.id, cadence: l.args.cadence });
        console.log(`cadence re-sent on "${l.name}"`);
      }
      continue;
    }
    const id = idIn(await write("create_list", l.args), ["dialListId", "listId", "id"]);
    if (!id) throw new Error(`create_list "${l.name}" answered without an id. Re-run: it will be found by name.`);
    ids.lists[l.listId] = id;
    console.log(`created list "${l.name}" ${id}`);
  }
  const db = crmDb();
  for (const u of dbUpdates(plan, ids, rows)) {
    await db`update crm_engine_lists set gf_campaign_id = ${u.gf_campaign_id}, gf_list_id = ${u.gf_list_id}, updated_at = now() where list_id = ${u.list_id}`;
    console.log(`crm_engine_lists ${u.list_id}: gf_campaign_id=${u.gf_campaign_id} gf_list_id=${u.gf_list_id}`);
  }
  return ids;
}

async function main() {
  if (APPLY && OFFLINE) throw new Error("--apply needs the real state: drop --offline.");
  const empty: DialerState = { campaigns: [], lists: [] };
  const state = OFFLINE ? empty : await readDialer();
  const rows = OFFLINE ? [] : await readRows();
  const plan = planSetup(state, rows);
  printPlan(plan, rows);
  if (!APPLY) {
    printRunbook(plan, state, existingIds(plan));
    return;
  }
  if (plan.problems.length) throw new Error("Not applied: sort out the PROBLEMS above, then re-run.");
  const ids = await apply(plan, rows);
  printRunbook(plan, await readDialer(), ids);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`\nengine setup stopped: ${(err as Error).message}`);
    process.exit(1);
  });
