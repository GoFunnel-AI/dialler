import { useMemo } from "react";
import {
  Calendar as CalendarIcon,
  ChevronDown,
  Hourglass,
  MessageCircle,
  ShoppingBag,
  Users,
} from "lucide-react";
import type { Lead } from "../types";
import { useCrm } from "../state/CrmContext";
import {
  buildLeadJourney,
  fmt,
  type JourneyEvent,
  type LeadJourney,
  type SourceTool,
} from "../lib/leadJourney";
import { firstName } from "../lib/format";

/**
 * Lead Journey tab — Dec 2026 simplification. After Raff's review the tab
 * now shows only a single `Where <First Name> Came From` timeline. All the
 * other blocks (Worth Knowing, Conversion Cycle, Paid Breakdown, How Each
 * Tool Credits The Sale, Based On, Watch Out, raw-note accordion) were
 * removed so the tab is one clean scannable timeline and nothing else.
 *
 * The pipe-safe parser in src/lib/leadJourney.ts still populates the full
 * journey (sources, attribution, worth-knowing, etc.) — the data stays
 * available if we ever bring any of those blocks back — but only `events`
 * + `truncation` + `multiIdentityEmails` are rendered here.
 */
export function LeadJourneyTab({ lead }: { lead: Lead }) {
  const { state } = useCrm();
  const journey = useMemo(() => buildLeadJourney(lead, state), [lead, state]);

  if (!journey.hasNote) {
    return <EmptyNoteState leadName={journey.leadName} />;
  }

  return (
    <div className="space-y-3 pb-6 pt-1">
      <CameFromTimeline journey={journey} />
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
      <h3 className="text-[13.5px] font-semibold text-white">No Journey On File Yet</h3>
      <p className="mt-1 text-[12.5px] text-slate-400">
        Waiting on <span className="text-slate-200">buyer-journey-sync</span> to pull Close, Hyros, Trakyo and Slack for{" "}
        <span className="text-slate-200">{leadName}</span>.
      </p>
      <p className="mt-3 text-[11px] text-slate-500">
        Sync runs every 15 min. The tab will auto-populate when the first touch lands.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------- timeline */

const SOURCE_PILL: Record<string, string> = {
  Close: "border-sky-400/30 bg-sky-500/10 text-sky-200",
  Hyros: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200",
  Trakyo: "border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-200",
  Slack: "border-purple-400/30 bg-purple-500/10 text-purple-200",
  Calendar: "border-indigo-400/30 bg-indigo-500/10 text-indigo-200",
  Whop: "border-orange-400/30 bg-orange-500/10 text-orange-200",
};

function CameFromTimeline({ journey }: { journey: LeadJourney }) {
  const first = firstName(journey.leadName);
  const multi = journey.multiIdentityEmails && journey.multiIdentityEmails.length > 1;
  return (
    <section className="rounded-xl border border-white/10 bg-[#1c1c1e] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-semibold text-white">
          Where {first} Came From
        </h3>
        {multi && (
          <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/40 bg-violet-500/10 px-2 py-[2px] text-[10.5px] font-medium text-violet-100">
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
              <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-slate-400">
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
          <span className="inline-flex items-center rounded-full border border-indigo-400/40 bg-indigo-500/10 px-1.5 py-[1px] text-[10px] font-medium text-indigo-100">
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
          className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-[1px] text-[10px] font-medium ${SOURCE_PILL[t] ?? "border-white/10 bg-white/5 text-slate-200"}`}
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
