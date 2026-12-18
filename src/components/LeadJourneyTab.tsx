import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronUp,
  CircleSlash,
  Clock,
  Copy,
  CreditCard,
  Flag,
  Hash,
  Hourglass,
  Info,
  MapPin,
  Megaphone,
  MessageCircle,
  Scale,
  Search,
  ShoppingBag,
  Target,
  Users,
  Zap,
} from "lucide-react";
import type { Lead } from "../types";
import { useCrm } from "../state/CrmContext";
import {
  buildLeadJourney,
  fmt,
  type JourneyEvent,
  type LeadJourney,
  type PaymentStatus,
  type SourceTool,
  type ToolAttribution,
  type WorthKnowingItem,
} from "../lib/leadJourney";
import { firstName } from "../lib/format";

/**
 * Lead Journey tab — renders Clarissa's `[Buyer Journey]` auto-note in a
 * scannable visionOS dark-glass layout instead of a raw wall of text.
 */
export function LeadJourneyTab({ lead }: { lead: Lead }) {
  const { state } = useCrm();
  const journey = useMemo(() => buildLeadJourney(lead, state), [lead, state]);

  if (!journey.hasNote) {
    return <EmptyNoteState leadName={journey.leadName} />;
  }

  return (
    <div className="space-y-3 pb-6 pt-1">
      <SyncMetaHeader journey={journey} />
      <WorthKnowingSection items={journey.worthKnowing} />
      <ConversionCycleStrip journey={journey} />
      {journey.paid && <PaidBreakdownSubGrid paid={journey.paid} />}
      <CameFromTimeline journey={journey} />
      <AttributionSection journey={journey} />
      <RawNoteAccordion raw={journey.rawNote} />
    </div>
  );
}

/* ---------------------------------------------------------- empty state */

function EmptyNoteState({ leadName }: { leadName: string }) {
  return (
    <div className="mx-auto my-6 max-w-xl rounded-2xl border border-white/10 bg-[#1c1c1e] px-5 py-6 text-center">
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-slate-400">
        <Hourglass size={18} />
      </div>
      <h3 className="text-[13.5px] font-semibold text-white">No [Buyer Journey] sync note yet</h3>
      <p className="mt-1 text-[12.5px] text-slate-400">
        Waiting on <span className="text-slate-200">buyer-journey-sync</span> to pull Close, Hyros, Trakyo, and Slack for{" "}
        <span className="text-slate-200">{leadName}</span>.
      </p>
      <p className="mt-3 text-[11px] text-slate-500">
        Sync runs every 15 min. The tab will auto-populate when the first note lands.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------- sync header */

function SyncMetaHeader({ journey }: { journey: LeadJourney }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#1c1c1e] px-3.5 py-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Flag size={14} className="text-sky-300" aria-hidden />
        <span className="truncate text-[13px] font-semibold text-white">
          Buyer Journey · {journey.leadName}
        </span>
        <div className="flex flex-wrap items-center gap-1">
          {journey.sources.map((s) => (
            <SourceBadge key={s} source={s} />
          ))}
        </div>
        <span className="hidden text-[11px] text-slate-500 md:inline">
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

const SOURCE_PILL: Record<string, string> = {
  Close: "border-sky-400/30 bg-sky-500/10 text-sky-200",
  Hyros: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200",
  Trakyo: "border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-200",
  Slack: "border-purple-400/30 bg-purple-500/10 text-purple-200",
  Calendar: "border-indigo-400/30 bg-indigo-500/10 text-indigo-200",
  Whop: "border-orange-400/30 bg-orange-500/10 text-orange-200",
};

function SourceBadge({ source }: { source: string }) {
  const cls = SOURCE_PILL[source] ?? "border-white/10 bg-white/5 text-slate-200";
  return (
    <span className={`inline-flex items-center rounded-full border px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] ${cls}`}>
      {source}
    </span>
  );
}

/* ---------------------------------------------------------- worth knowing */

function WorthKnowingSection({ items }: { items: WorthKnowingItem[] }) {
  const [expanded, setExpanded] = useState(false);
  if (items.length === 0) return null;
  if (items.length === 1 && items[0]!.kind === "nothing-flagged") {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-400">
        <Info size={10} className="opacity-70" />
        Worth Knowing · Nothing flagged
      </div>
    );
  }

  const LIMIT = 4;
  const overflow = items.length > LIMIT;
  const visible = expanded || !overflow ? items : items.slice(0, LIMIT);

  return (
    <section className="rounded-xl border border-sky-400/30 bg-sky-500/[0.06] p-3 shadow-[0_0_14px_-8px_rgba(56,189,248,0.6)]">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-sky-200">
          <Megaphone size={12} /> Worth Knowing
          <span className="ml-1 rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-[1px] text-[9.5px] font-normal tracking-normal text-slate-300">
            {items.length}
          </span>
        </div>
        {overflow && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-200 hover:border-white/20"
          >
            {expanded ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
            {expanded ? "Show Fewer" : `Show All ${items.length} Items`}
          </button>
        )}
      </div>
      <ul className="space-y-1">
        {visible.map((item, i) => (
          <WorthKnowingRow key={i} item={item} />
        ))}
      </ul>
      {overflow && !expanded && (
        <div className="mt-1 text-right text-[10.5px] text-slate-500">
          {items.length - LIMIT} more hidden
        </div>
      )}
    </section>
  );
}

const WK_PILLS: Record<string, { bg: string; dot: string; icon: React.ReactNode; label: string }> = {
  "open-call": {
    bg: "border-sky-400/40 bg-sky-500/10 text-sky-100",
    dot: "bg-sky-300",
    icon: <CalendarIcon size={10} />,
    label: "Open Call",
  },
  "cancelled-call": {
    bg: "border-rose-400/30 bg-rose-500/10 text-rose-100",
    dot: "bg-rose-300",
    icon: <CircleSlash size={10} />,
    label: "Cancelled",
  },
  duplicate: {
    bg: "border-amber-400/40 bg-amber-500/10 text-amber-100",
    dot: "bg-amber-300",
    icon: <Copy size={10} />,
    label: "Duplicate",
  },
  "same-company": {
    bg: "border-violet-400/40 bg-violet-500/10 text-violet-100",
    dot: "bg-violet-300",
    icon: <Users size={10} />,
    label: "Same Company",
  },
  "possible-match": {
    bg: "border-amber-400/40 bg-amber-500/10 text-amber-100",
    dot: "bg-amber-300",
    icon: <Search size={10} />,
    label: "Check Before Merge",
  },
  flag: {
    bg: "border-white/15 bg-white/[0.05] text-slate-200",
    dot: "bg-slate-300",
    icon: <Flag size={10} />,
    label: "Flag",
  },
  "nothing-flagged": {
    bg: "border-white/10 bg-white/[0.03] text-slate-300",
    dot: "bg-slate-500",
    icon: <Info size={10} />,
    label: "Nothing",
  },
};

function WorthKnowingRow({ item }: { item: WorthKnowingItem }) {
  const style = WK_PILLS[item.kind] ?? WK_PILLS.flag!;
  return (
    <li className="flex items-start gap-2 rounded-lg border border-white/5 bg-white/[0.02] px-2 py-1.5">
      <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`} />
      <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] ${style.bg}`}>
        {style.icon}
        {style.label}
      </span>
      <span className="min-w-0 flex-1 text-[12.5px] text-white">{item.text}</span>
    </li>
  );
}

/* ---------------------------------------------------------- conversion cycle */

function ConversionCycleStrip({ journey }: { journey: LeadJourney }) {
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
      <StatTile label="Status" icon={<ShoppingBag size={12} />} valueNode={<PaymentPill status={journey.paymentStatus} />} />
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
      <div className="mt-1 text-[13.5px] font-medium text-white">{valueNode ?? value}</div>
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

/* ---------------------------------------------------------- paid sub-grid */

function PaidBreakdownSubGrid({ paid }: { paid: NonNullable<LeadJourney["paid"]> }) {
  return (
    <section className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.05] p-3">
      <h3 className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-emerald-200">
        <CreditCard size={12} /> Paid-Journey Breakdown
      </h3>
      <div className="grid gap-2 md:grid-cols-2">
        {paid.quietStretch && (
          <BreakdownRow label="Quiet Stretch" icon={<Hourglass size={11} />} value={paid.quietStretch} />
        )}
        {paid.activeStretch && (
          <BreakdownRow label="Active Stretch" icon={<Zap size={11} />} value={paid.activeStretch} tone="emerald" />
        )}
        {paid.lastTouchBeforePaying && (
          <BreakdownRow label="Last Touch Before Paying" icon={<MapPin size={11} />} value={paid.lastTouchBeforePaying} />
        )}
        {paid.paymentEvent && (
          <BreakdownRow label="Payment Event" icon={<CreditCard size={11} />} value={paid.paymentEvent} tone="emerald" />
        )}
      </div>
      {paid.paymentCaveat && (
        <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/[0.08] px-2.5 py-1.5 text-[11.5px] text-amber-100">
          <AlertTriangle size={11} className="mt-[2px] shrink-0 opacity-80" />
          <span>{paid.paymentCaveat}</span>
        </div>
      )}
    </section>
  );
}

function BreakdownRow({
  label,
  icon,
  value,
  tone,
}: {
  label: string;
  icon: React.ReactNode;
  value: string;
  tone?: "emerald";
}) {
  const valueCls = tone === "emerald" ? "text-emerald-100" : "text-white";
  return (
    <div className="rounded-lg border border-white/5 bg-white/[0.02] px-2.5 py-1.5">
      <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        <span className="opacity-70">{icon}</span>
        {label}
      </div>
      <div className={`mt-0.5 text-[12px] ${valueCls}`}>{value}</div>
    </div>
  );
}

/* ---------------------------------------------------------- timeline */

function CameFromTimeline({ journey }: { journey: LeadJourney }) {
  const first = firstName(journey.leadName);
  const multi = journey.multiIdentityEmails && journey.multiIdentityEmails.length > 1;
  return (
    <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">
          <Hash size={12} />
          Where {first} Came From
        </h3>
        {multi && (
          <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/40 bg-violet-500/10 px-2 py-[2px] text-[10px] font-semibold uppercase tracking-[0.08em] text-violet-200">
            <Users size={10} /> Multi-Identity ({journey.multiIdentityEmails!.length} Emails)
          </span>
        )}
      </div>
      {journey.events.length === 0 ? (
        <p className="text-[12.5px] text-slate-400">No touchpoints on file yet.</p>
      ) : (
        <ol className="relative space-y-3 border-l border-white/10 pl-5">
          {journey.events.map((event, i) => (
            <TimelineNode key={`${event.at}-${i}`} event={event} />
          ))}
          {journey.truncation && (
            <li className="relative">
              <span aria-hidden className="absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[#1c1c1e] bg-white/20" />
              <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-slate-400">
                <ChevronDown size={10} /> …plus {journey.truncation.more} later touches (full list in the dashboard)
              </div>
            </li>
          )}
        </ol>
      )}
    </section>
  );
}

function TimelineNode({ event }: { event: JourneyEvent }) {
  const dotClass = toolDotClass(event.tool);
  return (
    <li className="relative">
      <span
        aria-hidden
        className={`absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[#1c1c1e] ${dotClass}`}
      />
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <time className="shrink-0 text-[11px] tabular-nums text-slate-400" dateTime={event.at}>
          {fmt.timestamp(event.at)}
        </time>
        <ToolPills tool={event.tool} />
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

function ToolPills({ tool }: { tool: SourceTool }) {
  const tokens = splitTool(tool);
  return (
    <span className="inline-flex items-center gap-1">
      {tokens.map((t) => (
        <span
          key={t}
          className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] ${SOURCE_PILL[t] ?? "border-white/10 bg-white/5 text-slate-200"}`}
        >
          {toolIcon(t)}
          {t}
        </span>
      ))}
    </span>
  );
}

function splitTool(tool: SourceTool): string[] {
  if (tool === "Trakyo+Hyros") return ["Trakyo", "Hyros"];
  if (tool === "Hyros+Trakyo") return ["Hyros", "Trakyo"];
  return [tool];
}

function toolDotClass(tool: SourceTool): string {
  if (tool === "Hyros" || tool === "Hyros+Trakyo") return "bg-emerald-400";
  if (tool === "Trakyo" || tool === "Trakyo+Hyros") return "bg-fuchsia-400";
  if (tool === "Close") return "bg-sky-400";
  if (tool === "Calendar") return "bg-indigo-400";
  if (tool === "Slack") return "bg-purple-400";
  if (tool === "Whop") return "bg-orange-400";
  return "bg-slate-400";
}

function toolIcon(t: string): React.ReactNode {
  if (t === "Calendar") return <CalendarIcon size={9} />;
  if (t === "Slack") return <MessageCircle size={9} />;
  if (t === "Whop") return <ShoppingBag size={9} />;
  return null;
}

/* ---------------------------------------------------------- attribution */

function AttributionSection({ journey }: { journey: LeadJourney }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        <Target size={12} /> How Each Tool Credits The Sale
      </h3>
      <div className="grid gap-2 md:grid-cols-2">
        <ToolAttributionCard attribution={journey.hyros} />
        <ToolAttributionCard attribution={journey.trakyo} />
      </div>
      {journey.basedOn && <BasedOnRow basedOn={journey.basedOn} />}
      {journey.watchOuts.length > 0 && (
        <ul className="space-y-1">
          {journey.watchOuts.map((w, i) => (
            <WatchOutRow key={i} text={w} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ToolAttributionCard({ attribution }: { attribution: ToolAttribution }) {
  const toneBorder = attribution.tool === "Hyros" ? "border-emerald-400/30" : "border-fuchsia-400/30";
  const toneHeading = attribution.tool === "Hyros" ? "text-emerald-200" : "text-fuchsia-200";
  const pillTone = !attribution.present
    ? "border-slate-400/30 bg-slate-500/10 text-slate-300"
    : attribution.tool === "Hyros"
      ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-100"
      : "border-fuchsia-400/40 bg-fuchsia-500/10 text-fuchsia-100";

  const kindLabel: Record<string, string> = {
    paid: "Paid",
    organic: "Organic",
    other: "Other",
    missing: "Not Tracked",
  };

  return (
    <div className={`rounded-xl border ${toneBorder} bg-[#1c1c1e] p-3.5`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className={`text-[12.5px] font-semibold uppercase tracking-[0.08em] ${toneHeading}`}>{attribution.tool}</h4>
        <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] ${pillTone}`}>
          {kindLabel[attribution.kind] ?? "Tracked"}
        </span>
      </div>
      <div className="space-y-1">
        <div className={`rounded-md border px-2 py-1 text-[12px] ${pillTone}`}>{attribution.summary}</div>
        {attribution.link && (
          <a
            href={attribution.link}
            target="_blank"
            rel="noreferrer"
            className="block truncate text-[11px] text-sky-300 hover:underline"
          >
            {attribution.link}
          </a>
        )}
        {attribution.firstTouchAt && (
          <div className="text-[10.5px] tabular-nums text-slate-500">
            First touch {fmt.date(attribution.firstTouchAt)}
          </div>
        )}
      </div>
    </div>
  );
}

function BasedOnRow({ basedOn }: { basedOn: NonNullable<LeadJourney["basedOn"]> }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#1c1c1e] px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-[0.08em] text-slate-300">
          <Scale size={10} /> Based On
        </span>
        <span className="text-[12.5px] text-white">{basedOn.text}</span>
      </div>
      {basedOn.mismatch && (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-[2px] text-[10.5px] font-semibold uppercase tracking-[0.08em] text-amber-100">
          <AlertTriangle size={10} /> Mismatch · {basedOn.mismatch}
        </span>
      )}
    </div>
  );
}

function WatchOutRow({ text }: { text: string }) {
  return (
    <li className="flex items-start gap-2 rounded-lg border border-amber-400/40 bg-amber-500/[0.08] px-2.5 py-1.5 text-[12px] text-amber-100">
      <AlertTriangle size={11} className="mt-[2px] shrink-0 opacity-80" />
      <div>
        <span className="mr-1 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-amber-200">Watch Out</span>
        <span>{text}</span>
      </div>
    </li>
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
