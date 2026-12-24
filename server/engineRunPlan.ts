/**
 * What one evaluation writes (server/engineRun.ts does the writing): which memberships end, which start, and what
 * goes into the outbox for the dialer. No database and no network, so it is all unit-tested.
 *
 * Switches (plan §5.1):
 * - CRM_ENGINE = off (default) | shadow | live.
 * - shadow: evaluate and write memberships, never an outbox row (nothing is ever sent).
 * - live: also needs CRM_DIALER_SENDS=1, and only lists with `sync_enabled`, a GoFunnel list id and `dialed` get
 *   outbox rows. Every other list keeps memberships only, as in shadow.
 *
 * Outbox rules (plan §5.5, §3):
 * - Removes are queued in every mode for a member the dialer may have (see `takeOff`); adds only for sending lists.
 * - A staying member whose phone changed: old number removed, new number added (a lead with no phone at entry
 *   goes in once it has one).
 * - A member with no US/Canada phone is `not_in_dialer` with the phone's reason, and nothing is sent.
 * - Shared phones: one dialer contact per phone per list. A new member whose phone another lead's member already
 *   has on that list is `in_dialer` without a send; a leaving member's phone is removed only when no other active
 *   member on that list still uses it.
 * - A leaving member whose add was never sent: the add is cancelled (stale), no remove.
 * - An add waits (`after_outbox_id`) for the remove on the same campaign: a person can be in a campaign only once.
 */

import type { Evaluation, ExitReason } from "../src/lib/engine/evaluate.js";
import type { ListId } from "../src/lib/engine/lists.js";
import type { PhoneState } from "./engineFacts.js";

export type EngineMode = "off" | "shadow" | "live";

export function engineMode(value: string | undefined): EngineMode {
  const v = (value ?? "").trim().toLowerCase();
  return v === "shadow" || v === "live" ? v : "off";
}

/** dialer_status on crm_engine_members. Null: nothing was sent (shadow, or the list isn't sending yet). */
export type DialerStatus = "pending" | "in_dialer" | "not_in_dialer" | "removed" | "failed";

export interface EngineList {
  list_id: ListId;
  gf_campaign_id: string | null;
  gf_list_id: string | null;
  dialed: boolean;
  sync_enabled: boolean;
  sort: number;
}

/** This list's adds and removes go to the dialer now. */
export function sendable(list: EngineList | undefined, mode: EngineMode, sendsOn: boolean): boolean {
  return !!list && mode === "live" && sendsOn && list.dialed && list.sync_enabled && !!list.gf_list_id;
}

/** An active (not exited) membership of this lead. */
export interface ActiveMember {
  id: number;
  list_id: ListId;
  phone10: string | null;
  dialer_status: string | null;
}

/** An open (pending / sending / failed) outbox row of this lead. */
export interface OpenOutbox {
  id: number;
  member_id: number;
  op: "add" | "remove";
  state: "pending" | "sending" | "failed";
  list_id: ListId;
}

export interface PlanInput {
  evaluation: Pick<Evaluation, "enter" | "exit">;
  members: readonly ActiveMember[];
  openOutbox: readonly OpenOutbox[];
  lists: ReadonlyMap<ListId, EngineList>;
  mode: EngineMode;
  sendsOn: boolean;
  phone10: string | null;
  phoneState: PhoneState;
  /** The phone's reason in words, for the "Not in dialer" chip. */
  phoneReason: string | null;
  /**
   * `phoneKey(list, phone10)` for every phone that ANOTHER lead's active member has in the dialer (or on its way)
   * on that list: an add there would be a second contact, and a remove would take the other lead off too.
   */
  othersInDialer: ReadonlySet<string>;
}

export const phoneKey = (listId: string, phone10: string) => `${listId}:${phone10}`;

export interface ExitWrite {
  memberId: number;
  reason: ExitReason;
}
export interface RemoveWrite {
  memberId: number;
  phone10: string;
  /** Wait for this outbox row first (an add still in flight). */
  afterOutboxId: number | null;
}
export interface EnterWrite {
  listId: ListId;
  dueExitAt: number | null;
  phone10: string | null;
  dialerStatus: DialerStatus | null;
  dialerReason: string | null;
  /** Queue an add for it. */
  add: boolean;
  /** The add waits for an existing outbox row… */
  afterOutboxId: number | null;
  /** …or for the remove this plan queues for that member (same campaign). */
  afterRemoveOfMember: number | null;
}
/** A member that stays on its list but whose phone changed (or got one): old number off, new number on. */
export interface RephoneWrite {
  memberId: number;
  listId: ListId;
  phone10: string | null;
  dialerStatus: DialerStatus | null;
  dialerReason: string | null;
  add: boolean;
  afterOutboxId: number | null;
  afterRemoveOfMember: number | null;
}
export interface LeadWritePlan {
  exits: ExitWrite[];
  cancelOutbox: number[];
  removes: RemoveWrite[];
  enters: EnterWrite[];
  rephones: RephoneWrite[];
}

const SHARED_PHONE = "same phone as another lead on this list";

/** The dialer may have this member's number: an add went, is going, or failed after possibly landing. */
export const mayBeInDialer = (status: string | null) => status === "in_dialer" || status === "pending" || status === "failed";

export function planLeadWrites(input: PlanInput): LeadWritePlan {
  const { evaluation, members, openOutbox, lists, mode, sendsOn } = input;
  const plan: LeadWritePlan = { exits: [], cancelOutbox: [], removes: [], enters: [], rephones: [] };
  const campaignOf = (listId: ListId) => lists.get(listId)?.gf_campaign_id ?? null;

  // Removes queued here, by campaign, so an add on the same campaign can wait for them.
  const removeOnCampaign = new Map<string, { memberId: number } | { outboxId: number }>();
  for (const o of openOutbox) {
    const campaign = campaignOf(o.list_id);
    if (o.op === "remove" && campaign) removeOnCampaign.set(campaign, { outboxId: o.id });
  }

  /**
   * Takes this member's number off its list. In EVERY mode: a member the dialer may have (left over from live
   * mode) gets its remove queued, which goes once the engine is live with CRM_DIALER_SENDS again, even with the
   * list's sync switched off (a rollback must never strand people in the dialer). Returns true if a remove was queued.
   */
  const takeOff = (member: ActiveMember): boolean => {
    const add = openOutbox.find((o) => o.member_id === member.id && o.op === "add");
    // Never sent: the add is stale, and there is nothing to take off.
    if (add && add.state === "pending") {
      plan.cancelOutbox.push(add.id);
      return false;
    }
    if (add?.state === "failed") plan.cancelOutbox.push(add.id);
    if (!mayBeInDialer(member.dialer_status) || !member.phone10) return false;
    // Another lead's member on this list still uses the phone: it stays (the sender checks again before sending).
    if (input.othersInDialer.has(phoneKey(member.list_id, member.phone10))) return false;
    plan.removes.push({ memberId: member.id, phone10: member.phone10, afterOutboxId: add?.state === "sending" ? add.id : null });
    const campaign = campaignOf(member.list_id);
    if (campaign) removeOnCampaign.set(campaign, { memberId: member.id });
    return true;
  };

  /** What a member with the lead's current phone gets on this list. */
  const entry = (listId: ListId): Pick<EnterWrite, "phone10" | "dialerStatus" | "dialerReason" | "add"> => {
    const list = lists.get(listId);
    // Nurture: worked by hand, never sent (§8a.17).
    if (list && !list.dialed) return { phone10: input.phone10, dialerStatus: null, dialerReason: null, add: false };
    // No US/Canada phone: not in the dialer, and nothing is sent (§5.5). Safe in shadow too.
    if (!input.phone10) return { phone10: null, dialerStatus: "not_in_dialer", dialerReason: input.phoneReason ?? input.phoneState, add: false };
    if (!sendable(list, mode, sendsOn)) return { phone10: input.phone10, dialerStatus: null, dialerReason: null, add: false };
    if (input.othersInDialer.has(phoneKey(listId, input.phone10))) return { phone10: input.phone10, dialerStatus: "in_dialer", dialerReason: SHARED_PHONE, add: false };
    return { phone10: input.phone10, dialerStatus: "pending", dialerReason: null, add: true };
  };
  const waitFor = (listId: ListId) => {
    const wait = removeOnCampaign.get(campaignOf(listId) ?? "");
    return {
      afterOutboxId: wait && "outboxId" in wait ? wait.outboxId : null,
      afterRemoveOfMember: wait && "memberId" in wait ? wait.memberId : null,
    };
  };

  const leaving = new Set<number>();
  for (const exit of evaluation.exit) {
    const member = members.find((m) => m.list_id === exit.listId);
    if (!member) continue;
    leaving.add(member.id);
    plan.exits.push({ memberId: member.id, reason: exit.reason });
    takeOff(member);
  }

  // Staying members whose phone changed: the old number comes off, the new one goes on.
  for (const member of members) {
    if (leaving.has(member.id) || member.phone10 === input.phone10) continue;
    if (lists.get(member.list_id)?.dialed === false) continue;
    takeOff(member);
    const next = entry(member.list_id);
    plan.rephones.push({ memberId: member.id, listId: member.list_id, ...next, ...(next.add ? waitFor(member.list_id) : { afterOutboxId: null, afterRemoveOfMember: null }) });
  }

  for (const enter of evaluation.enter) {
    const next = entry(enter.listId);
    plan.enters.push({ listId: enter.listId, dueExitAt: enter.dueExitAt, ...next, ...(next.add ? waitFor(enter.listId) : { afterOutboxId: null, afterRemoveOfMember: null }) });
  }
  return plan;
}

/** The members to compare against: Nurture's owner is the claimant the engine saved last time. */
export function membersForEvaluate(members: readonly ActiveMember[], claimedBy: string | null) {
  return members.map((m) => (m.list_id === "nurture" ? { listId: m.list_id, owner: claimedBy } : { listId: m.list_id }));
}
