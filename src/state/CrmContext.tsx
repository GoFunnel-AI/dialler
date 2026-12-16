import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CURRENT_USER } from "../data/seed";
import { freshState, loadState, saveState } from "../lib/storage";
import type {
  Activity,
  CallMode,
  ChatMessage,
  CrmState,
  Lead,
  LeadStatus,
  Notification,
  Opportunity,
  Task,
} from "../types";
import { partsET } from "../lib/format";

export const COOLDOWN_SECONDS = 300;
// A setter is signed out after 10 minutes with no user input anywhere in the
// app (clicks, key presses, or tab becoming visible). Calls pause the timer.
export const IDLE_SIGNOUT_SECONDS = 10 * 60;
export const DPL_TARGET_LOW = 2.5;
export const DPL_TARGET_HIGH = 3.5;
export const COMPANY_DOMAIN = "licenseandscale.com";

export interface SignInResult {
  ok: boolean;
  reason?: string;
}

interface CrmApi {
  state: CrmState;
  toast: string | null;
  highlightId: string | null;
  flash: (message: string) => void;
  updateLead: (id: string, patch: Partial<Lead>) => void;
  setStatus: (id: string, status: LeadStatus) => void;
  addActivity: (activity: Omit<Activity, "id">) => string;
  addTask: (task: Omit<Task, "id" | "completed" | "completedAt">) => void;
  completeTask: (id: string) => void;
  addOpportunity: (opp: Omit<Opportunity, "id">) => void;
  updateOpportunity: (id: string, patch: Partial<Opportunity>) => void;
  addFile: (leadId: string, name: string) => void;
  reset: () => void;

  // --- Setter dashboard additions ---
  signIn: (email: string, password: string) => SignInResult;
  signOut: (reason?: string) => void;
  touchDial: () => void;
  setOnCall: (active: boolean) => void;
  claimLead: (leadId: string, startedFromMole?: boolean) => Lead | undefined;
  postChat: (body: string, conversationId?: string) => void;
  dismissNotification: (id: string) => void;
  pushNotification: (notification: Omit<Notification, "id" | "at">) => void;
  logDial: (args: { leadId: string; outcome: Activity["outcome"]; durationSec: number; mode?: CallMode; fromMole?: boolean }) => { ok: boolean; reason?: string };
  sendWhisperflow: (leadId: string) => void;
  cooldownRemaining: (leadId: string) => number;
  needsReauth: boolean;
  clearReauth: () => void;
  celebrate: (name: string, dialCount: number, mine?: boolean) => void;
  clearCelebration: () => void;
  logSummitSet: (setter: string, leadName?: string) => void;
}

export const DIAL_MILESTONE = 100;

const CrmContext = createContext<CrmApi | null>(null);

function nid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function samePartsETDay(iso: string, today: { y: number; m: number; d: number }): boolean {
  const p = partsET(new Date(iso));
  return p.y === today.y && p.m === today.m && p.d === today.d;
}

const TEMPLATE_WHISPERFLOW = (setter: string) =>
  `Hey, it's just ${setter} here with Cameron England, just gave you a quick ring, but the line didn't seem to connect on my end, I saw you opted in for either the resource or booked a call about potentially starting, we can easily do that, I'll give you a call back within the next 30 minutes.`;

export function CrmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CrmState>(() => loadState());
  const [toast, setToast] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    saveState(state);
  }, [state]);

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2400);
  }, []);

  const mark = useCallback((id: string) => {
    setHighlightId(id);
    window.setTimeout(() => setHighlightId((current) => (current === id ? null : current)), 2400);
  }, []);

  const updateLead = useCallback((id: string, patch: Partial<Lead>) => {
    setState((current) => ({
      ...current,
      leads: current.leads.map((lead) => (lead.id === id ? { ...lead, ...patch } : lead)),
    }));
  }, []);

  const addActivity = useCallback(
    (activity: Omit<Activity, "id">) => {
      const id = nid("act");
      setState((current) => ({ ...current, activities: [{ ...activity, id }, ...current.activities] }));
      mark(id);
      return id;
    },
    [mark],
  );

  const setStatus = useCallback(
    (id: string, status: LeadStatus) => {
      const current = stateRef.current;
      const lead = current.leads.find((item) => item.id === id);
      if (!lead || lead.status === status) return;
      const contact = current.contacts.find((item) => item.leadId === id);
      updateLead(id, { status });
      addActivity({
        leadId: id,
        contactId: contact?.id ?? "",
        kind: "status",
        at: new Date().toISOString(),
        user: CURRENT_USER,
        body: `Status set to ${status}`,
      });
      flash(`Status set to ${status}`);
    },
    [addActivity, flash, updateLead],
  );

  const addTask = useCallback((task: Omit<Task, "id" | "completed" | "completedAt">) => {
    setState((current) => ({
      ...current,
      tasks: [{ ...task, id: nid("task"), completed: false }, ...current.tasks],
    }));
  }, []);

  const completeTask = useCallback(
    (id: string) => {
      const current = stateRef.current;
      const task = current.tasks.find((item) => item.id === id);
      if (!task || task.completed) return;
      const when = new Date().toISOString();
      const contact = current.contacts.find((item) => item.leadId === task.leadId);
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((item) => (item.id === id ? { ...item, completed: true, completedAt: when } : item)),
      }));
      addActivity({
        leadId: task.leadId,
        contactId: contact?.id ?? "",
        kind: "task",
        at: when,
        user: CURRENT_USER,
        title: task.text,
      });
      flash("Task completed");
    },
    [addActivity, flash],
  );

  const addOpportunity = useCallback((opp: Omit<Opportunity, "id">) => {
    setState((current) => ({
      ...current,
      opportunities: [{ ...opp, id: nid("opp") }, ...current.opportunities],
    }));
  }, []);

  const updateOpportunity = useCallback((id: string, patch: Partial<Opportunity>) => {
    setState((current) => ({
      ...current,
      opportunities: current.opportunities.map((opp) => (opp.id === id ? { ...opp, ...patch } : opp)),
    }));
  }, []);

  const addFile = useCallback((leadId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setState((current) => ({
      ...current,
      leads: current.leads.map((lead) =>
        lead.id === leadId
          ? { ...lead, files: [...lead.files, { id: nid("file"), name: trimmed, addedAt: new Date().toISOString() }] }
          : lead,
      ),
    }));
  }, []);

  const reset = useCallback(() => {
    setState(freshState());
    setNeedsReauth(false);
    flash("Example data restored");
  }, [flash]);

  const signIn = useCallback<CrmApi["signIn"]>(
    (email, password) => {
      const trimmed = email.trim().toLowerCase();
      if (!trimmed || !password) return { ok: false, reason: "Enter your work email and password." };
      if (!trimmed.endsWith(`@${COMPANY_DOMAIN}`)) {
        return { ok: false, reason: `Only @${COMPANY_DOMAIN} accounts can sign in.` };
      }
      const nowIso = new Date().toISOString();
      setState((current) => ({
        ...current,
        session: {
          ...current.session,
          signedInAs: CURRENT_USER,
          email: trimmed,
          sessionStart: nowIso,
          lastDialAt: nowIso,
        },
      }));
      setNeedsReauth(false);
      flash(`Signed in as ${trimmed}`);
      return { ok: true };
    },
    [flash],
  );

  const signOut = useCallback<CrmApi["signOut"]>(
    (reason) => {
      setState((current) => ({
        ...current,
        session: { ...current.session, signedInAs: null, email: null, sessionStart: null, lastDialAt: null },
      }));
      if (reason === "idle") setNeedsReauth(true);
      flash(reason === "idle" ? "Signed out — 10 min with no activity" : "Signed out");
    },
    [flash],
  );

  const touchDial = useCallback(() => {
    setState((current) => ({ ...current, session: { ...current.session, lastDialAt: new Date().toISOString() } }));
  }, []);

  // A setter on a call (ringing or connected) never counts as idle, however
  // long the call runs. The Power Dialer flips this when its phase changes;
  // the idle timer skips signing the user out while it is true, and refreshes
  // the stamp on both edges so the moment a call ends the full 10 minutes
  // starts fresh.
  const onCallRef = useRef(false);
  const [onCallTick, setOnCallTick] = useState(0);
  const setOnCall = useCallback<CrmApi["setOnCall"]>((active) => {
    if (onCallRef.current === active) return;
    onCallRef.current = active;
    setOnCallTick((v) => v + 1);
    setState((current) => ({ ...current, session: { ...current.session, lastDialAt: new Date().toISOString() } }));
  }, []);

  const pushNotification = useCallback<CrmApi["pushNotification"]>((notification) => {
    setState((current) => ({
      ...current,
      notifications: [
        { ...notification, id: nid("ntf"), at: new Date().toISOString() },
        ...current.notifications,
      ],
    }));
  }, []);

  const dismissNotification = useCallback<CrmApi["dismissNotification"]>((id) => {
    setState((current) => ({
      ...current,
      notifications: current.notifications.filter((item) => item.id !== id),
      session: {
        ...current.session,
        claimQueue: current.session.claimQueue.filter((leadId) => {
          const ntf = current.notifications.find((n) => n.id === id);
          return !ntf || ntf.leadId !== leadId;
        }),
      },
    }));
  }, []);

  const claimLead = useCallback<CrmApi["claimLead"]>(
    (leadId) => {
      const current = stateRef.current;
      const lead = current.leads.find((item) => item.id === leadId);
      if (!lead) return undefined;
      const me = current.session.signedInAs ?? CURRENT_USER;
      setState((prev) => ({
        ...prev,
        leads: prev.leads.map((item) => (item.id === leadId ? { ...item, owner: me, setter: me } : item)),
        notifications: prev.notifications.filter((n) => n.leadId !== leadId),
        session: {
          ...prev.session,
          claimQueue: prev.session.claimQueue.filter((id) => id !== leadId),
        },
      }));
      flash("Lead claimed · dialing now");
      return { ...lead, owner: me, setter: me };
    },
    [flash],
  );

  const postChat = useCallback<CrmApi["postChat"]>(
    (body, conversationId) => {
      const trimmed = body.trim();
      if (!trimmed) return;
      const me = stateRef.current.session.signedInAs ?? CURRENT_USER;
      const convId = conversationId ?? stateRef.current.conversations[0]?.id ?? "chan-general";
      const message: ChatMessage = {
        id: nid("chat"),
        at: new Date().toISOString(),
        user: me,
        body: trimmed,
        conversationId: convId,
      };
      setState((current) => ({ ...current, chat: [...current.chat.slice(-999), message] }));
    },
    [],
  );

  const logDial = useCallback<CrmApi["logDial"]>(
    ({ leadId, outcome, durationSec, mode, fromMole }) => {
      const current = stateRef.current;
      const lead = current.leads.find((item) => item.id === leadId);
      if (!lead) return { ok: false, reason: "Lead not found." };
      const cooldownAt = current.session.cooldowns[leadId];
      if (cooldownAt && new Date(cooldownAt).getTime() > Date.now()) {
        return { ok: false, reason: "This lead is on cooldown. Send the Whisperflow text instead." };
      }
      const nowIso = new Date().toISOString();
      const createdMs = new Date(lead.createdAt).getTime();
      const ageHours = (Date.now() - createdMs) / 3600_000;
      const resolvedMode: CallMode = mode ?? (ageHours <= 48 ? "triage" : "outbound");
      const contact = current.contacts.find((item) => item.leadId === leadId);
      const me = current.session.signedInAs ?? CURRENT_USER;
      const until = new Date(Date.now() + COOLDOWN_SECONDS * 1000).toISOString();
      const activityId = nid("act");
      const today = partsET(new Date(nowIso));
      const dialsToday =
        current.activities.filter(
          (a) => a.kind === "call" && a.user === me && samePartsETDay(a.at, today),
        ).length + 1;
      const hitMilestone = dialsToday > 0 && dialsToday % DIAL_MILESTONE === 0;
      setState((prev) => ({
        ...prev,
        activities: [
          {
            id: activityId,
            leadId,
            contactId: contact?.id ?? "",
            kind: "call",
            at: nowIso,
            user: me,
            direction: "outbound",
            outcome,
            durationSec,
            mode: resolvedMode,
            fromMole: !!fromMole,
          },
          ...prev.activities,
        ],
        session: {
          ...prev.session,
          lastDialAt: nowIso,
          cooldowns: { ...prev.session.cooldowns, [leadId]: until },
        },
        celebration: hitMilestone
          ? { id: nid("celebrate"), at: nowIso, name: me, dialCount: dialsToday, mine: true }
          : prev.celebration,
      }));
      mark(activityId);
      return { ok: true };
    },
    [mark],
  );

  const celebrate = useCallback<CrmApi["celebrate"]>((name, dialCount, mine = false) => {
    setState((prev) => ({
      ...prev,
      celebration: { id: nid("celebrate"), at: new Date().toISOString(), name, dialCount, mine },
    }));
  }, []);

  const clearCelebration = useCallback<CrmApi["clearCelebration"]>(() => {
    setState((prev) => (prev.celebration ? { ...prev, celebration: null } : prev));
  }, []);

  const logSummitSet = useCallback<CrmApi["logSummitSet"]>((setter, leadName) => {
    setState((prev) => {
      const summit = prev.summit;
      const nowIso = new Date().toISOString();
      const lastIso = summit.lastAt[setter];
      const withinHour = lastIso ? Date.now() - new Date(lastIso).getTime() < 60 * 60_000 : false;
      const nextStreak = withinHour ? (summit.streak[setter] ?? 1) + 1 : 1;
      return {
        ...prev,
        summit: {
          ...summit,
          counts: { ...summit.counts, [setter]: (summit.counts[setter] ?? 0) + 1 },
          lastAt: { ...summit.lastAt, [setter]: nowIso },
          streak: { ...summit.streak, [setter]: nextStreak },
          log: [{ id: nid("summit"), setter, at: nowIso, leadName }, ...summit.log].slice(0, 30),
        },
      };
    });
  }, []);

  const sendWhisperflow = useCallback<CrmApi["sendWhisperflow"]>(
    (leadId) => {
      const current = stateRef.current;
      const me = current.session.signedInAs ?? CURRENT_USER;
      const contact = current.contacts.find((item) => item.leadId === leadId);
      addActivity({
        leadId,
        contactId: contact?.id ?? "",
        kind: "sms",
        at: new Date().toISOString(),
        user: me,
        direction: "outbound",
        body: TEMPLATE_WHISPERFLOW(me.split(" ")[0] ?? me),
        syncedFrom: "twilio",
      });
      flash("Whisperflow text sent");
    },
    [addActivity, flash],
  );

  const cooldownRemaining = useCallback<CrmApi["cooldownRemaining"]>(
    (leadId) => {
      const iso = state.session.cooldowns[leadId];
      if (!iso) return 0;
      const diff = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
      return diff;
    },
    [state.session.cooldowns],
  );

  // Idle timer: sign the user out after 10 min with no user input anywhere in
  // the app. Any click, keypress or tab becoming visible resets it (see the
  // global listener effect below). Mouse movement alone does not count. While
  // onCallRef is true the check is paused.
  useEffect(() => {
    if (!state.session.signedInAs || !state.session.lastDialAt) return;
    const interval = window.setInterval(() => {
      if (onCallRef.current) return;
      const current = stateRef.current;
      if (!current.session.signedInAs || !current.session.lastDialAt) return;
      const idleMs = Date.now() - new Date(current.session.lastDialAt).getTime();
      if (idleMs >= IDLE_SIGNOUT_SECONDS * 1000) {
        signOut("idle");
      }
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [signOut, state.session.signedInAs, state.session.lastDialAt, onCallTick]);

  // Any click, key press or tab becoming visible counts as activity and
  // refreshes the idle timer. Mouse movement on its own does not — the owner
  // asked for actual input, not cursor jiggling. Listeners are only wired
  // while someone is signed in to avoid leaking work from the sign-in screen.
  useEffect(() => {
    if (!state.session.signedInAs) return;
    const touch = () => touchDial();
    const onVisible = () => {
      if (document.visibilityState === "visible") touch();
    };
    document.addEventListener("pointerdown", touch, { passive: true });
    document.addEventListener("keydown", touch, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("pointerdown", touch);
      document.removeEventListener("keydown", touch);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [state.session.signedInAs, touchDial]);

  const clearReauth = useCallback(() => setNeedsReauth(false), []);

  const api = useMemo<CrmApi>(
    () => ({
      state,
      toast,
      highlightId,
      flash,
      updateLead,
      setStatus,
      addActivity,
      addTask,
      completeTask,
      addOpportunity,
      updateOpportunity,
      addFile,
      reset,
      signIn,
      signOut,
      touchDial,
      setOnCall,
      claimLead,
      postChat,
      dismissNotification,
      pushNotification,
      logDial,
      sendWhisperflow,
      cooldownRemaining,
      needsReauth,
      clearReauth,
      celebrate,
      clearCelebration,
      logSummitSet,
    }),
    [
      state,
      toast,
      highlightId,
      flash,
      updateLead,
      setStatus,
      addActivity,
      addTask,
      completeTask,
      addOpportunity,
      updateOpportunity,
      addFile,
      reset,
      signIn,
      signOut,
      touchDial,
      setOnCall,
      claimLead,
      postChat,
      dismissNotification,
      pushNotification,
      logDial,
      sendWhisperflow,
      cooldownRemaining,
      needsReauth,
      clearReauth,
      celebrate,
      clearCelebration,
      logSummitSet,
    ],
  );

  return <CrmContext.Provider value={api}>{children}</CrmContext.Provider>;
}

export function useCrm(): CrmApi {
  const ctx = useContext(CrmContext);
  if (!ctx) throw new Error("useCrm must be used inside CrmProvider");
  return ctx;
}

export { TEMPLATE_WHISPERFLOW };
