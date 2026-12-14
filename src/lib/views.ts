import { CURRENT_USER } from "../data/seed";
import { civilInET } from "./format";
import type { Activity, CrmState, Lead, Opportunity } from "../types";

export type DotKind = "neutral" | "red" | "green" | "warn";
export type ViewGroup = "setter" | "pinned";

export interface SmartView {
  id: string;
  name: string;
  dot: DotKind;
  group?: ViewGroup;
  match: (lead: Lead, state: CrmState, now: Date) => boolean;
}

function sameETCivilDay(iso: string, now: Date): boolean {
  const target = civilInET(new Date(iso));
  const today = civilInET(now);
  return target.y === today.y && target.m === today.m && target.d === today.d;
}

export function latestByLead(activities: Activity[], now = new Date()): Map<string, Activity> {
  const cutoff = now.getTime();
  const sorted = [...activities].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  const map = new Map<string, Activity>();
  for (const activity of sorted) {
    if (new Date(activity.at).getTime() > cutoff) continue;
    if (!map.has(activity.leadId)) map.set(activity.leadId, activity);
  }
  return map;
}

export function primaryOpp(leadId: string, opportunities: Opportunity[]): Opportunity | undefined {
  return opportunities
    .filter((opp) => opp.leadId === leadId)
    .sort((a, b) => +new Date(b.setAt) - +new Date(a.setAt))[0];
}

function hasPhone(lead: Lead, state: CrmState): boolean {
  return state.contacts.some((c) => c.leadId === lead.id && c.phone.trim().length > 0);
}

function leadOpps(lead: Lead, state: CrmState): Opportunity[] {
  return state.opportunities.filter((o) => o.leadId === lead.id);
}

function hoursSince(iso: string, now: Date): number {
  return (now.getTime() - new Date(iso).getTime()) / 3600_000;
}

export const SMART_VIEWS: SmartView[] = [
  {
    id: "todays-sets",
    name: "Today's Sets",
    dot: "green",
    group: "setter",
    match: (lead, state, now) =>
      leadOpps(lead, state).some((opp) => sameETCivilDay(opp.setAt, now)),
  },
  {
    id: "my-future-sets",
    name: "My Future Sets",
    dot: "green",
    group: "setter",
    match: (lead, state, now) => {
      if (lead.owner !== CURRENT_USER) return false;
      return leadOpps(lead, state).some(
        (opp) => opp.status === "Demo Booked" && new Date(opp.demoAt).getTime() > now.getTime(),
      );
    },
  },
  {
    id: "lead-magnet",
    name: "00. Lead Magnet Opt-In Leads",
    dot: "neutral",
    match: (lead) => lead.leadMagnet,
  },
  {
    id: "dialler-14",
    name: "dialler 14 day old + list",
    dot: "neutral",
    match: (lead, state, now) => {
      const ageH = hoursSince(lead.createdAt, now);
      if (ageH < 14 * 24) return false;
      if (!hasPhone(lead, state)) return false;
      if (lead.status !== "Potential" && lead.status !== "Qualified") return false;
      return !leadOpps(lead, state).some((o) => o.status === "Won" || o.status === "Lost");
    },
  },
  {
    id: "no-shows",
    name: "06. No Shows & Cancels",
    dot: "red",
    match: (lead, state) => leadOpps(lead, state).some((o) => o.status === "No Show" || o.status === "Cancelled"),
  },
  {
    id: "speed-to-lead",
    name: "01. Speed To Lead",
    dot: "green",
    match: (lead, _state, now) =>
      hoursSince(lead.createdAt, now) <= 48 && (lead.status === "Potential" || lead.status === "Qualified"),
  },
  {
    id: "organic-7",
    name: "07. Organic Leads (<7 Days)",
    dot: "green",
    match: (lead, _state, now) => lead.source === "organic" && hoursSince(lead.createdAt, now) < 7 * 24,
  },
  {
    id: "no-phone",
    name: "13. New Leads - No Phone",
    dot: "warn",
    match: (lead, state, now) =>
      !hasPhone(lead, state) && hoursSince(lead.createdAt, now) < 21 * 24 && lead.status === "Potential",
  },
  {
    id: "setter-seg",
    name: "12. Setter Segmentations",
    dot: "warn",
    match: (lead, state) => {
      if (lead.status !== "Potential" && lead.status !== "Qualified") return false;
      if (!lead.setter) return false;
      return !leadOpps(lead, state).some((o) => o.status === "Won" || o.status === "Lost" || o.status === "Cancelled");
    },
  },
  {
    id: "junior",
    name: "11-23 Junior Leads",
    dot: "neutral",
    match: (lead) => lead.setter === "Junior Samuels",
  },
  {
    id: "lost-hot",
    name: "06. Lost from Hot List",
    dot: "warn",
    match: (lead) => lead.lostFromHot,
  },
  {
    id: "neglected",
    name: "05. Neglected Deals (Team)",
    dot: "warn",
    match: (lead, state, now) => {
      const open = leadOpps(lead, state).some((o) => o.status === "Demo Booked" || o.status === "Demo Completed");
      if (!open) return false;
      const last = latestByLead(state.activities, now).get(lead.id);
      if (!last) return true;
      return now.getTime() - new Date(last.at).getTime() >= 5 * 86400000;
    },
  },
];

export function leadsInView(view: SmartView, state: CrmState, now = new Date()): Lead[] {
  return state.leads.filter((lead) => view.match(lead, state, now));
}

export function inboxLeads(state: CrmState, now = new Date()): Lead[] {
  const latest = latestByLead(state.activities, now);
  return state.leads
    .filter((lead) => lead.status === "Potential" || lead.status === "Qualified")
    .map((lead) => ({
      lead,
      t: latest.get(lead.id) ? new Date(latest.get(lead.id)!.at).getTime() : 0,
    }))
    .sort((a, b) => b.t - a.t || a.lead.name.localeCompare(b.lead.name))
    .slice(0, 31)
    .map((row) => row.lead);
}

export function unreadCount(state: CrmState, now = new Date()): number {
  const since = now.getTime() - 48 * 3600_000;
  const ids = new Set<string>();
  for (const activity of state.activities) {
    if (
      (activity.kind === "sms" || activity.kind === "email") &&
      activity.direction === "inbound" &&
      new Date(activity.at).getTime() >= since
    ) {
      ids.add(activity.leadId);
    }
  }
  return ids.size;
}

export function getList(key: string, state: CrmState, now = new Date()): { title: string; leads: Lead[] } {
  if (key === "inbox") return { title: "Text/Email Responses", leads: inboxLeads(state, now) };
  if (key === "leads" || key === "") return { title: "Leads", leads: state.leads };
  if (key.startsWith("view:")) {
    const view = SMART_VIEWS.find((v) => v.id === key.slice(5));
    if (!view) return { title: "Leads", leads: [] };
    return { title: view.name, leads: leadsInView(view, state, now) };
  }
  return { title: "Leads", leads: state.leads };
}

export function findView(id: string): SmartView | undefined {
  return SMART_VIEWS.find((view) => view.id === id);
}
