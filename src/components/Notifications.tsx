import { useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { DollarSign, Flame, Phone, Trophy, X } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { formatRowWhen } from "../lib/format";
import type { Notification as Ntf } from "../types";

const DEMO_SEEN_KEY = "ls-celebration-demo-seen";

/** Interval between demo notifications (ms). */
const DEMO_TICK_MS = 30_000;
/** Drop notifications older than this to keep the stack from growing without bound. */
const MAX_AGE_MS = 2 * 60 * 1000;
/** Visible cap for the stack (newest first). */
const VISIBLE = 4;

type Kind = "money" | "fire" | "new-lead" | "milestone";

const MILESTONE_LINES: { name: string; dialCount: number }[] = [
  { name: "James Boon", dialCount: 200 },
  { name: "Natalie Borovska", dialCount: 100 },
  { name: "Hamza", dialCount: 300 },
  { name: "David Pedzai", dialCount: 100 },
];

const MONEY_LINES: { title: string; body: string; amount?: number }[] = [
  { title: "+$18,000 deal just booked", body: "Priya Shah · License Partnership", amount: 18000 },
  { title: "Daily goal hit · 50 dials", body: "You beat yesterday's total by 12 — keep it up.", amount: 0 },
  { title: "+$32,500 new pipeline today", body: "Three demos added since this morning.", amount: 32500 },
  { title: "Climb · you jumped to #2", body: "Overtook Natalie Borovska on the leaderboard.", amount: 0 },
  { title: "Set bonus unlocked", body: "+$150 spiff for the organic set to Diego Alvarez.", amount: 150 },
];

const FIRE_LINES: { title: string; body: string }[] = [
  { title: "Fire · morning-of unbooked", body: "Priya Shah's 3:00 PM ET is still unconfirmed — confirm now." },
  { title: "Fire · lead opened email 4×", body: "Marcus Hale read the follow-up and clicked the pricing page." },
  { title: "Fire · demo in 25 min", body: "Diego Alvarez · 2:30 PM ET · prep the scorecard walkthrough." },
  { title: "Fire · hot inbound", body: "Elena Vasquez replied 'yes let's do it' on SMS." },
];

export function Notifications() {
  const { state, claimLead, logDial, dismissNotification, pushNotification, touchDial, celebrate } = useCrm();
  const navigate = useNavigate();
  const generatedRef = useRef(false);
  const tickRef = useRef(0);

  const freshLeads = useMemo(
    () => [...state.leads].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 10),
    [state.leads],
  );

  useEffect(() => {
    if (generatedRef.current) return;
    generatedRef.current = true;
    const kinds = new Set(state.notifications.map((n) => n.kind));
    if (!kinds.has("money")) {
      const seedMoney = MONEY_LINES[0]!;
      pushNotification({ kind: "money", title: seedMoney.title, body: seedMoney.body, amount: seedMoney.amount });
    }
    if (!kinds.has("fire") && !kinds.has("fire-booking")) {
      const seedFire = FIRE_LINES[0]!;
      pushNotification({ kind: "fire", title: seedFire.title, body: seedFire.body });
    }
    if (!kinds.has("new-lead")) {
      const lead = freshLeads[0];
      if (lead) {
        pushNotification({
          kind: "new-lead",
          leadId: lead.id,
          title: `New Lead: ${lead.name}`,
        });
      }
    }

    const seenDemo = typeof sessionStorage !== "undefined" && sessionStorage.getItem(DEMO_SEEN_KEY) === "1";
    if (!seenDemo) {
      if (typeof sessionStorage !== "undefined") sessionStorage.setItem(DEMO_SEEN_KEY, "1");
      window.setTimeout(() => {
        const me = state.session.signedInAs ?? "Raff Talbot";
        celebrate(me, 100, true);
      }, 1800);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const nowMs = Date.now();
      for (const n of state.notifications) {
        if (nowMs - new Date(n.at).getTime() > MAX_AGE_MS) dismissNotification(n.id);
      }

      const order: Kind[] = ["money", "new-lead", "milestone", "fire"];
      const kind = order[tickRef.current % order.length]!;
      tickRef.current += 1;

      if (kind === "money") {
        const pick = MONEY_LINES[tickRef.current % MONEY_LINES.length]!;
        pushNotification({ kind: "money", title: pick.title, body: pick.body, amount: pick.amount });
        return;
      }
      if (kind === "fire") {
        const pick = FIRE_LINES[tickRef.current % FIRE_LINES.length]!;
        pushNotification({ kind: "fire", title: pick.title, body: pick.body });
        return;
      }
      if (kind === "milestone") {
        const pick = MILESTONE_LINES[tickRef.current % MILESTONE_LINES.length]!;
        pushNotification({
          kind: "milestone",
          title: `${pick.name} just hit ${pick.dialCount} dials`,
          body: "Give them a shout in team chat.",
          amount: pick.dialCount,
        });
        return;
      }
      const lead = freshLeads[tickRef.current % Math.max(1, freshLeads.length)];
      if (lead) {
        pushNotification({
          kind: "new-lead",
          leadId: lead.id,
          title: `New Lead: ${lead.name}`,
        });
      }
    }, DEMO_TICK_MS);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshLeads, state.notifications]);

  const visible = state.notifications.slice(0, VISIBLE);
  if (!visible.length) return null;

  return (
    <div className="pointer-events-none fixed right-4 top-[280px] z-40 flex w-[300px] flex-col gap-2">
      {visible.map((notification) => (
        <Card key={notification.id} notification={notification} onDismiss={dismissNotification} onClaim={claimAndDial} />
      ))}
    </div>
  );

  function claimAndDial(notification: Ntf) {
    if (!notification.leadId) return;
    const lead = claimLead(notification.leadId);
    if (!lead) return;
    logDial({ leadId: notification.leadId, outcome: "attempted", durationSec: 0, mode: "triage" });
    touchDial();
    navigate(`/leads/${notification.leadId}?list=leads`);
  }
}

function Card({
  notification,
  onDismiss,
  onClaim,
}: {
  notification: Ntf;
  onDismiss: (id: string) => void;
  onClaim: (n: Ntf) => void;
}) {
  const { state } = useCrm();

  const money = notification.kind === "money";
  const fire = notification.kind === "fire" || notification.kind === "fire-booking";
  const milestone = notification.kind === "milestone";
  const newLead = notification.kind === "new-lead";
  const lead = notification.leadId ? state.leads.find((l) => l.id === notification.leadId) : undefined;
  const source = lead?.source ? lead.source.charAt(0).toUpperCase() + lead.source.slice(1) : "";

  const paneStyle = money
    ? {
        background:
          "radial-gradient(900px 140px at 0% 0%, rgba(52, 199, 89, 0.28) 0%, transparent 60%), radial-gradient(800px 160px at 100% 100%, rgba(255, 214, 10, 0.24) 0%, transparent 65%), rgba(28,28,30,0.72)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.1), 0 20px 50px -14px rgba(52,199,89,0.45)",
      }
    : fire
    ? {
        background:
          "radial-gradient(900px 140px at 0% 0%, rgba(255, 110, 40, 0.32) 0%, transparent 60%), radial-gradient(800px 160px at 100% 100%, rgba(255, 180, 20, 0.22) 0%, transparent 65%), rgba(28,28,30,0.72)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.1), 0 20px 50px -14px rgba(255,100,20,0.5)",
      }
    : milestone
    ? {
        background:
          "radial-gradient(900px 140px at 0% 0%, rgba(175, 82, 222, 0.34) 0%, transparent 60%), radial-gradient(800px 160px at 100% 100%, rgba(255, 45, 85, 0.28) 0%, transparent 65%), rgba(28,28,30,0.74)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12), 0 20px 50px -14px rgba(175,82,222,0.5)",
      }
    : undefined;

  return (
    <article
      className={`glass-pane pointer-events-auto rounded-2xl p-3 text-[13px] text-white ${
        fire
          ? "ring-1 ring-[#ff9f0a]/70"
          : money
          ? "ring-1 ring-emerald-300/40"
          : milestone
          ? "ring-1 ring-fuchsia-300/40"
          : ""
      }`}
      style={paneStyle}
    >
      <div className="flex items-start gap-3">
        <KindBadge notification={notification} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate font-semibold">{notification.title}</p>
            <button
              type="button"
              onClick={() => onDismiss(notification.id)}
              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label="Dismiss"
            >
              <X size={14} />
            </button>
          </div>
          {newLead ? (
            <p className="truncate text-[12px] text-slate-400">
              {formatRowWhen(notification.at)}{source ? ` · ${source}` : ""}
            </p>
          ) : (
            <>
              {notification.body && <p className="truncate text-[12px] text-slate-400">{notification.body}</p>}
              <p className="mt-0.5 text-[11px] text-slate-500">{formatRowWhen(notification.at)}</p>
            </>
          )}
          {notification.leadId && notification.kind === "new-lead" && (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="pill-button flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] text-white"
                onClick={() => onClaim(notification)}
              >
                <Phone size={12} /> Claim & dial
              </button>
              <button
                type="button"
                className="rounded-full px-3 py-1 text-[12px] text-slate-400 hover:text-white"
                onClick={() => onDismiss(notification.id)}
              >
                Later
              </button>
            </div>
          )}
          {money && (
            <div className="mt-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                <Trophy size={11} /> +{(notification.amount ?? 5) >= 100 ? "5" : "5"} pts
              </span>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function KindBadge({ notification }: { notification: Ntf; leadName?: string }) {
  if (notification.kind === "new-lead") {
    return (
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white"
        style={{
          background: "linear-gradient(135deg, #ff6b00 0%, #ff2d55 100%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.25), 0 6px 14px -6px rgba(255,80,40,0.7)",
        }}
      >
        <Flame size={18} />
      </span>
    );
  }
  if (notification.kind === "money") {
    return (
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white"
        style={{
          background: "linear-gradient(135deg, #34c759 0%, #ffd60a 100%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.3), 0 6px 14px -6px rgba(255,214,10,0.6)",
        }}
      >
        <DollarSign size={18} />
      </span>
    );
  }
  if (notification.kind === "fire" || notification.kind === "fire-booking") {
    return (
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white"
        style={{
          background: "linear-gradient(135deg, #ff6b00 0%, #ff2d55 100%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.25), 0 6px 14px -6px rgba(255,80,40,0.7)",
        }}
      >
        <Flame size={18} />
      </span>
    );
  }
  if (notification.kind === "milestone") {
    return (
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white"
        style={{
          background: "linear-gradient(135deg, #af52de 0%, #ff2d55 100%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.28), 0 6px 14px -6px rgba(175,82,222,0.7)",
        }}
      >
        <Trophy size={18} />
      </span>
    );
  }
  return null;
}
