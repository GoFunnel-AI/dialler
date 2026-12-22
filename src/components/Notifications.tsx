import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, Download, Flame, Phone, X } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { getSnapshot, hasLiveCall, startSession } from "../lib/powerDialerStore";
import { isNavigationLocked, useLockAwareNavigate } from "../lib/navigationLock";
import { blockedByShift } from "../lib/shiftStore";
import { formatRowWhen, formatTime } from "../lib/format";
import { play as playSound, unlockOnFirstInteraction } from "../lib/notificationSounds";
import type { FunnelType, Lead, Notification as Ntf } from "../types";

/** A card leaves the stack this long after it arrived. */
const MAX_AGE_MS = 2 * 60 * 1000;
/** Visible cap for the stack (newest first). */
const VISIBLE = 4;

const FUNNEL_LABEL: Record<FunnelType, string> = {
  offer: "Offer",
  resource: "Resource",
  webinar: "Webinar",
  dmSetter: "DM Setter",
};

export function Notifications() {
  const {
    state,
    claimLead,
    dismissNotification,
    touchDial,
    flash,
  } = useCrm();
  // Lock-aware: a live call keeps the person on its lead.
  const navigate = useLockAwareNavigate();
  const playedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    unlockOnFirstInteraction();
  }, []);

  // Play a sound the first time each notification id appears in state.
  useEffect(() => {
    for (const n of state.notifications) {
      if (playedRef.current.has(n.id)) continue;
      playedRef.current.add(n.id);
      if (n.kind === "new-lead") playSound("new-lead");
      else if (n.kind === "new-opt-in") playSound("new-opt-in");
      else if (n.kind === "new-direct-booking") playSound("new-direct-booking");
    }
  }, [state.notifications]);

  // Cards are real: the server adds one when a lead or booking comes in.
  // Each person hides a card for themselves only; it leaves the stack after 2 min.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  const hidden = useMemo(
    () => new Set(state.session.dismissedNotifications ?? []),
    [state.session.dismissedNotifications],
  );
  const live = useMemo(
    () => state.notifications.filter((n) => !hidden.has(n.id) && now - new Date(n.at).getTime() < MAX_AGE_MS),
    [state.notifications, hidden, now],
  );

  const visible = live.slice(0, VISIBLE);
  if (!visible.length) return null;

  return (
    <div className="pointer-events-none fixed right-3 top-14 z-50 flex w-[280px] flex-col gap-1.5">
      {visible.map((notification) => (
        <Card
          key={notification.id}
          notification={notification}
          onDismiss={dismissNotification}
          onClaim={claimAndDial}
          onCallNow={claimAndDial}
        />
      ))}
    </div>
  );

  async function claimAndDial(notification: Ntf) {
    if (!notification.leadId) return;
    // Before claiming: a lead they can't call yet stays free for the others.
    if (blockedByShift("call")) return;
    if (hasLiveCall()) {
      flash("Finish the call in the dialer first");
      return;
    }
    // Don't drop a list the setter is working through: they end it first.
    const running = getSnapshot();
    if (running && running.phase !== "complete" && running.leadIds.length > 1) {
      flash("End the current dial session first");
      return;
    }
    const to = `/leads/${notification.leadId}`;
    // Refused while locked (the lock's own banner says why): claim nothing, dial nothing.
    if (isNavigationLocked()) {
      navigate(to);
      return;
    }
    const lead = await claimLead(notification.leadId);
    if (!lead) return;
    // A one-lead dial session: the lead page places the real call through
    // the dialer and logs it (Triage) when it ends.
    const list = routeForLead(lead, notification.kind);
    const sessionId = startSession({
      listTitle: "Single Dial",
      listKey: `single:${list}`,
      leadIds: [lead.id],
      mode: "triage",
    });
    touchDial();
    navigate(`${to}?list=${encodeURIComponent(list)}${sessionId ? `&session=${sessionId}` : ""}`);
  }
}

function makeTitle(kind: Ntf["kind"], funnel: FunnelType, name?: string): string {
  const funnelLabel = FUNNEL_LABEL[funnel];
  const base =
    kind === "new-lead"
      ? `New ${funnelLabel} Lead`
      : kind === "new-opt-in"
        ? `New ${funnelLabel} Opt-In`
        : `New ${funnelLabel} Direct Booking`;
  return name ? `${base}: ${name}` : base;
}

function routeForLead(lead: Lead, kind: Ntf["kind"]): string {
  if (kind === "new-direct-booking") {
    return lead.funnelType === "webinar" ? "view:webinar-direct-bookings" : "view:direct-bookings-no-triage";
  }
  if (kind === "new-opt-in") {
    if (lead.funnelType === "resource") return "view:opt-in-leads";
    if (lead.funnelType === "webinar") return "view:webinar-nb";
    return "view:speed-to-lead-all";
  }
  // new-lead
  if (lead.funnelType === "webinar") return "view:webinar-nb";
  return lead.channel === "organic" ? "view:organic-under-7" : "view:paid-under-7";
}

function funnelAccent(funnel: FunnelType): {
  ring: string;
  edge: string;
  badgeGradient: string;
  glow: string;
} {
  if (funnel === "webinar") {
    return {
      ring: "ring-1 ring-violet-300/40",
      edge: "border-l-[3px] border-l-violet-400/80",
      badgeGradient: "linear-gradient(135deg, #a855f7 0%, #7c3aed 100%)",
      glow: "0 20px 50px -14px rgba(139,92,246,0.5)",
    };
  }
  if (funnel === "resource") {
    return {
      ring: "ring-1 ring-emerald-300/40",
      edge: "border-l-[3px] border-l-emerald-400/80",
      badgeGradient: "linear-gradient(135deg, #30d158 0%, #0a84ff 100%)",
      glow: "0 20px 50px -14px rgba(52,199,89,0.5)",
    };
  }
  // offer = gold
  return {
    ring: "ring-1 ring-amber-300/50",
    edge: "border-l-[3px] border-l-amber-400/90",
    badgeGradient: "linear-gradient(135deg, #ff9500 0%, #ffcc00 100%)",
    glow: "0 20px 50px -14px rgba(255,159,10,0.55)",
  };
}

function Card({
  notification,
  onDismiss,
  onClaim,
  onCallNow,
}: {
  notification: Ntf;
  onDismiss: (id: string) => void;
  onClaim: (n: Ntf) => void;
  onCallNow: (n: Ntf) => void;
}) {
  const { state } = useCrm();

  const newLead = notification.kind === "new-lead";
  const optIn = notification.kind === "new-opt-in";
  const direct = notification.kind === "new-direct-booking";

  const lead = notification.leadId ? state.leads.find((l) => l.id === notification.leadId) : undefined;
  const funnel = lead?.funnelType ?? "offer";
  const accent = funnelAccent(funnel);
  const isPaid = (lead?.channel ?? "paid") === "paid";
  const channelLabel = isPaid ? "Paid" : "Organic";
  const sourceDetail = lead?.sourceDetail ?? (lead?.source ? toTitle(lead.source) : "Unknown");
  const title = lead ? makeTitle(notification.kind, funnel, lead.name) : notification.title;
  const callTime = notification.callAt ? formatTime(notification.callAt) : "";
  const timeLabel = formatRowWhen(notification.at);

  const subline = (() => {
    if (direct) {
      const base = callTime ? `${callTime} ET` : timeLabel;
      const closer = notification.closerName ? ` · with ${notification.closerName}` : "";
      return `${base}${closer} · ${channelLabel} · ${sourceDetail}`;
    }
    if (optIn) {
      const r = notification.resource ? ` · ${notification.resource}` : "";
      return `${timeLabel} · ${channelLabel} · ${sourceDetail}${r}`;
    }
    return `${timeLabel} · ${channelLabel} · ${sourceDetail}`;
  })();

  const paneStyle = {
    boxShadow: `inset 0 1px 0 rgba(255,255,255,0.1), ${accent.glow}`,
  } as const;

  return (
    <article
      className={`notification-in glass-pane pointer-events-auto rounded-xl px-2.5 py-2 pl-3 text-[12px] text-white ${accent.ring} ${accent.edge}`}
      style={paneStyle}
    >
      <div className="flex items-start gap-2">
        <KindBadge notification={notification} accentGradient={accent.badgeGradient} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <p className="min-w-0 flex-1 truncate text-[12px] font-semibold leading-tight">{title}</p>
            <button
              type="button"
              onClick={() => onDismiss(notification.id)}
              className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label="Dismiss"
            >
              <X size={12} />
            </button>
          </div>

          <div className="mt-0.5 flex items-center gap-1">
            <ChannelPill paid={isPaid} />
            <FunnelPill funnel={funnel} />
          </div>

          <p className="mt-0.5 truncate text-[10.5px] leading-snug text-slate-400">{subline}</p>

          {newLead && notification.leadId && (
            <div className="mt-1.5 flex gap-1.5">
              <button
                type="button"
                className="pill-button flex items-center gap-1 rounded-full px-2 py-[3px] text-[10.5px] text-white"
                onClick={() => onClaim(notification)}
              >
                <Phone size={10} /> Claim & Dial
              </button>
              <button
                type="button"
                className="rounded-full px-2 py-[3px] text-[10.5px] text-slate-400 hover:text-white"
                onClick={() => onDismiss(notification.id)}
              >
                Later
              </button>
            </div>
          )}

          {(optIn || direct) && notification.leadId && (
            <div className="mt-1.5 flex gap-1.5">
              <button
                type="button"
                className="flex items-center gap-1 rounded-full px-2 py-[3px] text-[10.5px] font-semibold text-white"
                style={{ background: accent.badgeGradient }}
                onClick={() => onCallNow(notification)}
              >
                <Phone size={10} /> Call Now
              </button>
              <button
                type="button"
                className="rounded-full px-2 py-[3px] text-[10.5px] text-slate-400 hover:text-white"
                onClick={() => onDismiss(notification.id)}
              >
                Later
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function ChannelPill({ paid }: { paid: boolean }) {
  if (paid) {
    return (
      <span
        className="inline-flex items-center rounded-md border border-sky-400/40 bg-sky-500/15 px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-wider text-sky-200"
        title="Paid traffic"
      >
        Paid
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center rounded-md border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-wider text-emerald-200"
      title="Organic traffic"
    >
      Organic
    </span>
  );
}

function FunnelPill({ funnel }: { funnel: FunnelType }) {
  const map: Record<FunnelType, { label: string; cls: string }> = {
    offer: {
      label: "Offer",
      cls: "border-amber-400/50 bg-amber-500/15 text-amber-200",
    },
    resource: {
      label: "Resource",
      cls: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
    },
    webinar: {
      label: "Webinar",
      cls: "border-violet-400/50 bg-violet-500/15 text-violet-200",
    },
    dmSetter: {
      label: "DM Setter",
      cls: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
    },
  };
  const { label, cls } = map[funnel];
  return (
    <span
      className={`inline-flex items-center rounded-md border px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-wider ${cls}`}
      title={`${label} funnel`}
    >
      {label}
    </span>
  );
}

function KindBadge({
  notification,
  accentGradient,
}: {
  notification: Ntf;
  accentGradient: string;
}) {
  const icon =
    notification.kind === "new-lead" ? (
      <Flame size={13} />
    ) : notification.kind === "new-opt-in" ? (
      <Download size={13} />
    ) : (
      <CalendarClock size={13} />
    );
  return (
    <span
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-white"
      style={{
        background: accentGradient,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.25), 0 4px 10px -4px rgba(0,0,0,0.6)",
      }}
    >
      {icon}
    </span>
  );
}

function toTitle(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
