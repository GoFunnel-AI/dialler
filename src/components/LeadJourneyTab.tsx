import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Hash,
  MapPin,
  Megaphone,
  MessageCircle,
  ShoppingBag,
  Target,
} from "lucide-react";
import type { Lead } from "../types";
import { useCrm } from "../state/CrmContext";
import {
  buildLeadJourney,
  fmt,
  type JourneyEvent,
  type JourneyTool,
  type LeadJourney,
  type PaymentStatus,
  type ToolAttribution,
} from "../lib/leadJourney";
import { firstName } from "../lib/format";

/**
 * Lead Journey tab — renders Raff's `[Buyer Journey] <Name>` auto-note in a
 * scannable visionOS dark-glass layout instead of a raw wall of text. Sync
 * meta header → conversion cycle strip → worth knowing callout → vertical
 * timeline → 2-column Hyros + Trakyo attribution cards → Watch Out bar →
 * collapsed raw-note accordion.
 */
export function LeadJourneyTab({ lead }: { lead: Lead }) {
  const { state } = useCrm();
  const journey = useMemo(() => buildLeadJourney(lead, state), [lead, state]);
  return (
    <div className="space-y-3 pb-6 pt-1">
      <SyncMetaHeader journey={journey} />
      {journey.worthKnowing.length > 0 && <WorthKnowingCallout items={journey.worthKnowing} />}
      <ConversionCycleStrip journey={journey} />
      <CameFromTimeline journey={journey} />
      <AttributionCards journey={journey} />
      {journey.watchOuts.length > 0 && <WatchOutBar items={journey.watchOuts} />}
      <RawNoteAccordion raw={journey.rawNote} />
    </div>
  );
}

/* ---------------------------------------------------------- sync header */

function SyncMetaHeader({ journey }: { journey: LeadJourney }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#1c1c1e] px-3.5 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <Flag size={14} className="text-sky-300" aria-hidden />
        <span className="truncate text-[13px] font-semibold text-white">
          Buyer Journey · {journey.leadName}
        </span>
        <div className="ml-1 flex items-center gap-1">
          {journey.sources.map((s) => (
            <SourceBadge key={s} source={s} />
          ))}
        </div>
        <span className="ml-1 hidden text-[11px] text-slate-500 md:inline">
          Synced by <span className="text-slate-300">buyer-journey-sync</span>{" "}
          <span className="text-slate-500">(no AI)</span>
        </span>
      </div>
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-slate-300">
        <Clock size={10} className="opacity-70" /> Updated {fmt.timestamp(journey.updatedAt)}
      </span>
    </div>
  );
}

function SourceBadge({ source }: { source: "Close" | "Hyros" | "Trakyo" | "Slack" }) {
  const map: Record<string, string> = {
    Close: "border-sky-400/30 bg-sky-500/10 text-sky-200",
    Hyros: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200",
    Trakyo: "border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-200",
    Slack: "border-purple-400/30 bg-purple-500/10 text-purple-200",
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] ${map[source]}`}>
      {source}
    </span>
  );
}

/* ---------------------------------------------------------- conversion cycle */

function ConversionCycleStrip({ journey }: { journey: LeadJourney }) {
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
      <StatTile
        label="Status"
        icon={<ShoppingBag size={12} />}
        valueNode={<PaymentPill status={journey.paymentStatus} />}
      />
      <StatTile
        label="First Touch"
        icon={<Target size={12} />}
        value={journey.firstTouchAt ? fmt.date(journey.firstTouchAt) : "—"}
      />
      <StatTile
        label="Last Touch"
        icon={<MapPin size={12} />}
        value={journey.lastTouchAt ? fmt.date(journey.lastTouchAt) : "—"}
      />
      <StatTile
        label="Cycle Length"
        icon={<BarChart3 size={12} />}
        value={`${journey.cycleDays} day${journey.cycleDays === 1 ? "" : "s"} of activity`}
      />
    </div>
  );
}

function StatTile({
  label,
  icon,
  value,
  valueNode,
}: {
  label: string;
  icon: React.ReactNode;
  value?: string;
  valueNode?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#1c1c1e] px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        <span className="opacity-70">{icon}</span>
        {label}
      </div>
      <div className="mt-1 text-[13.5px] font-medium text-white">
        {valueNode ?? value}
      </div>
    </div>
  );
}

function PaymentPill({ status }: { status: PaymentStatus }) {
  const cls =
    status === "Paid"
      ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
      : status === "Deposit"
        ? "border-amber-400/50 bg-amber-500/15 text-amber-100"
        : "border-slate-400/30 bg-slate-500/10 text-slate-200";
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-[2px] text-[12px] font-semibold ${cls}`}>
      {status}
    </span>
  );
}

/* ---------------------------------------------------------- worth knowing */

function WorthKnowingCallout({ items }: { items: string[] }) {
  return (
    <div className="rounded-xl border border-sky-400/30 bg-sky-500/[0.08] px-3.5 py-2.5 shadow-[0_0_14px_-8px_rgba(56,189,248,0.6)]">
      <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-sky-200">
        <Megaphone size={12} /> Worth Knowing
      </div>
      <ul className="space-y-1 text-[12.5px] text-sky-100">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-1.5">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-300" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------------------------------------------------- came from timeline */

function CameFromTimeline({ journey }: { journey: LeadJourney }) {
  const first = firstName(journey.leadName);
  return (
    <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
      <h3 className="mb-3 flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        <Hash size={12} />
        Where {first} Came From
      </h3>
      {journey.events.length === 0 ? (
        <p className="text-[12.5px] text-slate-400">No touchpoints on file yet.</p>
      ) : (
        <ol className="relative space-y-3 border-l border-white/10 pl-5">
          {journey.events.map((event, i) => (
            <TimelineNode key={`${event.at}-${i}`} event={event} />
          ))}
        </ol>
      )}
    </section>
  );
}

function TimelineNode({ event }: { event: JourneyEvent }) {
  const toneClass = toolToneClass(event.tool);
  return (
    <li className="relative">
      <span
        aria-hidden
        className={`absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[#1c1c1e] ${toneClass.dot}`}
      />
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <time
          className="shrink-0 text-[11px] tabular-nums text-slate-400"
          dateTime={event.at}
        >
          {fmt.timestamp(event.at)}
        </time>
        <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] ${toneClass.pill}`}>
          {toolIcon(event.tool)}
          {event.tool}
        </span>
        {event.upcoming && (
          <span className="inline-flex items-center rounded-full border border-indigo-400/40 bg-indigo-500/10 px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] text-indigo-200">
            Upcoming
          </span>
        )}
      </div>
      <p className="mt-0.5 text-[13px] text-white">{event.title}</p>
      {event.identifier && (
        <p className="truncate text-[11.5px] text-slate-500">
          <span className="text-slate-400">matched</span> {event.identifier}
        </p>
      )}
    </li>
  );
}

function toolToneClass(tool: JourneyTool): { dot: string; pill: string } {
  switch (tool) {
    case "Hyros":
      return { dot: "bg-emerald-400", pill: "border-emerald-400/40 bg-emerald-500/10 text-emerald-200" };
    case "Trakyo":
      return { dot: "bg-fuchsia-400", pill: "border-fuchsia-400/40 bg-fuchsia-500/10 text-fuchsia-200" };
    case "Close":
      return { dot: "bg-sky-400", pill: "border-sky-400/40 bg-sky-500/10 text-sky-200" };
    case "Calendar":
      return { dot: "bg-indigo-400", pill: "border-indigo-400/40 bg-indigo-500/10 text-indigo-200" };
    case "Slack":
      return { dot: "bg-purple-400", pill: "border-purple-400/40 bg-purple-500/10 text-purple-200" };
    case "Whop":
      return { dot: "bg-orange-400", pill: "border-orange-400/40 bg-orange-500/10 text-orange-200" };
  }
}

function toolIcon(tool: JourneyTool): React.ReactNode {
  if (tool === "Calendar") return <CalendarIcon size={9} />;
  if (tool === "Slack") return <MessageCircle size={9} />;
  return null;
}

/* ---------------------------------------------------------- attribution cards */

function AttributionCards({ journey }: { journey: LeadJourney }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        <Target size={12} /> How Each Tool Credits The Sale
      </h3>
      <div className="grid gap-2 md:grid-cols-2">
        <ToolAttributionCard attribution={journey.hyros} />
        <ToolAttributionCard attribution={journey.trakyo} />
      </div>
    </section>
  );
}

function ToolAttributionCard({ attribution }: { attribution: ToolAttribution }) {
  const toneClass = attribution.tool === "Hyros"
    ? { border: "border-emerald-400/30", heading: "text-emerald-200" }
    : { border: "border-fuchsia-400/30", heading: "text-fuchsia-200" };
  return (
    <div className={`rounded-xl border ${toneClass.border} bg-[#1c1c1e] p-3.5`}>
      <div className="mb-2 flex items-center justify-between">
        <h4 className={`text-[12.5px] font-semibold uppercase tracking-[0.08em] ${toneClass.heading}`}>
          {attribution.tool}
        </h4>
        {attribution.present ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/10 px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] text-emerald-200">
            Tracked
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full border border-slate-400/30 bg-slate-500/10 px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] text-slate-300">
            Not Tracked
          </span>
        )}
      </div>
      <AttributionLine
        label={attribution.firstLabel}
        value={attribution.firstValue}
        at={attribution.firstAt}
        tool={attribution.tool}
      />
      <AttributionLine
        label={attribution.lastLabel}
        value={attribution.lastValue}
        at={attribution.lastAt}
        tool={attribution.tool}
      />
      <AttributionLine
        label={attribution.basedOnLabel}
        value={attribution.basedOnValue}
        tool={attribution.tool}
        muted={!attribution.present}
      />
    </div>
  );
}

function AttributionLine({
  label,
  value,
  at,
  tool,
  muted,
}: {
  label: string;
  value: string | null;
  at?: string;
  tool: "Hyros" | "Trakyo";
  muted?: boolean;
}) {
  const hasValue = value !== null && value !== undefined;
  const pillTone = !hasValue || muted
    ? "border-slate-400/30 bg-slate-500/10 text-slate-300"
    : tool === "Hyros"
      ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-100"
      : "border-fuchsia-400/40 bg-fuchsia-500/10 text-fuchsia-100";
  const text = hasValue
    ? value
    : tool === "Hyros"
      ? "No tracked click"
      : "No Trakyo record";
  return (
    <div className="flex items-start justify-between gap-2 py-1 text-[12.5px]">
      <span className="shrink-0 text-slate-400">{label}</span>
      <span className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
        <span className={`inline-flex items-center rounded-full border px-2 py-[2px] text-[11.5px] font-medium ${pillTone}`}>
          {text}
        </span>
        {at && (
          <span className="shrink-0 text-[10.5px] tabular-nums text-slate-500">
            {fmt.date(at)}
          </span>
        )}
      </span>
    </div>
  );
}

/* ---------------------------------------------------------- watch out bar */

function WatchOutBar({ items }: { items: string[] }) {
  return (
    <div className="rounded-xl border border-amber-400/40 bg-amber-500/[0.08] px-3.5 py-2.5 shadow-[0_0_12px_-8px_rgba(251,191,36,0.6)]">
      <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-amber-200">
        <AlertTriangle size={12} /> Watch Out
      </div>
      <ul className="space-y-1 text-[12.5px] text-amber-100">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-1.5">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------------------------------------------------- raw note */

function RawNoteAccordion({ raw }: { raw: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-white/10 bg-[#141416]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-3.5 py-2 text-left text-[12px] text-slate-400 hover:text-slate-200"
      >
        <span className="inline-flex items-center gap-1.5">
          {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          View raw [Buyer Journey] sync note
        </span>
        <span className="text-[10.5px] uppercase tracking-[0.08em] text-slate-500">
          {open ? "Hide" : "Show"}
        </span>
      </button>
      {open && (
        <pre className="thin-scroll max-h-[420px] overflow-auto border-t border-white/10 bg-black/40 px-3.5 py-3 text-[11.5px] leading-[1.55] text-slate-200">
          {raw}
        </pre>
      )}
    </div>
  );
}
