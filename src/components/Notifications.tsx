import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarClock, Download, Flame, Phone, Volume2, VolumeX, X } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { formatRowWhen, formatTime } from "../lib/format";
import {
  getMuted,
  play as playSound,
  setMuted,
  subscribeMuted,
  unlockOnFirstInteraction,
} from "../lib/notificationSounds";
import type { FunnelType, Lead, Notification as Ntf, Opportunity } from "../types";

const DEMO_SEEN_KEY = "ls-celebration-demo-seen";

/** Interval between demo notifications (ms). */
const DEMO_TICK_MS = 30_000;
/** Drop notifications older than this to keep the stack from growing without bound. */
const MAX_AGE_MS = 2 * 60 * 1000;
/** Visible cap for the stack (newest first). */
const VISIBLE = 4;

type DemoKind = "new-lead" | "new-opt-in" | "new-direct-booking";

const RESOURCE_TITLES = [
  "License & Scale Scorecard",
  "Agency Pricing Playbook",
  "Owner Operator Checklist",
  "7-Figure Offer Template",
  "Discovery Call Deck",
];

const FUNNEL_LABEL: Record<FunnelType, string> = {
  offer: "Offer",
  resource: "Resource",
  webinar: "Webinar",
};

export function Notifications() {
  const {
    state,
    claimLead,
    logDial,
    dismissNotification,
    pushNotification,
    touchDial,
    celebrate,
    updateLead,
  } = useCrm();
  const navigate = useNavigate();
  const generatedRef = useRef(false);
  const tickRef = useRef(0);
  const playedRef = useRef<Set<string>>(new Set());
  const [muted, setMutedState] = useState<boolean>(() => getMuted());

  useEffect(() => {
    unlockOnFirstInteraction();
    return subscribeMuted(setMutedState);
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

  // Play the celebration flourish whenever a new celebration appears.
  const celebratedRef = useRef<string | null>(null);
  useEffect(() => {
    const id = state.celebration?.id ?? null;
    if (id && id !== celebratedRef.current) {
      celebratedRef.current = id;
      playSound("celebration");
    } else if (!id) {
      celebratedRef.current = null;
    }
  }, [state.celebration?.id]);

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    setMutedState(next);
  }

  // Webinar only ever lands as a Direct Booking — exclude it from Lead and Opt-In rotations.
  const freshLeads = useMemo(
    () =>
      [...state.leads]
        .filter((lead) => lead.funnelType !== "webinar")
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
        .slice(0, 20),
    [state.leads],
  );

  const optInLeads = useMemo(
    () => state.leads.filter((lead) => lead.leadMagnet && lead.funnelType !== "webinar").slice(0, 16),
    [state.leads],
  );

  const directBookings = useMemo(() => {
    const items: { lead: Lead; opp: Opportunity }[] = [];
    for (const opp of state.opportunities) {
      if (opp.bookedVia !== "direct") continue;
      const lead = state.leads.find((l) => l.id === opp.leadId);
      if (!lead) continue;
      // Only offer + webinar funnels produce direct bookings; resource leads just download.
      if (lead.funnelType === "resource") continue;
      const hasCall = state.activities.some(
        (activity) => activity.leadId === lead.id && activity.kind === "call",
      );
      if (hasCall) continue;
      items.push({ lead, opp });
      if (items.length >= 10) break;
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
          title: makeTitle("new-lead", lead.funnelType),
        });
      }
    }
    if (!kinds.has("new-opt-in")) {
      const lead = optInLeads[0];
      if (lead) {
        pushNotification({
          kind: "new-opt-in",
          leadId: lead.id,
          title: makeTitle("new-opt-in", lead.funnelType),
          resource: RESOURCE_TITLES[0],
        });
      }
    }
    if (!kinds.has("new-direct-booking")) {
      const pick = directBookings[0];
      if (pick) {
        pushNotification({
          kind: "new-direct-booking",
          leadId: pick.lead.id,
          title: makeTitle("new-direct-booking", pick.lead.funnelType),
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
          pushNotification({
            kind: "new-lead",
            leadId: lead.id,
            title: makeTitle("new-lead", lead.funnelType),
          });
        }
        return;
      }
      if (kind === "new-opt-in") {
        const lead = optInLeads[tickRef.current % Math.max(1, optInLeads.length)];
        if (!lead) return;
        const resource = RESOURCE_TITLES[tickRef.current % RESOURCE_TITLES.length]!;
        pushNotification({
          kind: "new-opt-in",
          leadId: lead.id,
          title: makeTitle("new-opt-in", lead.funnelType),
          resource,
        });
        return;
      }
      const pick = directBookings[tickRef.current % Math.max(1, directBookings.length)];
      if (!pick) return;
      pushNotification({
        kind: "new-direct-booking",
        leadId: pick.lead.id,
        title: makeTitle("new-direct-booking", pick.lead.funnelType),
        closerName: pick.lead.closer,
        callAt: pick.opp.demoAt,
      });
    }, DEMO_TICK_MS);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshLeads, optInLeads, directBookings, state.notifications]);

  // Urgent Dials (3m) refresher: every 45s, pick an undialed lead that currently
  // sits outside the 3-min window and bump its createdAt back in, so the list
  // stays populated across the demo.
  useEffect(() => {
    const t = window.setInterval(() => {
      const nowMs = Date.now();
      const candidates = state.leads.filter((lead) => {
        const hasCall = state.activities.some(
          (a) => a.leadId === lead.id && a.kind === "call",
        );
        if (hasCall) return false;
        return nowMs - new Date(lead.createdAt).getTime() > 150_000;
      });
      if (candidates.length === 0) return;
      const pool = candidates.slice(-20);
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (!pick) return;
      const offsetSec = 15 + Math.floor(Math.random() * 90);
      updateLead(pick.id, {
        createdAt: new Date(nowMs - offsetSec * 1000).toISOString(),
      });
    }, 45_000);
    return () => window.clearInterval(t);
  }, [state.leads, state.activities, updateLead]);

  const visible = state.notifications.slice(0, VISIBLE);

  return (
    <div className="pointer-events-none fixed right-4 top-[72px] z-40 flex w-[320px] flex-col items-end gap-2">
      <button
        type="button"
        onClick={toggleMute}
        title={muted ? "Unmute notification sounds" : "Mute notification sounds"}
        aria-label={muted ? "Unmute notification sounds" : "Mute notification sounds"}
        aria-pressed={muted}
        className="pointer-events-auto inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/40 text-white/70 shadow-[0_4px_12px_-4px_rgba(0,0,0,0.5)] backdrop-blur-md hover:bg-black/55 hover:text-white"
      >
        {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
      </button>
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

  function claimAndDial(notification: Ntf) {
    if (!notification.leadId) return;
    const lead = claimLead(notification.leadId);
    if (!lead) return;
    logDial({ leadId: notification.leadId, outcome: "attempted", durationSec: 0, mode: "triage" });
    touchDial();
    const list = routeForLead(lead, notification.kind);
    navigate(`/leads/${notification.leadId}?list=${encodeURIComponent(list)}`);
  }
}

function makeTitle(kind: DemoKind, funnel: FunnelType, name?: string): string {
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
  const title = lead ? makeTitle(notification.kind as DemoKind, funnel, lead.name) : notification.title;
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
      className={`glass-pane pointer-events-auto rounded-2xl p-3 pl-3.5 text-[13px] text-white ${accent.ring} ${accent.edge}`}
      style={paneStyle}
    >
      <div className="flex items-start gap-3">
        <KindBadge notification={notification} accentGradient={accent.badgeGradient} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 flex-1 truncate font-semibold">{title}</p>
            <button
              type="button"
              onClick={() => onDismiss(notification.id)}
              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label="Dismiss"
            >
              <X size={14} />
            </button>
          </div>

          <div className="mt-0.5 flex items-center gap-1.5">
            <ChannelPill paid={isPaid} />
            <FunnelPill funnel={funnel} />
          </div>

          <p className="mt-1 truncate text-[12px] text-slate-400">{subline}</p>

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

          {(optIn || direct) && notification.leadId && (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold text-white"
                style={{ background: accent.badgeGradient }}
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
      <Flame size={18} />
    ) : notification.kind === "new-opt-in" ? (
      <Download size={18} />
    ) : (
      <CalendarClock size={18} />
    );
  return (
    <span
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white"
      style={{
        background: accentGradient,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.25), 0 6px 14px -6px rgba(0,0,0,0.6)",
      }}
    >
      {icon}
    </span>
  );
}

function toTitle(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
