import { useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarClock, Download, Flame, Phone, X } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { formatRowWhen, formatTime } from "../lib/format";
import type { Lead, Notification as Ntf, Opportunity } from "../types";

const DEMO_SEEN_KEY = "ls-celebration-demo-seen";

/** Interval between demo notifications (ms). */
const DEMO_TICK_MS = 30_000;
/** Drop notifications older than this to keep the stack from growing without bound. */
const MAX_AGE_MS = 2 * 60 * 1000;
/** Visible cap for the stack (newest first). */
const VISIBLE = 4;

type DemoKind = "new-lead" | "new-opt-in" | "new-direct-booking";

const OPT_IN_RESOURCES = [
  "License & Scale Scorecard",
  "Agency Pricing Playbook",
  "Owner Operator Checklist",
  "7-Figure Offer Template",
  "Discovery Call Deck",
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

  // Opt-in candidates: leads already flagged as leadMagnet so they live in "Resource Opt-Ins".
  const optInLeads = useMemo(
    () => state.leads.filter((lead) => lead.leadMagnet).slice(0, 8),
    [state.leads],
  );

  // Direct-booking candidates: leads with a direct, unconfirmed opp that have no call activity yet.
  const directBookings = useMemo(() => {
    const items: { lead: Lead; opp: Opportunity }[] = [];
    for (const opp of state.opportunities) {
      if (opp.bookedVia !== "direct") continue;
      const lead = state.leads.find((l) => l.id === opp.leadId);
      if (!lead) continue;
      const hasCall = state.activities.some(
        (activity) => activity.leadId === lead.id && activity.kind === "call",
      );
      if (hasCall) continue;
      items.push({ lead, opp });
      if (items.length >= 6) break;
    }
    return items;
  }, [state.leads, state.opportunities, state.activities]);

  useEffect(() => {
    if (generatedRef.current) return;
    generatedRef.current = true;
    const kinds = new Set(state.notifications.map((n) => n.kind));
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
    if (!kinds.has("new-opt-in")) {
      const lead = optInLeads[0];
      if (lead) {
        pushNotification({
          kind: "new-opt-in",
          leadId: lead.id,
          title: `New Opt-In: ${lead.name}`,
          resource: OPT_IN_RESOURCES[0],
        });
      }
    }
    if (!kinds.has("new-direct-booking")) {
      const pick = directBookings[0];
      if (pick) {
        pushNotification({
          kind: "new-direct-booking",
          leadId: pick.lead.id,
          title: `New Direct Booking: ${pick.lead.name}`,
          closerName: pick.lead.closer,
          callAt: pick.opp.demoAt,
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

      const order: DemoKind[] = ["new-lead", "new-opt-in", "new-direct-booking"];
      const kind = order[tickRef.current % order.length]!;
      tickRef.current += 1;

      if (kind === "new-lead") {
        const lead = freshLeads[tickRef.current % Math.max(1, freshLeads.length)];
        if (lead) {
          pushNotification({ kind: "new-lead", leadId: lead.id, title: `New Lead: ${lead.name}` });
        }
        return;
      }
      if (kind === "new-opt-in") {
        const lead = optInLeads[tickRef.current % Math.max(1, optInLeads.length)];
        if (!lead) return;
        const resource = OPT_IN_RESOURCES[tickRef.current % OPT_IN_RESOURCES.length]!;
        pushNotification({
          kind: "new-opt-in",
          leadId: lead.id,
          title: `New Opt-In: ${lead.name}`,
          resource,
        });
        return;
      }
      // new-direct-booking
      const pick = directBookings[tickRef.current % Math.max(1, directBookings.length)];
      if (!pick) return;
      pushNotification({
        kind: "new-direct-booking",
        leadId: pick.lead.id,
        title: `New Direct Booking: ${pick.lead.name}`,
        closerName: pick.lead.closer,
        callAt: pick.opp.demoAt,
      });
    }, DEMO_TICK_MS);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshLeads, optInLeads, directBookings, state.notifications]);

  const visible = state.notifications.slice(0, VISIBLE);
  if (!visible.length) return null;

  return (
    <div className="pointer-events-none fixed right-4 top-[72px] z-40 flex w-[300px] flex-col gap-2">
      {visible.map((notification) => (
        <Card
          key={notification.id}
          notification={notification}
          onDismiss={dismissNotification}
          onClaim={claimAndDial}
          onCallNow={claimAndDial}
          onTriageNow={triageNow}
          onViewCalendar={viewCalendar}
        />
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

  function triageNow(notification: Ntf) {
    if (!notification.leadId) return;
    claimLead(notification.leadId);
    navigate(`/leads/${notification.leadId}?list=direct-bookings-no-triage`);
  }

  function viewCalendar(notification: Ntf) {
    dismissNotification(notification.id);
    navigate("/calendar");
  }
}

function Card({
  notification,
  onDismiss,
  onClaim,
  onCallNow,
  onTriageNow,
  onViewCalendar,
}: {
  notification: Ntf;
  onDismiss: (id: string) => void;
  onClaim: (n: Ntf) => void;
  onCallNow: (n: Ntf) => void;
  onTriageNow: (n: Ntf) => void;
  onViewCalendar: (n: Ntf) => void;
}) {
  const { state } = useCrm();

  const newLead = notification.kind === "new-lead";
  const optIn = notification.kind === "new-opt-in";
  const direct = notification.kind === "new-direct-booking";

  const lead = notification.leadId ? state.leads.find((l) => l.id === notification.leadId) : undefined;
  const source = lead?.source ? lead.source.charAt(0).toUpperCase() + lead.source.slice(1) : "";
  const callTime = notification.callAt ? formatTime(notification.callAt) : "";

  const ringClass = optIn
    ? "ring-1 ring-emerald-300/40"
    : direct
      ? "ring-1 ring-sky-300/40"
      : "ring-1 ring-orange-300/30";

  const paneStyle = optIn
    ? {
        background:
          "radial-gradient(900px 140px at 0% 0%, rgba(52, 199, 89, 0.28) 0%, transparent 60%), radial-gradient(800px 160px at 100% 100%, rgba(10, 132, 255, 0.18) 0%, transparent 65%), rgba(28,28,30,0.72)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.1), 0 20px 50px -14px rgba(52,199,89,0.45)",
      }
    : direct
      ? {
          background:
            "radial-gradient(900px 140px at 0% 0%, rgba(10, 132, 255, 0.28) 0%, transparent 60%), radial-gradient(800px 160px at 100% 100%, rgba(64, 156, 255, 0.22) 0%, transparent 65%), rgba(28,28,30,0.74)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12), 0 20px 50px -14px rgba(10,132,255,0.5)",
        }
      : undefined;

  return (
    <article
      className={`glass-pane pointer-events-auto rounded-2xl p-3 text-[13px] text-white ${ringClass}`}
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

          {newLead && (
            <p className="truncate text-[12px] text-slate-400">
              {formatRowWhen(notification.at)}
              {source ? ` · ${source}` : ""}
            </p>
          )}
          {optIn && (
            <p className="truncate text-[12px] text-slate-400">
              {formatRowWhen(notification.at)}
              {notification.resource ? ` · ${notification.resource}` : ""}
            </p>
          )}
          {direct && (
            <p className="truncate text-[12px] text-slate-400">
              {callTime ? `${callTime} ET` : formatRowWhen(notification.at)}
              {notification.closerName ? ` · with ${notification.closerName}` : ""}
              {source ? ` · ${source}` : ""}
            </p>
          )}

          {newLead && notification.leadId && (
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

          {optIn && notification.leadId && (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold text-white"
                style={{ background: "linear-gradient(135deg, #34c759 0%, #0a84ff 100%)" }}
                onClick={() => onCallNow(notification)}
              >
                <Phone size={12} /> Call now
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

          {direct && notification.leadId && (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold text-white"
                style={{ background: "linear-gradient(135deg, #0a84ff 0%, #409cff 100%)" }}
                onClick={() => onTriageNow(notification)}
              >
                <Phone size={12} /> Triage now
              </button>
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-[12px] text-slate-200 hover:text-white"
                onClick={() => onViewCalendar(notification)}
              >
                <CalendarClock size={12} /> View on calendar
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function KindBadge({ notification }: { notification: Ntf }) {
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
  if (notification.kind === "new-opt-in") {
    return (
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white"
        style={{
          background: "linear-gradient(135deg, #30d158 0%, #0a84ff 100%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.28), 0 6px 14px -6px rgba(52,199,89,0.65)",
        }}
      >
        <Download size={18} />
      </span>
    );
  }
  if (notification.kind === "new-direct-booking") {
    return (
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white"
        style={{
          background: "linear-gradient(135deg, #0a84ff 0%, #409cff 100%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.28), 0 6px 14px -6px rgba(10,132,255,0.65)",
        }}
      >
        <CalendarClock size={18} />
      </span>
    );
  }
  return null;
}
