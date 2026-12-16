import { createSeed } from "../data/seed";
import { anchorToday, diffCivil, shiftISO } from "./format";
import { CRM_VERSION, DEFAULT_FIRST_DIAL_TEMPLATE, type Activity, type CrmState, type Lead, type Opportunity, type Task } from "../types";

export const STORAGE_KEY = "license-scale-crm-v1";

function shiftActivity(activity: Activity, days: number): Activity {
  return { ...activity, at: shiftISO(activity.at, days) };
}

function shiftLead(lead: Lead, days: number): Lead {
  return {
    ...lead,
    createdAt: shiftISO(lead.createdAt, days),
    files: lead.files.map((file) => ({ ...file, addedAt: shiftISO(file.addedAt, days) })),
  };
}

function shiftTask(task: Task, days: number): Task {
  return {
    ...task,
    dueAt: shiftISO(task.dueAt, days),
    completedAt: task.completedAt ? shiftISO(task.completedAt, days) : undefined,
  };
}

function shiftOpp(opp: Opportunity, days: number): Opportunity {
  return { ...opp, setAt: shiftISO(opp.setAt, days), demoAt: shiftISO(opp.demoAt, days) };
}

function realign(state: CrmState, now = new Date()): CrmState {
  const today = anchorToday(now);
  const days = diffCivil(state.anchor || today, today);
  if (!days) return { ...state, anchor: today };
  return {
    ...state,
    anchor: today,
    leads: state.leads.map((lead) => shiftLead(lead, days)),
    activities: state.activities.map((activity) => shiftActivity(activity, days)),
    tasks: state.tasks.map((task) => shiftTask(task, days)),
    opportunities: state.opportunities.map((opp) => shiftOpp(opp, days)),
  };
}

export function loadState(): CrmState {
  try {
    if (typeof localStorage === "undefined") return createSeed();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CrmState;
      if (parsed?.version === CRM_VERSION && Array.isArray(parsed.leads) && parsed.leads.length > 0) {
        const hydrated: CrmState = {
          ...parsed,
          settings: parsed.settings ?? { firstDialTemplate: DEFAULT_FIRST_DIAL_TEMPLATE },
          conversations: Array.isArray(parsed.conversations) && parsed.conversations.length > 0
            ? parsed.conversations
            : [
                { id: "chan-general", kind: "channel", name: "#general" },
                { id: "chan-setters", kind: "channel", name: "#setters" },
                { id: "chan-closers", kind: "channel", name: "#closers" },
                { id: "chan-wins", kind: "channel", name: "#wins" },
              ],
          summit: parsed.summit ?? {
            dailyTarget: 10,
            anchor: parsed.anchor ?? anchorToday(),
            counts: { "James Boon": 6, "Natalie Borovska": 5, "Junior Samuels": 3, "David Pedzai": 4, Hamza: 7 },
            lastAt: {},
            streak: {},
            log: [],
            dialerHours: {
              "James Boon": 0.4,
              "Natalie Borovska": 0.3,
              "Junior Samuels": 0.25,
              "David Pedzai": 0.2,
              Hamza: 0.35,
            },
          },
        };
        if (!hydrated.summit.dialerHours) {
          hydrated.summit = {
            ...hydrated.summit,
            dialerHours: {
              "James Boon": 0.4,
              "Natalie Borovska": 0.3,
              "Junior Samuels": 0.25,
              "David Pedzai": 0.2,
              Hamza: 0.35,
            },
          };
        }
        return realign(hydrated);
      }
    }
  } catch {
    /* fall through to a fresh example dataset */
  }
  return createSeed();
}

export function saveState(state: CrmState) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function freshState(): CrmState {
  if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY);
  return createSeed();
}
