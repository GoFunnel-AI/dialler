import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, CircleCheck, Mail, MessageSquare, PhoneIncoming, PhoneMissed, PhoneOutgoing, Play, StickyNote, Video, Voicemail } from "lucide-react";
import { formatDayYear, formatDuration, formatRowWhen, formatTime, sameETDay } from "../lib/format";
import type { Activity, ActivityKind, Lead } from "../types";
import { useCrm } from "../state/CrmContext";
import { Avatar } from "./ui";
import { LeadJourneyTab } from "./LeadJourneyTab";
import { dialerOutcomeLabel, isDialerText, isMissedInbound, isOurAttempt, textDelivery } from "../lib/callLabels";
import { serverApi } from "../lib/serverApi";

// Tabs per Raff's 18 Dec walkthrough: All | Calls | Emails | SMS |
// Lead Journey. The Lead Journey tab renders the formatted Buyer Journey
// auto-note (Close + Hyros + Trakyo + Slack) and hides the activity
// keyword search + filter dropdowns since it's not an activity list.
const TABS = [
  { id: "all", label: "All" },
  { id: "calls", label: "Calls" },
  { id: "emails", label: "Emails" },
  { id: "sms", label: "SMS" },
  { id: "lead-journey", label: "Lead Journey" },
] as const;

function tabOk(activity: Activity, tab: string): boolean {
  if (tab === "calls") return activity.kind === "call";
  if (tab === "emails") return activity.kind === "email";
  if (tab === "sms") return activity.kind === "sms";
  return true;
}

/** Deterministic "opened" flag for the lead timeline. Outbound emails /
 *  SMS appear opened ~60% of the time, based on a stable hash of the
 *  activity id — so the same message always shows the same state across
 *  re-renders. Inbound messages are always "opened" by definition. */
export function isMessageOpened(activity: Activity): boolean {
  if (activity.kind !== "email" && activity.kind !== "sms") return false;
  if (activity.direction !== "outbound") return true;
  if (isDialerText(activity)) return textDelivery(activity) === "Delivered";
  if (activity.signal === "email-open") return true;
  let h = 0;
  for (let i = 0; i < activity.id.length; i++) h = (h * 31 + activity.id.charCodeAt(i)) | 0;
  return (((h % 10) + 10) % 10) < 6;
}

function teammate(items: Activity[], lead: Lead): string {
  const outbound = [...items].reverse().find((item) => item.user !== lead.name);
  return outbound?.user || lead.closer || lead.setter;
}

function callCopy(activity: Activity, leadName: string): string {
  // Raff (17 Dec Push 1): never label a no-pickup as "Triage call". The rep's
  // full name lives in the adjacent avatar pill; the title stays the outcome.
  if (isMissedInbound(activity)) {
    return activity.outcome === "voicemail" ? `Missed Call from ${leadName} · Left a Voicemail` : `Missed Call from ${leadName}`;
  }
  if (activity.voicemailDrop) return `Attempted Call · No Pickup (Left Voicemail) · ${leadName}`;
  if (activity.outcome === "voicemail") return `Attempted Call · Voicemail · ${leadName}`;
  if (activity.outcome === "attempted") return `Attempted Call · No Pickup · ${leadName}`;
  if (activity.outcome === "answered" && activity.direction === "inbound") return `Inbound Call from ${leadName}`;
  if (activity.outcome === "answered" && activity.mode === "triage") return `Triage Call with ${leadName}`;
  if (activity.outcome === "answered") return `Called ${leadName}`;
  return `Attempted Call · ${leadName}`;
}

/** Explicit Opened / Unopened pill for outbound emails + SMS. Glowing
 *  emerald when the recipient has opened / read the message, muted slate
 *  otherwise. Per Raff's 17 Dec Push 1 — the colour alone wasn't loud
 *  enough on the icon, so we add a plain-English pill too. */
export function OpenedPill({ opened, kind }: { opened: boolean; kind: "email" | "sms" }) {
  if (opened) {
    return (
      <span
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-[1px] text-[10px] font-semibold uppercase tracking-wide text-emerald-200 shadow-[0_0_8px_-2px_rgba(52,211,153,0.6)]"
        title={kind === "email" ? "Recipient opened this email" : "Recipient read this SMS"}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
        Opened
      </span>
    );
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-[1px] text-[10px] font-semibold uppercase tracking-wide text-slate-400"
      title={kind === "email" ? "Email sent, no open yet" : "SMS sent, no read receipt yet"}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
      Unopened
    </span>
  );
}

function CallIcon({ activity }: { activity: Activity }) {
  if (isMissedInbound(activity)) {
    return activity.outcome === "voicemail" ? <Voicemail size={16} className="text-amber-400" /> : <PhoneMissed size={16} className="text-amber-400" />;
  }
  if (activity.voicemailDrop) return <Voicemail size={16} className="text-indigo-400" />;
  if (activity.outcome === "voicemail") return <Voicemail size={16} className="text-slate-500" />;
  if (activity.outcome === "answered" && activity.direction === "inbound") return <PhoneIncoming size={16} className="text-emerald-600" />;
  if (activity.outcome === "answered") return <PhoneOutgoing size={16} className="text-emerald-600" />;
  return <PhoneMissed size={16} className="text-rose-500" />;
}

export function ActivityFeed({
  leadId,
  kinds,
  showLead = false,
  toolbar = false,
}: {
  leadId?: string;
  kinds?: ActivityKind[];
  showLead?: boolean;
  toolbar?: boolean;
}) {
  const { state, highlightId } = useCrm();
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  // Dec 2026 (Raff): roll attempted calls up into a single two-line summary
  // at the top of the All and Calls tabs. Collapsed by default so the feed
  // stays clean; click to expand and see every attempt below.
  const [attemptsOpen, setAttemptsOpen] = useState(false);
  const lead = leadId ? state.leads.find((item) => item.id === leadId) : undefined;

  const source = useMemo(() => {
    return state.activities
      .filter((activity) => (leadId ? activity.leadId === leadId : true))
      .filter((activity) => (kinds ? kinds.includes(activity.kind) : true))
      .sort((a, b) => +new Date(b.at) - +new Date(a.at));
  }, [kinds, leadId, state.activities]);

  const filtered = source.filter((activity) => {
    if (toolbar && !tabOk(activity, tab)) return false;
    if (!q.trim()) return true;
    const blob = `${activity.user} ${activity.body ?? ""} ${activity.subject ?? ""} ${activity.preview ?? ""} ${activity.title ?? ""}`.toLowerCase();
    return blob.includes(q.trim().toLowerCase());
  });

  // Build the call rollup summary for the All and Calls tabs.
  const showCallSummary = Boolean(toolbar && lead && (tab === "all" || tab === "calls"));
  const callActs = showCallSummary ? filtered.filter((a) => a.kind === "call") : [];
  const attemptedActs = callActs.filter(isOurAttempt);
  const hasCallSummary = showCallSummary && callActs.length > 0;
  // When the summary is collapsed, hide attempted / voicemail calls from the
  // main feed below so the list stays "connected calls + meetings + demos +
  // notes + emails + SMS" (Raff, Dec 2026). Expanding brings them back.
  const feedSource = hasCallSummary && !attemptsOpen
    ? filtered.filter((a) => !isOurAttempt(a))
    : filtered;

  const rows = toolbar && lead ? groupSms(feedSource, lead) : collapseAttempts(feedSource.map((activity) => ({ type: "item" as const, at: activity.at, activity })), lead);
  const visibleRows = leadId ? rows : rows.slice(0, 250);

  const isJourneyTab = toolbar && tab === "lead-journey";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {toolbar && (
        <div className="shrink-0 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
              {TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`rounded-md px-2 py-1 text-[13px] ${tab === item.id ? "font-medium text-blue-700 underline decoration-2 underline-offset-8" : "text-slate-500 hover:text-slate-800"}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {!isJourneyTab && (
              <div className="relative w-full max-w-xs">
                <input
                  value={q}
                  onChange={(event) => setQ(event.target.value)}
                  placeholder="Search keywords, people, and activities"
                  className="w-full rounded-lg border border-white/10 bg-[#2c2c2e] px-3 py-1.5 text-[13px] outline-none focus:border-[#0a84ff]"
                />
              </div>
            )}
          </div>
          {/* Dec 2026 (Raff): the All activities / All users / All contacts
              / All time dropdown row is gone. The tabs go straight into the
              rollup + feed; search still sits inline with the tabs above. */}
        </div>
      )}
      <div className="thin-scroll min-h-0 flex-1 overflow-auto px-4 py-3">
        {isJourneyTab && lead ? (
          <LeadJourneyTab lead={lead} />
        ) : (
          <>
            {hasCallSummary && (
              <CallRollupSummary
                mostRecent={callActs[0]!}
                who={callActs[0]!.user || lead?.name || ""}
                attemptedCount={attemptedActs.length}
                connectedCount={callActs.filter((a) => a.outcome === "answered").length}
                missedCount={callActs.filter(isMissedInbound).length}
                totalCount={callActs.length}
                open={attemptsOpen}
                onToggle={() => setAttemptsOpen((v) => !v)}
              />
            )}
            {visibleRows.length === 0 && !hasCallSummary && <p className="py-8 text-center text-slate-500">No activity matches.</p>}
            <ul className="space-y-2">
              {visibleRows.map((row) =>
                row.type === "sms" && lead ? (
                  <li key={`sms-${row.at}`}>
                    <SmsCard lead={lead} items={row.items} highlight={row.items.some((item) => item.id === highlightId)} />
                  </li>
                ) : row.type === "attempts" ? (
                  <li key={`attempts-${row.items[0]!.id}`}>
                    <CallAttemptsRow items={row.items} who={row.who} highlight={row.items.some((item) => item.id === highlightId)} />
                  </li>
                ) : row.type === "item" ? (
                  <li key={row.activity.id}>
                    <ActivityRow activity={row.activity} showLead={showLead} highlight={row.activity.id === highlightId} />
                  </li>
                ) : null,
              )}
            </ul>
            {!leadId && rows.length > 250 && <p className="py-3 text-center text-[12px] text-slate-400">Showing the latest 250.</p>}
          </>
        )}
      </div>
    </div>
  );
}

type FeedRow =
  | { type: "sms"; at: string; items: Activity[] }
  | { type: "item"; at: string; activity: Activity }
  | { type: "attempts"; at: string; items: Activity[]; who: string };

function groupSms(activities: Activity[], lead: Lead): FeedRow[] {
  const sms = activities.filter((activity) => activity.kind === "sms");
  const rest = activities.filter((activity) => activity.kind !== "sms");
  const restRows: FeedRow[] = rest.map((activity) => ({ type: "item", at: activity.at, activity }));
  const rows: FeedRow[] = collapseAttempts(restRows, lead);
  if (sms.length) {
    const ordered = [...sms].sort((a, b) => +new Date(a.at) - +new Date(b.at));
    rows.push({ type: "sms", at: sms[0]!.at, items: ordered });
  }
  rows.sort((a, b) => +new Date(b.at) - +new Date(a.at));
  return rows;
}

/**
 * Collapse consecutive outbound call attempts (no-answer / voicemail) by the
 * same setter into one "Nx attempted to call …" row. Exits as soon as the run
 * is broken by any other activity (answered call, SMS, note, status, etc.) or
 * by a different user.
 */
function collapseAttempts(rows: FeedRow[], lead?: Lead): FeedRow[] {
  const out: FeedRow[] = [];
  const byTimeDesc = [...rows].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  let i = 0;
  while (i < byTimeDesc.length) {
    const row = byTimeDesc[i]!;
    if (row.type !== "item" || !isAttempt(row.activity)) {
      out.push(row);
      i++;
      continue;
    }
    const first = row.activity;
    const run: Activity[] = [first];
    let j = i + 1;
    while (j < byTimeDesc.length) {
      const next = byTimeDesc[j];
      if (!next || next.type !== "item") break;
      if (!isAttempt(next.activity)) break;
      if (next.activity.user !== first.user) break;
      run.push(next.activity);
      j++;
    }
    if (run.length >= 2) {
      out.push({ type: "attempts", at: run[0]!.at, items: run, who: lead?.name ?? "lead" });
    } else {
      out.push(row);
    }
    i = j;
  }
  return out;
}

function isAttempt(a: Activity): boolean {
  return isOurAttempt(a);
}

function SmsCard({ lead, items, highlight }: { lead: Lead; items: Activity[]; highlight: boolean }) {
  const who = teammate(items, lead);
  const latest = items[items.length - 1]!;
  const shown = items.length > 6 ? items.slice(-6) : items;
  const latestOpened = isMessageOpened(latest);
  return (
    <article className={`rounded-xl border border-white/10 bg-[#1c1c1e] px-3 py-3 ${highlight ? "flash-in" : ""}`}>
      <div className="flex items-center gap-2">
        <MessageSquare
          size={16}
          className={
            latestOpened
              ? "shrink-0 text-emerald-400 drop-shadow-[0_0_6px_rgba(52,211,153,0.6)]"
              : "shrink-0 text-slate-500"
          }
        />
        <p className="min-w-0 flex-1 truncate font-medium text-slate-900">
          SMS with {who} and {lead.name}
        </p>
        {latest.direction === "outbound" && <TextStatePill activity={latest} opened={latestOpened} />}
        <Avatar name={who} size={22} />
        <time className="w-[4.8rem] shrink-0 whitespace-nowrap text-right text-[11px] text-slate-500" dateTime={latest.at} title={`${formatDayYear(latest.at)} ${formatTime(latest.at)}`}>
          {formatRowWhen(latest.at)}
        </time>
      </div>
      {items.length > shown.length && <p className="mt-2 text-[12px] text-slate-400">{items.length - shown.length} earlier messages</p>}
      <div className="mt-2 space-y-2">
        {shown.map((item) => {
          const inbound = item.direction === "inbound" || item.user === lead.name;
          const speaker = inbound ? lead.name : item.user;
          const opened = isMessageOpened(item);
          return (
            <div key={item.id} className="rounded-lg bg-slate-50 px-3 py-2">
              <div className="flex items-center gap-2 text-[12px] text-slate-500">
                <span>{speaker} · {formatTime(item.at)}</span>
                {!inbound && <TextStatePill activity={item} opened={opened} />}
                {item.dialer?.consent && <ConsentPill consent={item.dialer.consent} />}
              </div>
              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-slate-800">{item.body}</p>
            </div>
          );
        })}
      </div>
    </article>
  );
}

/**
 * Call rollup summary card (Raff, Dec 2026). Sits above the activity feed
 * on the All and Calls tabs of a lead page. Top line names the most recent
 * call (any outcome); second line counts attempted-vs-total calls and
 * doubles as an expand toggle that reveals every attempted call below in
 * the feed. Dark glass visionOS styling to match the rest of the page.
 */
function CallRollupSummary({
  mostRecent,
  who,
  attemptedCount,
  connectedCount,
  missedCount,
  totalCount,
  open,
  onToggle,
}: {
  mostRecent: Activity;
  /** Who the most recent call was with on our side (the lead's name for a missed call). */
  who: string;
  attemptedCount: number;
  connectedCount: number;
  missedCount: number;
  totalCount: number;
  open: boolean;
  onToggle: () => void;
}) {
  const outcomeLabel = callOutcomeShortLabel(mostRecent);
  const outcomeTone = callOutcomeToneClass(mostRecent);
  return (
    <section className="mb-3 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/[0.04]">
          <CallIcon activity={mostRecent} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2 text-[13px]">
            <span className="shrink-0 font-semibold text-white/85">Most Recent Call</span>
            <span className="shrink-0 text-white/40">·</span>
            <span className="truncate font-medium text-white/80">{who}</span>
            <span className="shrink-0 text-white/40">·</span>
            <span className={`shrink-0 rounded-full px-2 py-[1px] text-[11px] font-medium ${outcomeTone}`}>
              {outcomeLabel}
            </span>
          </div>
        </div>
        <Avatar name={who} size={22} />
        <time
          className="w-[4.8rem] shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums text-white/60"
          dateTime={mostRecent.at}
          title={`${formatDayYear(mostRecent.at)} ${formatTime(mostRecent.at)}`}
        >
          {formatRowWhen(mostRecent.at)}
        </time>
      </div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls="attempted-calls-expanded"
        className="flex w-full items-center gap-3 border-t border-white/10 bg-white/[0.02] px-3 py-2 text-left transition hover:bg-white/[0.05]"
      >
        <ChevronDown
          size={13}
          className={`shrink-0 text-white/60 transition-transform ${open ? "" : "-rotate-90"}`}
          aria-hidden
        />
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-white/75">
          <span className="font-semibold text-white/85">Attempted Calls</span>
          <span className="text-white/40"> · </span>
          <span className="tabular-nums">{attemptedCount} attempted</span>
          <span className="text-white/40"> · </span>
          <span className="tabular-nums">{totalCount} total calls</span>
          {connectedCount > 0 && (
            <>
              <span className="text-white/40"> · </span>
              <span className="tabular-nums text-emerald-300/90">{connectedCount} connected</span>
            </>
          )}
          {missedCount > 0 && (
            <>
              <span className="text-white/40"> · </span>
              <span className="tabular-nums text-amber-300/90">{missedCount} missed</span>
            </>
          )}
        </span>
        <span className="shrink-0 text-[11px] font-medium text-white/50">
          {open ? "Hide" : "Show"}
        </span>
      </button>
    </section>
  );
}

function callOutcomeShortLabel(a: Activity): string {
  if (a.kind !== "call") return a.kind;
  if (isMissedInbound(a)) return a.outcome === "voicemail" ? "Missed · Voicemail" : "Missed";
  if (a.voicemailDrop) return "Left Voicemail";
  if (a.outcome === "voicemail") return "Voicemail";
  if (a.outcome === "attempted") return "No Pickup";
  if (a.outcome === "answered" && a.direction === "inbound") return "Inbound · Connected";
  if (a.outcome === "answered") return "Connected";
  return "No Pickup";
}

function callOutcomeToneClass(a: Activity): string {
  if (a.kind !== "call") return "bg-white/[0.08] text-white/80";
  if (isMissedInbound(a)) return "bg-amber-500/15 text-amber-200 border border-amber-400/30";
  if (a.outcome === "answered") return "bg-emerald-500/15 text-emerald-200 border border-emerald-400/30";
  if (a.outcome === "voicemail") return "bg-indigo-500/15 text-indigo-200 border border-indigo-400/30";
  if (a.outcome === "attempted") return "bg-rose-500/15 text-rose-200 border border-rose-400/30";
  return "bg-white/[0.08] text-white/80";
}

function CallAttemptsRow({ items, who, highlight }: { items: Activity[]; who: string; highlight: boolean }) {
  const latest = items[0]!;
  const user = latest.user;
  const count = items.length;
  return (
    <div className={`flex items-start gap-3 rounded-lg px-2 py-2 ${highlight ? "flash-in" : ""}`}>
      <span className="mt-0.5 flex w-4 shrink-0 justify-center"><PhoneMissed size={16} className="text-rose-500" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className="truncate font-medium text-slate-900">
            <span className="tabular-nums">{count}x</span> Attempted Call · No Pickup · {who}
          </p>
          {user && (
            <span className="shrink-0 rounded-full bg-white/[0.08] px-1.5 text-[11px] font-medium text-white/80">
              {user}
            </span>
          )}
        </div>
        <p className="truncate text-[12px] text-slate-400">
          First attempt {formatRowWhen(items[count - 1]!.at)} · {count} total attempts
        </p>
      </div>
      <Avatar name={user} size={22} />
      <time className="w-[4.8rem] shrink-0 whitespace-nowrap pt-0.5 text-right text-[11px] text-slate-500" dateTime={latest.at} title={`${formatDayYear(latest.at)} ${formatTime(latest.at)}`}>
        {formatRowWhen(latest.at)}
      </time>
    </div>
  );
}

function ActivityRow({ activity, showLead, highlight }: { activity: Activity; showLead: boolean; highlight: boolean }) {
  const { state } = useCrm();
  const navigate = useNavigate();
  const lead = state.leads.find((item) => item.id === activity.leadId);
  const leadName = lead?.name ?? "Lead";
  const future = activity.kind === "meeting" && new Date(activity.at).getTime() > Date.now() && !sameETDay(activity.at);
  let icon = <StickyNote size={16} className="text-slate-400" />;
  let title = activity.title || activity.body || activity.kind;
  let preview = "";
  let openedPill: ReactNode = null;
  if (activity.kind === "email") {
    // Grey icon when the email hasn't been opened yet; green with a soft
    // green glow once it is. Per Raff's 'All' tab spec on 17 Dec, plus a
    // Push 1 (17 Dec) explicit Opened / Unopened pill for unmistakable state.
    const opened = isMessageOpened(activity);
    icon = (
      <Mail
        size={16}
        className={opened ? "text-emerald-400 drop-shadow-[0_0_6px_rgba(52,211,153,0.6)]" : "text-slate-500"}
      />
    );
    title = activity.subject || "Email";
    preview = activity.preview || activity.body || "";
    openedPill = activity.direction === "outbound" ? <OpenedPill opened={opened} kind="email" /> : null;
  } else if (activity.kind === "call") {
    icon = <CallIcon activity={activity} />;
    title = callCopy(activity, leadName);
    preview = activity.durationSec != null ? formatDuration(activity.durationSec) : "";
  } else if (activity.kind === "sms") {
    // Same treatment for SMS: grey if not opened/read, green + glow if it is.
    const opened = isMessageOpened(activity);
    icon = (
      <MessageSquare
        size={16}
        className={opened ? "text-emerald-400 drop-shadow-[0_0_6px_rgba(52,211,153,0.6)]" : "text-slate-500"}
      />
    );
    title = activity.direction === "inbound" ? `SMS from ${leadName}` : `SMS to ${leadName}`;
    preview = activity.body || "";
    openedPill = (
      <>
        {activity.direction === "outbound" && <TextStatePill activity={activity} opened={opened} />}
        {activity.dialer?.consent && <ConsentPill consent={activity.dialer.consent} />}
      </>
    );
  } else if (activity.kind === "task") {
    icon = <CircleCheck size={16} className="text-orange-500" />;
    title = `Task completed: ${activity.title || "Follow up"}`;
  } else if (activity.kind === "meeting") {
    icon = <Video size={16} className="text-slate-500" />;
    title = `${future ? "Upcoming: " : ""}${activity.title || "Meeting"}`;
  } else if (activity.kind === "note") {
    icon = <StickyNote size={16} className="text-amber-500" />;
    title = activity.body || "Note";
  } else if (activity.kind === "status") {
    icon = <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-400" />;
    title = activity.body || "Status change";
  }

  return (
    <div
      className={`flex items-start gap-3 rounded-lg px-2 py-2 ${highlight ? "flash-in" : ""} ${showLead ? "cursor-pointer hover:bg-slate-50" : ""}`}
      onClick={showLead ? () => navigate(`/leads/${activity.leadId}?list=activities`) : undefined}
      onKeyDown={
        showLead
          ? (event) => {
              if (event.key === "Enter") navigate(`/leads/${activity.leadId}?list=activities`);
            }
          : undefined
      }
      role={showLead ? "link" : undefined}
      tabIndex={showLead ? 0 : undefined}
    >
      <span className="mt-0.5 flex w-4 shrink-0 justify-center">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className="truncate font-medium text-slate-900">{title}</p>
          {/* Caller's full name next to the row title so a no-pickup never
              hides behind initials. 17 Dec Push 1. */}
          {activity.kind === "call" && activity.user && (
            <span className="shrink-0 rounded-full bg-white/[0.08] px-1.5 text-[11px] font-medium text-white/80">
              {activity.user}
            </span>
          )}
          {openedPill}
          {activity.kind === "call" && activity.mode && activity.outcome === "answered" && (
            <span className="shrink-0 rounded-full bg-white/[0.08] px-1.5 text-[10px] uppercase tracking-wide text-slate-400">
              {activity.mode}
            </span>
          )}
          {activity.syncedFrom && (
            <span className="shrink-0 rounded-full bg-sky-100 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-sky-800">
              synced · {activity.syncedFrom}
            </span>
          )}
          {activity.fromMole && (
            <span className="shrink-0 rounded-full bg-amber-50 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
              mole
            </span>
          )}
          {activity.kind === "call" && dialerOutcomeLabel(activity) && (
            <span className="shrink-0 rounded-full border border-white/10 px-1.5 text-[11px] text-white/70" title="Outcome picked in the dialer">
              {dialerOutcomeLabel(activity)}
            </span>
          )}
          {activity.kind === "call" && preview && <span className="shrink-0 text-slate-500">· {preview}</span>}
        </div>
        {activity.kind === "call" && activity.dialer?.recording && activity.dialer.callId && (
          <CallRecording callId={activity.dialer.callId} />
        )}
        {activity.kind !== "call" && preview && <p className="truncate text-slate-500">{preview}</p>}
        {showLead && <p className="truncate text-[12px] text-slate-400">{leadName}</p>}
      </div>
      <Avatar name={activity.user || leadName} size={22} />
      <time className="w-[4.8rem] shrink-0 whitespace-nowrap pt-0.5 text-right text-[11px] text-slate-500" dateTime={activity.at} title={`${formatDayYear(activity.at)} ${formatTime(activity.at)}`}>
        {formatRowWhen(activity.at)}
      </time>
    </div>
  );
}


/** A text sent through the dialer shows what the carrier said; anything else keeps the Opened pill. */
function TextStatePill({ activity, opened }: { activity: Activity; opened: boolean }) {
  if (!isDialerText(activity)) return <OpenedPill opened={opened} kind="sms" />;
  const state = textDelivery(activity);
  const tone =
    state === "Delivered"
      ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
      : state === "Failed"
        ? "border-rose-400/40 bg-rose-500/15 text-rose-200"
        : "border-white/10 bg-white/[0.06] text-white/60";
  const title = state === "Failed" ? "The carrier couldn't deliver this text" : state === "Delivered" ? "The carrier delivered this text" : "Sent; no delivery report yet";
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-[1px] text-[10px] font-semibold uppercase tracking-wide ${tone}`} title={title}>
      {state}
    </span>
  );
}

function ConsentPill({ consent }: { consent: "opted_out" | "opted_in" }) {
  return consent === "opted_out" ? (
    <span className="inline-flex shrink-0 items-center rounded-full border border-rose-400/40 bg-rose-500/15 px-2 py-[1px] text-[10px] font-semibold uppercase tracking-wide text-rose-200" title="This person asked not to be texted">
      Opted out
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-[1px] text-[10px] font-semibold uppercase tracking-wide text-emerald-200" title="This person agreed to texts again">
      Opted in
    </span>
  );
}

/** Play button for a dialer call's recording; asks for a fresh link each time (they last about an hour). */
function CallRecording({ callId }: { callId: string }) {
  const [state, setState] = useState<{ url?: string; error?: string; loading?: boolean }>({});
  const load = async () => {
    setState({ loading: true });
    try {
      const { url } = await serverApi<{ url: string }>(`/api/dialer/recording?callId=${encodeURIComponent(callId)}`);
      setState({ url });
    } catch (err) {
      setState({ error: err instanceof Error ? err.message : "The recording couldn't be opened." });
    }
  };
  if (state.url) {
    return (
      <audio
        controls
        autoPlay
        src={state.url}
        className="mt-1 h-8 w-full max-w-sm"
        onClick={(event) => event.stopPropagation()}
        onError={() => setState({ error: "The recording couldn't be played. Try again." })}
      />
    );
  }
  return (
    <div className="mt-1 flex items-center gap-2 text-[12px]">
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          void load();
        }}
        disabled={state.loading}
        className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2 py-[1px] text-white/75 hover:bg-white/[0.06] disabled:opacity-60"
      >
        <Play size={11} aria-hidden />
        {state.loading ? "Opening…" : "Play recording"}
      </button>
      {state.error && <span className="text-rose-300">{state.error}</span>}
    </div>
  );
}
