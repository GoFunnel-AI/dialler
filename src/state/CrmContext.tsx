import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { loadState, saveState } from "../lib/storage";
import { CrmSync, emptyEntities, loadEntities, sortEntity, type SyncStatus, type SyncedKey } from "../lib/crmSync";
import type {
  Activity,
  AppSettings,
  CallMode,
  ChatMessage,
  Contact,
  CrmState,
  Lead,
  LeadStatus,
  Notification,
  Opportunity,
  SetConfirmationStatus,
  Task,
} from "../types";
import { DEFAULT_FIRST_DIAL_TEMPLATE } from "../types";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { serverApi } from "../lib/serverApi";
import { sendText, textingEnabled } from "../lib/texts";
import { fillTemplate } from "../lib/textTemplate";
import {
  findPostCallDisposition,
  findPreCallDisposition,
  setStatusAfterClear,
  setStatusForOutcome,
} from "../lib/dispositions";
import { dialerCallToMerge, setterLogOnto } from "../lib/dialerCallLog";
import { leadHolder } from "../lib/leadHolder";
import { claimRenewalRefusal, claimUntilText } from "../lib/claims";
import { confirmationPatch } from "../lib/sets";

export const COOLDOWN_SECONDS = 300;
// Someone shows as Inactive after 10 minutes with no input anywhere in the app
// (clicks, key presses, or tab becoming visible). Calls pause the timer. They
// stay signed in: only Sign out signs them out (Raff's team, 23 Dec).
export const INACTIVE_SECONDS = 10 * 60;
/** The records didn't load (no network yet): try again this often. */
const LOAD_RETRY_MS = 5_000;
export const DPL_TARGET_LOW = 2.5;
export const DPL_TARGET_HIGH = 3.5;
export const COMPANY_DOMAIN = "licenseandscale.com";
/**
 * The 30-minute exclusive window for a brand-new lead on its first dial:
 * when no-one picks up and the auto SMS fires, the lead is locked to the
 * setter who dialed first for 30 minutes before anyone else can claim it.
 */
export const EXCLUSIVE_HOLD_MS = 30 * 60 * 1000;

/**
 * How long a claim (Nurture / Callback / WhatsApp) lasts: 48 hours (plan
 * §4.2, [@5:41]). The lead sits on the claimant's own Nurture list and on no
 * other list; it can't be renewed while live (§8a.12). The database caps it
 * too (crm_guard_lock_length, 20261224200000_crm_claim_48h.sql).
 */
export const NURTURE_HOLD_MS = 48 * 60 * 60 * 1000;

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
  /** Saves a lead's email / phone on its main contact (made if the lead has none). Blanks never erase what is saved. */
  saveLeadContact: (leadId: string, args: { email: string; phone: string }) => void;
  setStatus: (id: string, status: LeadStatus) => void;
  addActivity: (activity: Omit<Activity, "id">) => string;
  addTask: (task: Omit<Task, "id" | "completed" | "completedAt">) => void;
  completeTask: (id: string) => void;
  /** `id` only for a set that already has one: a call booked in Calendly. */
  addOpportunity: (opp: Omit<Opportunity, "id"> & { id?: string }) => void;
  updateOpportunity: (id: string, patch: Partial<Opportunity>) => void;
  addFile: (leadId: string, name: string) => void;
  /** Saving to the shared database: loading, saving, saved, or error (retrying). */
  syncStatus: SyncStatus;
  syncError: string | null;

  // --- Setter dashboard additions ---
  /** Real sign-in (Supabase Auth). Resolves once the profile is loaded. */
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signOut: () => void;
  touchDial: () => void;
  setOnCall: (active: boolean) => void;
  /** Claims the lead for the signed-in person; resolves once the database has
   *  the claim (undefined if it was refused, e.g. someone else holds the lead). */
  claimLead: (leadId: string, startedFromMole?: boolean) => Promise<Lead | undefined>;
  postChat: (body: string, conversationId?: string) => void;
  dismissNotification: (id: string) => void;
  pushNotification: (notification: Omit<Notification, "id" | "at">) => void;
  /** `clickToCall`: the call was placed through the dialer (its webhook record, if already here, gets this log instead of a second entry). */
  logDial: (args: { leadId: string; outcome: Activity["outcome"]; durationSec: number; mode?: CallMode; fromMole?: boolean; voicemailDrop?: boolean; clickToCall?: { requestId: string | null; startedAtMs: number | null } }) => { ok: boolean; reason?: string };
  sendWhisperflow: (leadId: string) => void;
  cooldownRemaining: (leadId: string) => number;
  /** No input for 10 minutes; back to false on the next one. */
  inactive: boolean;
  /** One-click claim (Nurture / Callback / WhatsApp): the lead is mine for 48 hours.
   *  Refused while someone else holds it, or while my own claim is live (no renewal).
   *  `extra` is saved with it either way (the pre-call disposition that claimed it). */
  markNurture: (leadId: string, extra?: Partial<Lead>) => void;
  /** Explicit Picked Up from the dialer or lead bar. Counts as a pickup in Reports. */
  markPickup: (leadId: string) => string | undefined;
  /** Confirms a set (defaults to Confirmed; also accepts WhatsApp / Reschedule Requested). */
  confirmSet: (oppId: string, status?: SetConfirmationStatus) => void;
  /** Starts the 30-min first-dial lock and, only while texting is switched on, sends the
   *  first-dial text (the Settings template). Resolves with the words sent, or null. */
  sendFirstDialSms: (leadId: string) => Promise<string | null>;
  /**
   * Tag a lead with a Pre-Call Disposition (setter-side). Updates the lead,
   * logs a "status" activity, and applies side-effects: Nurture claims the
   * lead for 48 hours, DNC toggles `lead.dnc`. Pass `id: null` to clear.
   */
  applyPreCallDisposition: (leadId: string, dispositionId: string | null) => void;
  /**
   * Tag a booked opportunity with a Post-Call Disposition (closer-side).
   * Falls back to a lead-level tag when no opportunity id is provided.
   * Pass `id: null` to clear.
   */
  applyPostCallDisposition: (
    args: { leadId: string; oppId?: string | null },
    dispositionId: string | null,
  ) => void;
  /** True if the current user may dial this lead (not locked by another setter's exclusive). */
  canClaimNow: (leadId: string) => boolean;
  /** Patch app settings (e.g. edit the first-dial SMS template). */
  updateSettings: (patch: Partial<AppSettings>) => void;
  settings: AppSettings;
  /** Add Referral button — creates a fresh lead linked back to its
   *  referrer, and an optional primary contact for phone / email. */
  addReferral: (
    fromLeadId: string,
    args: { name: string; email?: string; phone?: string; note?: string },
  ) => string;
}


const CrmContext = createContext<CrmApi | null>(null);

/** localStorage key holding the last click/key/visible time across all tabs. */
const LAST_ACTIVITY_KEY = "ls-crm-last-activity";

function sharedLastActivity(): number {
  try {
    const at = localStorage.getItem(LAST_ACTIVITY_KEY);
    const ms = at ? new Date(at).getTime() : 0;
    return Number.isFinite(ms) ? ms : 0;
  } catch {
    return 0;
  }
}

/** Merge one record someone else saved (null = they deleted it). */
function applyRemote(prev: CrmState, key: SyncedKey, id: string, rec: { id: string } | null): CrmState {
  const without = (prev[key] as { id: string }[]).filter((r) => r.id !== id);
  const next = rec ? sortEntity(key, [...without, rec] as never) : without;
  return { ...prev, [key]: next };
}

function nid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const TEMPLATE_WHISPERFLOW = (setter: string) =>
  `Hey, it's just ${setter} here with Cameron England, just gave you a quick ring, but the line didn't seem to connect on my end, I saw you opted in for either the resource or booked a call about potentially starting, we can easily do that, I'll give you a call back within the next 30 minutes.`;

export function CrmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CrmState>(() => loadState());
  const [toast, setToast] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [inactive, setInactive] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2400);
  }, []);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncRef = useRef<CrmSync | null>(null);
  const signedInAs = state.session.signedInAs;

  // Signed in: load the team's records from the database, then keep them in
  // step both ways. Signed out: drop them from this browser.
  useEffect(() => {
    if (!signedInAs) return;
    let cancelled = false;
    const sync = new CrmSync({
      apply: (key, id, rec) => setState((prev) => applyRemote(prev, key, id, rec)),
      applyAll: (changes) =>
        setState((prev) => {
          const next = { ...prev };
          for (const key of new Set(changes.map((c) => c.key))) {
            const mine = changes.filter((c) => c.key === key);
            const ids = new Set(mine.map((c) => c.id));
            const kept = (prev[key] as { id: string }[]).filter((r) => !ids.has(r.id));
            Object.assign(next, { [key]: sortEntity(key, [...kept, ...mine.flatMap((c) => c.rec ?? [])] as never) });
          }
          return next;
        }),
      status: (status, detail) => {
        setSyncStatus(status);
        setSyncError(status === "error" ? (detail ?? "Could not save") : null);
      },
      refused: (message) => flash(`Not saved: ${message}`),
    });
    setSyncStatus("loading");
    let retry = 0;
    const load = () => loadEntities().then(
      (entities) => {
        if (cancelled) return;
        setState((prev) => ({ ...prev, ...entities }));
        sync.seed(entities);
        syncRef.current = sync;
      },
      (err: unknown) => {
        if (cancelled) return;
        setSyncStatus("error");
        setSyncError(err instanceof Error ? err.message : "Could not load the CRM");
        retry = window.setTimeout(() => void load(), LOAD_RETRY_MS);
      },
    );
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(retry);
      sync.stop();
      if (syncRef.current === sync) syncRef.current = null;
      setSyncStatus("idle");
      setState((prev) => ({ ...prev, ...emptyEntities() }));
    };
  }, [signedInAs, flash]);

  useEffect(() => {
    saveState(state);
    syncRef.current?.push(state);
  }, [state]);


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

  const saveLeadContact = useCallback<CrmApi["saveLeadContact"]>((leadId, args) => {
    const email = args.email.trim();
    const phone = args.phone.trim();
    setState((current) => {
      const contact = current.contacts.find((item) => item.leadId === leadId);
      if (!contact) {
        const lead = current.leads.find((item) => item.id === leadId);
        if (!lead || (!email && !phone)) return current;
        return {
          ...current,
          contacts: [{ id: nid("con"), leadId, name: lead.name, email, phone, title: "" }, ...current.contacts],
        };
      }
      const next = { ...contact, email: email || contact.email, phone: phone || contact.phone };
      if (next.email === contact.email && next.phone === contact.phone) return current;
      return { ...current, contacts: current.contacts.map((item) => (item.id === contact.id ? next : item)) };
    });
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
        user: current.session.signedInAs ?? "",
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
        user: current.session.signedInAs ?? "",
        title: task.text,
      });
      flash("Task completed");
    },
    [addActivity, flash],
  );

  const addOpportunity = useCallback((opp: Omit<Opportunity, "id"> & { id?: string }) => {
    const id = opp.id ?? nid("opp");
    setState((current) => ({
      ...current,
      opportunities: [{ ...opp, id }, ...current.opportunities.filter((o) => o.id !== id)],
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

  const signIn = useCallback<CrmApi["signIn"]>(
    async (email, password) => {
      const trimmed = email.trim().toLowerCase();
      if (!trimmed || !password) return { ok: false, reason: "Enter your work email and password." };
      if (!trimmed.endsWith(`@${COMPANY_DOMAIN}`)) {
        return { ok: false, reason: `Only @${COMPANY_DOMAIN} accounts can sign in.` };
      }
      const { error } = await supabase.auth.signInWithPassword({ email: trimmed, password });
      if (error) {
        const wrong = /invalid login credentials/i.test(error.message);
        return { ok: false, reason: wrong ? "Wrong email or password." : error.message };
      }
      let profile: { displayName: string };
      try {
        profile = await serverApi<{ displayName: string }>("/api/me");
      } catch (err) {
        await supabase.auth.signOut({ scope: "local" });
        return { ok: false, reason: (err as Error).message };
      }
      const nowIso = new Date().toISOString();
      setState((current) => ({
        ...current,
        session: {
          ...current.session,
          signedInAs: profile.displayName,
          email: trimmed,
          sessionStart: nowIso,
          lastDialAt: nowIso,
        },
      }));
      flash(`Signed in as ${trimmed}`);
      return { ok: true };
    },
    [flash],
  );

  const signOut = useCallback<CrmApi["signOut"]>(
    () => {
      void supabase.auth.signOut({ scope: "local" });
      setState((current) => ({
        ...current,
        session: { ...current.session, signedInAs: null, email: null, sessionStart: null, lastDialAt: null },
      }));
      flash("Signed out");
    },
    [flash],
  );

  // The CRM's own "signed in" flag follows the real Supabase session: if the
  // session is gone (expired, signed out in another tab, never existed), the
  // sign-in screen shows. A check that failed only for want of a network (a
  // laptop just waking up) says nothing about the session: stay signed in.
  useEffect(() => {
    const clearIfSignedOut = (hasSession: boolean) => {
      if (hasSession) return;
      if (!stateRef.current.session.signedInAs) return;
      setState((current) => ({
        ...current,
        session: { ...current.session, signedInAs: null, email: null, sessionStart: null, lastDialAt: null },
      }));
    };
    void supabase.auth.getSession().then(({ data, error }) =>
      clearIfSignedOut(Boolean(data.session) || isAuthRetryableFetchError(error)),
    );
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") clearIfSignedOut(Boolean(session));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const touchDial = useCallback(() => {
    const nowIso = new Date().toISOString();
    setInactive(false);
    // Shared by every tab: working in one tab counts for all of them.
    try {
      localStorage.setItem(LAST_ACTIVITY_KEY, nowIso);
    } catch {
      // storage full or blocked: this tab's own timer still works
    }
    setState((current) => ({ ...current, session: { ...current.session, lastDialAt: nowIso } }));
  }, []);

  // A setter on a call (ringing or connected) never counts as idle, however
  // long the call runs. The Power Dialer flips this when its phase changes;
  // the idle timer doesn't mark the user inactive while it is true, and refreshes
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
      session: {
        ...current.session,
        dismissedNotifications: [...(current.session.dismissedNotifications ?? []).slice(-300), id],
        claimQueue: current.session.claimQueue.filter((leadId) => {
          const ntf = current.notifications.find((n) => n.id === id);
          return !ntf || ntf.leadId !== leadId;
        }),
      },
    }));
  }, []);

  const claimLead = useCallback<CrmApi["claimLead"]>(
    async (leadId) => {
      const current = stateRef.current;
      const lead = current.leads.find((item) => item.id === leadId);
      if (!lead) return undefined;
      const me = current.session.signedInAs ?? "";
      // Someone else's first-dial or nurture hold: no claim, no dial.
      const holder = leadHolder(lead, me);
      if (holder) {
        flash(`${holder} is holding this lead right now`);
        return undefined;
      }
      const claimed = { ...lead, owner: me, setter: me };
      // Wait for the database before dialing: two people can click at once, and
      // its rules (crm_guard_lead_claim) decide who gets the lead.
      const saved = syncRef.current ? syncRef.current.saveNow("leads", claimed) : Promise.resolve(true);
      setState((prev) => ({
        ...prev,
        leads: prev.leads.map((item) => (item.id === leadId ? claimed : item)),
        notifications: prev.notifications.filter((n) => n.leadId !== leadId),
        session: {
          ...prev.session,
          claimQueue: prev.session.claimQueue.filter((id) => id !== leadId),
        },
      }));
      if (!(await saved)) return undefined;
      flash("Lead claimed · dialing now");
      return claimed;
    },
    [flash],
  );

  const postChat = useCallback<CrmApi["postChat"]>(
    (body, conversationId) => {
      const trimmed = body.trim();
      if (!trimmed) return;
      const me = stateRef.current.session.signedInAs ?? "";
      const convId = conversationId ?? stateRef.current.conversations[0]?.id ?? "chan-general";
      const message: ChatMessage = {
        id: nid("chat"),
        at: new Date().toISOString(),
        user: me,
        body: trimmed,
        conversationId: convId,
      };
      setState((current) => ({ ...current, chat: [...current.chat, message] }));
    },
    [],
  );

  const logDial = useCallback<CrmApi["logDial"]>(
    ({ leadId, outcome, durationSec, mode, fromMole, voicemailDrop, clickToCall }) => {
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
      const me = current.session.signedInAs ?? "";
      const until = new Date(Date.now() + COOLDOWN_SECONDS * 1000).toISOString();
      const log = { user: me, outcome, durationSec, mode: resolvedMode, fromMole: !!fromMole, voicemailDrop: voicemailDrop || undefined };
      const target = clickToCall ? dialerCallToMerge(current.activities, leadId, clickToCall.startedAtMs, Date.now()) : null;
      const activityId = target?.id ?? nid("act");
      setState((prev) => ({
        ...prev,
        activities: target
          ? prev.activities.map((a) => (a.id === target.id ? setterLogOnto(a, log, clickToCall?.requestId ?? null) : a))
          : [
              {
                id: activityId,
                leadId,
                contactId: contact?.id ?? "",
                kind: "call",
                at: nowIso,
                direction: "outbound",
                ...log,
                ...(clickToCall ? { dialer: { fromCrm: true, ...(clickToCall.requestId ? { requestId: clickToCall.requestId } : {}) } } : {}),
              },
              ...prev.activities,
            ],
        session: {
          ...prev.session,
          lastDialAt: nowIso,
          cooldowns: { ...prev.session.cooldowns, [leadId]: until },
        },
      }));
      mark(activityId);
      return { ok: true };
    },
    [mark],
  );

  // A real text through the dialer (refused while texting is off). The server
  // logs it; it reaches the timeline live once it went out.
  const sendWhisperflow = useCallback<CrmApi["sendWhisperflow"]>(
    (leadId) => {
      const current = stateRef.current;
      const me = current.session.signedInAs ?? "";
      const contact = current.contacts.find((item) => item.leadId === leadId);
      if (!contact) return flash("This lead has no contact to text.");
      const body = TEMPLATE_WHISPERFLOW(me.split(" ")[0] ?? me);
      sendText({ leadId, contactId: contact.id, body, idempotencyKey: crypto.randomUUID() }).then(
        () => flash("Whisperflow text sent"),
        (err: unknown) => flash(err instanceof Error ? err.message : "The Whisperflow text wasn't sent."),
      );
    },
    [flash],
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

  const markNurture = useCallback<CrmApi["markNurture"]>(
    (leadId, extra) => {
      const current = stateRef.current;
      const lead = current.leads.find((l) => l.id === leadId);
      if (!lead) return;
      const me = current.session.signedInAs ?? "";
      const holder = leadHolder(lead, me);
      // No renewal while my own claim is live (§8a.12; the database refuses it too).
      const refusal = holder ? `${holder} is holding this lead right now` : claimRenewalRefusal(lead, me);
      if (refusal) {
        if (extra) updateLead(leadId, extra);
        flash(refusal);
        return;
      }
      const nowIso = new Date().toISOString();
      const until = new Date(Date.now() + NURTURE_HOLD_MS).toISOString();
      const claimed: Lead = {
        ...lead,
        ...extra,
        nurtureTaggedAt: nowIso,
        nurtureClaimedBy: me,
        nurtureClaimedUntil: until,
      };
      // Saved straight away (like claimLead) so the engine can be told once the
      // database has the claim.
      const saved = syncRef.current ? syncRef.current.saveNow("leads", claimed) : Promise.resolve(false);
      setState((prev) => ({
        ...prev,
        leads: prev.leads.map((item) => (item.id === leadId ? claimed : item)),
      }));
      const contact = current.contacts.find((c) => c.leadId === leadId);
      addActivity({
        leadId,
        contactId: contact?.id ?? "",
        kind: "note",
        at: nowIso,
        user: me,
        body: `Claimed for callback / nurture by ${me} for 48 hours.`,
      });
      flash(`Claimed for 48 hours · until ${claimUntilText(until)}`);
      // Ask the list engine to look at this lead now instead of on its next
      // pass (POST /api/engine/poke). Best effort: the save marks it anyway.
      void saved.then((ok) => {
        if (ok) void serverApi("/api/engine/poke", { body: { leadId } }).catch(() => undefined);
      });
    },
    [addActivity, flash, updateLead],
  );

  const markPickup = useCallback<CrmApi["markPickup"]>(
    (leadId) => {
      const current = stateRef.current;
      const lead = current.leads.find((l) => l.id === leadId);
      if (!lead) return undefined;
      const contact = current.contacts.find((c) => c.leadId === leadId);
      const me = current.session.signedInAs ?? "";
      const nowIso = new Date().toISOString();
      const id = nid("act");
      setState((prev) => ({
        ...prev,
        activities: [
          {
            id,
            leadId,
            contactId: contact?.id ?? "",
            kind: "call",
            at: nowIso,
            user: me,
            direction: "outbound",
            outcome: "answered",
            durationSec: 45,
            mode: "outbound",
            dispositionTag: "pickup",
          },
          ...prev.activities,
        ],
        session: { ...prev.session, lastDialAt: nowIso },
      }));
      mark(id);
      flash("Picked Up logged");
      return id;
    },
    [flash, mark],
  );

  const confirmSet = useCallback<CrmApi["confirmSet"]>(
    (oppId, status = "Confirmed") => {
      updateOpportunity(oppId, confirmationPatch(status));
      flash(`Set marked ${status}`);
    },
    [flash, updateOpportunity],
  );

  // The first dial takes the 30-min first-dial lock. While texting is switched
  // on, the first-dial text also goes out through the dialer (same server path
  // as the composer, which logs it); while it is off nothing else happens.
  const sendFirstDialSms = useCallback<CrmApi["sendFirstDialSms"]>(
    async (leadId) => {
      const current = stateRef.current;
      const lead = current.leads.find((l) => l.id === leadId);
      if (!lead) return null;
      const me = current.session.signedInAs ?? "";
      const until = new Date(Date.now() + EXCLUSIVE_HOLD_MS).toISOString();
      setState((prev) => ({
        ...prev,
        leads: prev.leads.map((l) =>
          l.id === leadId ? { ...l, firstDialBy: me, firstDialUntil: until, owner: me, setter: me } : l,
        ),
      }));
      flash("30-min first-dial lock is yours");

      const contact = current.contacts.find((c) => c.leadId === leadId);
      if (!contact || !(await textingEnabled().catch(() => false))) return null;
      const body = fillTemplate(current.settings?.firstDialTemplate || DEFAULT_FIRST_DIAL_TEMPLATE, lead, me);
      try {
        await sendText({ leadId, contactId: contact.id, body, idempotencyKey: crypto.randomUUID(), auto: true });
        return body;
      } catch (err) {
        flash(`First-dial text not sent: ${err instanceof Error ? err.message : "try again from the lead page."}`);
        return null;
      }
    },
    [flash],
  );

  const canClaimNow = useCallback<CrmApi["canClaimNow"]>(
    (leadId) => {
      const current = stateRef.current;
      const lead = current.leads.find((l) => l.id === leadId);
      if (!lead) return false;
      const me = current.session.signedInAs ?? "";
      return leadHolder(lead, me) === null;
    },
    [],
  );

  const updateSettings = useCallback<CrmApi["updateSettings"]>((patch) => {
    setState((current) => ({
      ...current,
      settings: { ...(current.settings ?? { firstDialTemplate: DEFAULT_FIRST_DIAL_TEMPLATE }), ...patch },
    }));
  }, []);

  // Idle timer: mark the user inactive after 10 min with no user input anywhere in
  // the app. Any click, keypress or tab becoming visible resets it (see the
  // global listener effect below). Mouse movement alone does not count. While
  // onCallRef is true the check is paused.
  useEffect(() => {
    if (!state.session.signedInAs || !state.session.lastDialAt) return;
    const interval = window.setInterval(() => {
      if (onCallRef.current) {
        setInactive(false);
        return;
      }
      const current = stateRef.current;
      if (!current.session.signedInAs || !current.session.lastDialAt) return;
      const lastActive = Math.max(new Date(current.session.lastDialAt).getTime(), sharedLastActivity());
      const idleMs = Date.now() - lastActive;
      setInactive(idleMs >= INACTIVE_SECONDS * 1000);
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [state.session.signedInAs, state.session.lastDialAt, onCallTick]);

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
    onVisible(); // opening the CRM is activity too
    document.addEventListener("pointerdown", touch, { passive: true });
    document.addEventListener("keydown", touch, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("pointerdown", touch);
      document.removeEventListener("keydown", touch);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [state.session.signedInAs, touchDial]);

  const applyPreCallDisposition = useCallback<CrmApi["applyPreCallDisposition"]>(
    (leadId, dispositionId) => {
      const current = stateRef.current;
      const lead = current.leads.find((l) => l.id === leadId);
      if (!lead) return;
      const me = current.session.signedInAs ?? "";
      const nowIso = new Date().toISOString();
      if (!dispositionId) {
        updateLead(leadId, {
          preCallDisposition: undefined,
          preCallDispositionAt: undefined,
        });
        flash("Pre-call disposition cleared");
        return;
      }
      const disp = findPreCallDisposition(dispositionId);
      if (!disp) return;
      const patch: Partial<Lead> = {
        preCallDisposition: dispositionId,
        preCallDispositionAt: nowIso,
      };
      if (disp.isDnc) patch.dnc = true;
      if (disp.isNurture) {
        // The second way into a claim (plan §8.12 default: keep both ways in).
        // markNurture saves the disposition with the claim, logs its own note
        // and toasts (or says why the claim was refused).
        markNurture(leadId, patch);
      } else {
        updateLead(leadId, patch);
      }
      const contact = current.contacts.find((c) => c.leadId === leadId);
      addActivity({
        leadId,
        contactId: contact?.id ?? "",
        kind: "status",
        at: nowIso,
        user: me,
        body: `Pre-call disposition: ${disp.label}`,
      });
      // Don't double-flash when markNurture already toasted.
      if (!disp.isNurture) flash(`Marked as ${disp.label}`);
    },
    [addActivity, flash, markNurture, updateLead],
  );

  const applyPostCallDisposition = useCallback<CrmApi["applyPostCallDisposition"]>(
    ({ leadId, oppId }, dispositionId) => {
      const current = stateRef.current;
      const lead = current.leads.find((l) => l.id === leadId);
      if (!lead) return;
      const me = current.session.signedInAs ?? "";
      const nowIso = new Date().toISOString();
      if (!dispositionId) {
        if (oppId) {
          const opp = current.opportunities.find((o) => o.id === oppId);
          updateOpportunity(oppId, {
            postCallDisposition: undefined,
            postCallDispositionAt: undefined,
            ...(opp ? { status: setStatusAfterClear(opp.status, opp.postCallDisposition) } : {}),
          });
        } else {
          updateLead(leadId, {
            postCallDisposition: undefined,
            postCallDispositionAt: undefined,
          });
        }
        flash("Post-call disposition cleared");
        return;
      }
      const disp = findPostCallDisposition(dispositionId);
      if (!disp) return;
      if (oppId) {
        // The outcome moves the set too (Cancelled, No Show, Won…), not just its label.
        const status = setStatusForOutcome(dispositionId);
        updateOpportunity(oppId, {
          postCallDisposition: dispositionId,
          postCallDispositionAt: nowIso,
          ...(status ? { status } : {}),
        });
      } else {
        updateLead(leadId, {
          postCallDisposition: dispositionId,
          postCallDispositionAt: nowIso,
        });
      }
      const contact = current.contacts.find((c) => c.leadId === leadId);
      addActivity({
        leadId,
        contactId: contact?.id ?? "",
        kind: "status",
        at: nowIso,
        user: me,
        body: `Post-call disposition: ${disp.label}`,
      });
      flash(`Marked as ${disp.label}`);
    },
    [addActivity, flash, updateLead, updateOpportunity],
  );


  const addReferral = useCallback<CrmApi["addReferral"]>(
    (fromLeadId, args) => {
      const trimmed = args.name.trim();
      if (!trimmed) return "";
      const nowIso = new Date().toISOString();
      const leadId = nid("lead");
      const contactId = nid("contact");
      const me = stateRef.current.session.signedInAs ?? "";
      const referrer = stateRef.current.leads.find((l) => l.id === fromLeadId);
      setState((prev) => {
        const newLead: Lead = {
          id: leadId,
          name: trimmed,
          status: "Potential",
          owner: me,
          setter: me,
          closer: referrer?.closer ?? "",
          source: "referral",
          campaignName: "",
          adSetName: "",
          adName: "",
          serviceInterested: "",
          lostReason: "",
          address: "",
          url: "",
          description: args.note?.trim() ?? `Referred by ${referrer?.name ?? "signed client"}`,
          createdAt: nowIso,
          leadMagnet: false,
          lostFromHot: false,
          files: [],
          // "offer", not "dmSetter": a referral came from a signed client, so
          // its header reads Source: Referral / Client Referral, not DM Setter.
          funnelType: "offer",
          channel: "organic",
          sourceDetail: "Referral",
          referrerLeadId: fromLeadId,
        };
        const newContact: Contact = {
          id: contactId,
          leadId,
          name: trimmed,
          email: args.email?.trim() ?? "",
          phone: args.phone?.trim() ?? "",
          title: "",
        };
        return {
          ...prev,
          leads: [newLead, ...prev.leads],
          contacts: [newContact, ...prev.contacts],
          activities: [
            {
              id: nid("act"),
              leadId,
              contactId,
              kind: "note",
              at: nowIso,
              user: me,
              body: `Referred by ${referrer?.name ?? "signed client"} — $2,000 referral offer in play.`,
            },
            ...prev.activities,
          ],
        };
      });
      flash(`Referral added · ${trimmed}`);
      return leadId;
    },
    [flash],
  );

  const api = useMemo<CrmApi>(
    () => ({
      state,
      toast,
      highlightId,
      flash,
      updateLead,
      saveLeadContact,
      setStatus,
      addActivity,
      addTask,
      completeTask,
      addOpportunity,
      updateOpportunity,
      addFile,
      syncStatus,
      syncError,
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
      inactive,
      markNurture,
      markPickup,
      confirmSet,
      sendFirstDialSms,
      canClaimNow,
      updateSettings,
      addReferral,
      applyPreCallDisposition,
      applyPostCallDisposition,
      settings: state.settings ?? { firstDialTemplate: DEFAULT_FIRST_DIAL_TEMPLATE },
    }),
    [
      state,
      toast,
      highlightId,
      flash,
      updateLead,
      saveLeadContact,
      setStatus,
      addActivity,
      addTask,
      completeTask,
      addOpportunity,
      updateOpportunity,
      addFile,
      syncStatus,
      syncError,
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
      inactive,
      markNurture,
      markPickup,
      confirmSet,
      sendFirstDialSms,
      canClaimNow,
      updateSettings,
      addReferral,
      applyPreCallDisposition,
      applyPostCallDisposition,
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
