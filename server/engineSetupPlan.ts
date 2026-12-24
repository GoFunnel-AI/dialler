/**
 * The list engine's one-time GoFunnel setup, as pure planning (plan §3, §7 PR 8, owner decisions §8a). The script
 * `scripts/engineSetup.ts` reads the dialer and `crm_engine_lists`, asks `planSetup` what is missing, and (only with
 * --apply) creates it.
 *
 * Campaigns (§8a.17, §8a.21):
 * - ONE "Speed To Lead" campaign holds the Urgent list (priority 1) and the Speed To Lead list (priority 2). Neither
 *   list sits on any other campaign, so a new lead can't be dialed by two chain campaigns at once.
 * - Every other dialed list gets its own campaign holding only its own list.
 * - Nurture gets none: the claimant works it by hand.
 *
 * Every campaign is created PAUSED (GoFunnel's create_campaign always is), calling 8am–7pm in the lead's own time
 * (§3, Raff's 17 Dec rule). The dialer won't make a list straight on a paused campaign, and its API has no way to
 * attach a list to a campaign later, so lists are made on no campaign and a person attaches them in the dialer
 * (`manualSteps`).
 *
 * Idempotent: a campaign or list is found first by the id `crm_engine_lists` already holds, then by its exact name
 * (case and spacing ignored), and is never created twice. Anything ambiguous is a `problem`, and --apply refuses.
 */

import { LIST_IDS, LISTS, type ListId } from "../src/lib/engine/lists.js";

/** Every name the setup makes starts with this, so the engine's campaigns and lists stand out in the dialer. */
export const NAME_PREFIX = "Engine · ";

/** Calling hours on every engine campaign (§3): 8:00 to 19:00 in the lead's local time, one window for every state. */
export const CAMPAIGN_SETTINGS = { callStartMinute: 480, callEndMinute: 1140, stateCallingHours: false } as const;

// ── Cadences (GoFunnel's flat cadence, `set_list_cadence` / `create_list` shape) ───────────────────────────────────

export interface CadenceCall {
  kind: "call";
  double: boolean;
  /** Queue priority of this call, 0 to 99. The first call's is where the list's new people wait (§1). */
  priority?: number;
}
export interface CadenceWait {
  kind: "wait";
  minutes: number;
}
export type CadenceStep = CadenceCall | CadenceWait;
export interface CadenceBucket {
  steps: CadenceStep[];
  position: "top" | "bottom";
  onAnswer: "remove" | "keep";
  onFinish: "remove" | "keep";
}
export interface Cadence {
  version: 1;
  buckets: [CadenceBucket];
}

const call = (double: boolean, priority?: number): CadenceCall =>
  priority === undefined ? { kind: "call", double } : { kind: "call", double, priority };
const wait = (minutes: number): CadenceWait => ({ kind: "wait", minutes });

/** Urgent (§8a.2, §3): one double dial at priority 99. On finish: keep (the engine takes the lead off at 3 minutes). */
const URGENT_STEPS: CadenceStep[] = [call(true, 99)];

/** Speed To Lead (§8a.4): a double dial on entry, then a double dial every 4 hours within the 24 hours (0, 4, …, 20 h). */
const STL_STEPS: CadenceStep[] = [call(true), ...Array.from({ length: 5 }, () => [wait(240), call(true)]).flat()];

/**
 * PLACEHOLDER: Raff's settings, to confirm. One single call a day for 30 days: long enough for every list's window
 * (the engine takes people off when their window ends). Change it in the dialer, or here and re-run with --recadence.
 */
const PLACEHOLDER_STEPS = (firstPriority?: number): CadenceStep[] => [
  call(false, firstPriority),
  ...Array.from({ length: 29 }, () => [wait(1440), call(false)]).flat(),
];

export interface ListCadence {
  cadence: Cadence;
  /** True while the call spacing is the placeholder ("Raff's settings, to confirm"). */
  placeholder: boolean;
}

/** The cadence each dialed list is created with (§3, §8a.2, §8a.4). */
export function cadenceFor(id: ListId): ListCadence {
  const bucket = (steps: CadenceStep[], position: "top" | "bottom", onAnswer: "remove" | "keep", onFinish: "remove" | "keep") => ({
    version: 1 as const,
    buckets: [{ steps, position, onAnswer, onFinish }] as [CadenceBucket],
  });
  switch (LISTS[id].family) {
    case "chain":
      if (id === "urgent") return { cadence: bucket(URGENT_STEPS, "top", "remove", "keep"), placeholder: false };
      if (id === "stl") return { cadence: bucket(STL_STEPS, "top", "remove", "remove"), placeholder: false };
      return { cadence: bucket(PLACEHOLDER_STEPS(), "bottom", "remove", "remove"), placeholder: true };
    case "webinar":
      // Webinar Direct waits at priority 90 (§1, §3).
      return { cadence: bucket(PLACEHOLDER_STEPS(id === "web_direct" ? 90 : undefined), "bottom", "remove", "remove"), placeholder: true };
    case "post":
    case "parallel":
      // Post-booking lists and 7FRT: keep / keep (§3). The engine, not the dialer, decides who is on them.
      return { cadence: bucket(PLACEHOLDER_STEPS(), "bottom", "keep", "keep"), placeholder: true };
    case "claim":
      throw new Error(`${id} is worked by hand and has no cadence`);
  }
}

/** GoFunnel's own cadence rules (legacy-model.ts `bucketError`), so a bad cadence is caught before anything is sent. */
export function cadenceProblem(c: Cadence): string | null {
  const [b] = c.buckets;
  let dials = 0;
  let previous: "call" | "wait" | null = null;
  for (const s of b.steps) {
    if (s.kind === "call") {
      if (s.priority !== undefined && (!Number.isInteger(s.priority) || s.priority < 0 || s.priority > 99)) return "a call's priority is not 0 to 99";
      dials += s.double ? 2 : 1;
    } else {
      if (previous !== "call") return "must start with a call and never wait twice in a row";
      if (!Number.isInteger(s.minutes) || s.minutes < 1 || s.minutes > 40320) return "a wait is not 1 to 40320 minutes";
    }
    previous = s.kind;
  }
  if (previous !== "call") return "must end with a call";
  if (dials > 60) return `has ${dials} dials; the most is 60`;
  return null;
}

/** "double dial at 0, 4h, 8h" style summary for the printout. */
export function cadenceSummary(c: Cadence): string {
  const [b] = c.buckets;
  const calls: string[] = [];
  let at = 0;
  for (const s of b.steps) {
    if (s.kind === "wait") at += s.minutes;
    else calls.push(`${s.double ? "double" : "single"}@${at === 0 ? "0" : at % 1440 === 0 ? `${at / 1440}d` : at % 60 === 0 ? `${at / 60}h` : `${at}m`}${s.priority ? ` p${s.priority}` : ""}`);
  }
  const shown = calls.length > 6 ? [...calls.slice(0, 3), `… ${calls.length - 4} more …`, calls[calls.length - 1]] : calls;
  return `${shown.join(", ")}; redial ${b.position}; on answer ${b.onAnswer}; on finish ${b.onFinish}`;
}

// ── Campaigns ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface CampaignSpec {
  /** "stl" for the shared Urgent + Speed To Lead campaign, else the list's own id. */
  key: string;
  name: string;
  /** Waterfall order on this campaign: priority 1 is dialed first. */
  lists: { listId: ListId; priority: number }[];
}

/** The engine's campaigns (§8a.17, §8a.21). */
export function campaignSpecs(): CampaignSpec[] {
  const specs: CampaignSpec[] = [
    { key: "stl", name: `${NAME_PREFIX}Speed To Lead`, lists: [{ listId: "urgent", priority: 1 }, { listId: "stl", priority: 2 }] },
  ];
  for (const id of LIST_IDS) {
    if (id === "urgent" || id === "stl" || !LISTS[id].dialed) continue;
    specs.push({ key: id, name: `${NAME_PREFIX}${LISTS[id].name}`, lists: [{ listId: id, priority: 1 }] });
  }
  return specs;
}

export const listName = (id: ListId): string => `${NAME_PREFIX}${LISTS[id].name}`;

/** The dialed lists, in the engine's order. */
export const DIALED_LISTS: ListId[] = LIST_IDS.filter((id) => LISTS[id].dialed);

// ── What exists ────────────────────────────────────────────────────────────────────────────────────────────────────

/** A campaign as GET /api/v1/dialer/campaigns answers it (active and paused; archived ones aren't listed). */
export interface DialerCampaign {
  id: string;
  name: string;
  status: string;
  lists?: { list_id: string; name?: string; priority: number }[];
}
/** A root list as GET /api/v1/dialer/lists answers it. */
export interface DialerList {
  id: string;
  name: string;
  campaign_ids?: string[];
}
export interface DialerState {
  campaigns: DialerCampaign[];
  lists: DialerList[];
}
/** A `crm_engine_lists` row, as far as setup cares. */
export interface EngineListRow {
  list_id: string;
  gf_campaign_id: string | null;
  gf_list_id: string | null;
}

// ── The plan ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface CampaignStep {
  spec: CampaignSpec;
  /** The dialer campaign already there, or null: create it with `args`. */
  existing: DialerCampaign | null;
  args: Record<string, unknown>;
}
export interface ListStep {
  listId: ListId;
  name: string;
  campaignKey: string;
  existing: DialerList | null;
  /** create_list arguments: an empty list on no campaign, with its cadence. */
  args: Record<string, unknown>;
  placeholder: boolean;
}
export interface SetupPlan {
  campaigns: CampaignStep[];
  lists: ListStep[];
  /** Ambiguous or contradictory state: --apply refuses until a person sorts it out. */
  problems: string[];
  /** Worth a look, but nothing blocks. */
  notes: string[];
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const sameId = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

function find<T extends { id: string; name: string }>(
  items: readonly T[],
  dbId: string | null,
  name: string,
  what: string,
  problems: string[],
): T | null {
  if (dbId) {
    const byId = items.find((i) => sameId(i.id, dbId));
    if (byId) return byId;
    problems.push(`crm_engine_lists names ${what} ${dbId} for "${name}", but the dialer has no such ${what} (archived or deleted?). Clear that id or restore the ${what}.`);
    return null;
  }
  const byName = items.filter((i) => norm(i.name) === norm(name));
  if (byName.length > 1) {
    problems.push(`The dialer has ${byName.length} ${what}s named "${name}" (${byName.map((i) => i.id).join(", ")}). Rename or archive the extras.`);
    return null;
  }
  return byName[0] ?? null;
}

/** What to create, given what the dialer and `crm_engine_lists` already hold. */
export function planSetup(state: DialerState, rows: readonly EngineListRow[]): SetupPlan {
  const problems: string[] = [];
  const notes: string[] = [];
  const row = (id: ListId) => rows.find((r) => r.list_id === id) ?? null;
  const specs = campaignSpecs();

  const campaigns: CampaignStep[] = specs.map((spec) => {
    const dbIds = [...new Set(spec.lists.map((l) => row(l.listId)?.gf_campaign_id?.toLowerCase()).filter((x): x is string => !!x))];
    if (dbIds.length > 1) {
      problems.push(`crm_engine_lists gives ${spec.lists.map((l) => l.listId).join(" and ")} different campaigns (${dbIds.join(", ")}); they must share one (§8a.21).`);
    }
    const existing = dbIds.length > 1 ? null : find(state.campaigns, dbIds[0] ?? null, spec.name, "campaign", problems);
    if (existing && existing.status !== "paused") notes.push(`"${existing.name}" is already ${existing.status} in the dialer.`);
    return { spec, existing, args: { name: spec.name, ...CAMPAIGN_SETTINGS } };
  });

  const lists: ListStep[] = [];
  for (const step of campaigns) {
    for (const { listId } of step.spec.lists) {
      const name = listName(listId);
      const existing = find(state.lists, row(listId)?.gf_list_id ?? null, name, "list", problems);
      const { cadence, placeholder } = cadenceFor(listId);
      const bad = cadenceProblem(cadence);
      if (bad) problems.push(`The cadence for "${name}" ${bad}.`);
      lists.push({ listId, name, campaignKey: step.spec.key, existing, args: { name, kind: "empty", cadence }, placeholder });
    }
  }

  // A list on a campaign it doesn't belong to (§8a.21: Urgent and Speed To Lead only on their own campaign).
  for (const l of lists) {
    if (!l.existing) continue;
    const own = campaigns.find((c) => c.spec.key === l.campaignKey)?.existing?.id;
    for (const cid of l.existing.campaign_ids ?? []) {
      if (sameId(cid, own)) continue;
      const other = state.campaigns.find((c) => sameId(c.id, cid));
      notes.push(`"${l.name}" is also on the campaign "${other?.name ?? cid}". Take it off there (only its own campaign may dial it).`);
    }
  }
  return { campaigns, lists, problems, notes };
}

/** The ids each list ends up with: what existed, plus what --apply created (by campaign key and list id). */
export interface ResolvedIds {
  campaigns: Record<string, string>;
  lists: Partial<Record<ListId, string>>;
}

export function existingIds(plan: SetupPlan): ResolvedIds {
  const ids: ResolvedIds = { campaigns: {}, lists: {} };
  for (const c of plan.campaigns) if (c.existing) ids.campaigns[c.spec.key] = c.existing.id;
  for (const l of plan.lists) if (l.existing) ids.lists[l.listId] = l.existing.id;
  return ids;
}

/** The `crm_engine_lists` rows to update, only where they differ. Urgent and Speed To Lead get the same campaign. */
export function dbUpdates(plan: SetupPlan, ids: ResolvedIds, rows: readonly EngineListRow[]): EngineListRow[] {
  const out: EngineListRow[] = [];
  for (const l of plan.lists) {
    const gf_campaign_id = ids.campaigns[l.campaignKey] ?? null;
    const gf_list_id = ids.lists[l.listId] ?? null;
    if (!gf_campaign_id || !gf_list_id) continue;
    const had = rows.find((r) => r.list_id === l.listId);
    if (had && sameId(had.gf_campaign_id, gf_campaign_id) && sameId(had.gf_list_id, gf_list_id)) continue;
    out.push({ list_id: l.listId, gf_campaign_id, gf_list_id });
  }
  return out;
}

/** The steps only a person can do in the dialer, for what is not done yet (`state` = the dialer after setup). */
export function manualSteps(plan: SetupPlan, state: DialerState, ids: ResolvedIds): string[] {
  const steps: string[] = [];
  for (const c of plan.campaigns) {
    const cid = ids.campaigns[c.spec.key];
    const live = state.campaigns.find((x) => sameId(x.id, cid));
    const name = `"${c.spec.name}"`;
    const todo: string[] = [];
    for (const { listId, priority } of c.spec.lists) {
      const lid = ids.lists[listId];
      const on = live?.lists?.find((x) => sameId(x.list_id, lid));
      if (!on) todo.push(`attach the list "${listName(listId)}" at priority ${priority}`);
      else if (on.priority !== priority) todo.push(`set "${listName(listId)}" to priority ${priority} (now ${on.priority})`);
    }
    const others = (live?.lists ?? []).filter((x) => !c.spec.lists.some((l) => sameId(ids.lists[l.listId], x.list_id)));
    for (const o of others) todo.push(`take off the list "${o.name ?? o.list_id}" (this campaign dials only its own ${c.spec.lists.length > 1 ? "two lists" : "list"})`);
    todo.push("keep the list order on \"In order\" (Waterfall)");
    todo.push("put the agents on its roster");
    todo.push("check the caller ID (it starts on the workspace's first number) and the dial method / lines per agent");
    todo.push("check calling hours: 8:00 to 19:00 lead-local, state calling hours off");
    steps.push(`${name}${cid ? ` (${cid})` : ""}: ${todo.join("; ")}.`);
  }
  const placeholders = plan.lists.filter((l) => l.placeholder).map((l) => `"${l.name}"`);
  if (placeholders.length) steps.push(`Confirm the call spacing with Raff for ${placeholders.join(", ")} (placeholder: one call a day for 30 days). Change it in the dialer, or in server/engineSetupPlan.ts and re-run with --apply --recadence.`);
  steps.push("Switch each campaign on in the dialer only with the owner's OK, and only when its list's sync_enabled goes on (docs/engine-go-live.md).");
  return steps;
}
