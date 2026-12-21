import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { ChevronDown, CircleSlash, Mail, MessageCircle, Phone, UserPlus } from "lucide-react";
import { AddReferralModal } from "./AddReferralModal";
import { useLockAwareNavigate } from "../lib/navigationLock";
import { localTimeString, tzForPhone } from "../lib/leadTz";
import { SET_CONFIRMATION_STATUSES, type SetConfirmationStatus } from "../types";
import {
  findView,
  getList,
  latestByLead,
  leadIsUnconfirmedSet,
  primaryOpp,
  URGENT_WARNING_MS,
  URGENT_WINDOW_MS,
} from "../lib/views";
import { formatRowWhen } from "../lib/format";
import { LEAD_STATUSES, type Activity, type Lead } from "../types";
import { useCrm } from "../state/CrmContext";
import { CURRENT_USER } from "../data/seed";
import { startSession } from "../lib/powerDialerStore";
import {
  dispositionLabel,
  findPostCallDisposition,
  POST_CALL_DISPOSITIONS,
  postCallSelectTextClass,
} from "../lib/dispositions";
import {
  bookingPillTone,
  bookingType,
  leadDetail,
  leadDetailPillTone,
  leadSource,
  leadSourcePillTone,
} from "../lib/labels";
import { Menu, MenuItem, OppChip, PageHeader, PILL_BASE, leadStatusClass, pillToneClass } from "./ui";

type SortKey = "name" | "status" | "owner" | "source" | "last" | "opp" | "created" | "demo" | "channel" | "age";

function kindLabel(activity: Activity): string {
  if (activity.kind === "sms") return "SMS";
  if (activity.kind === "email") return "Email";
  if (activity.kind === "call") return "Call";
  if (activity.kind === "task") return "Task";
  if (activity.kind === "note") return "Note";
  if (activity.kind === "meeting") return "Meeting";
  return "Status";
}

export function LeadList({ listKey }: { listKey?: string }) {
  const { viewId } = useParams();
  const navigate = useLockAwareNavigate();
  const { state, flash, confirmSet, applyPostCallDisposition } = useCrm();
  const me = state.session.signedInAs ?? CURRENT_USER;
  const view = viewId ? findView(viewId) : undefined;
  const key = listKey ?? (viewId ? `view:${viewId}` : "leads");
  const isInbox = key === "inbox";
  const isRga = viewId?.startsWith("rga-");
  const isResourceOptIn = viewId === "opt-in-leads";
  const isReferralList = viewId === "rga-referrals";
  const isNurture = viewId === "my-callback-nurture" || viewId === "shared-nurture";
  const isUrgent = viewId === "urgent-dials-3m";
  // Today's Sets, Unconfirmed, and My Future Sets all share the 6-column
  // scheduler layout Raff asked for on 17 Dec: Time, Booking Type, Closer,
  // Source, Confirmed / Unconfirmed, Post-Call Disposition.
  const isTodaysSets =
    viewId === "todays-sets" ||
    viewId === "unconfirmed-sets" ||
    viewId === "my-future-sets";
  const isTzRelevant = viewId === "tz-relevant";
  // Keep tz-relevant ticking so the Local Time column stays current.
  const [, setTzTick] = useState(0);
  useEffect(() => {
    if (!isTzRelevant) return;
    const t = window.setInterval(() => setTzTick((v) => (v + 1) % 1000), 30_000);
    return () => window.clearInterval(t);
  }, [isTzRelevant]);
  const hideOwner =
    viewId === "urgent-dials-3m" || viewId === "speed-to-lead-all" || viewId === "opt-in-leads";

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [phoneMenu, setPhoneMenu] = useState(false);
  const [referralFrom, setReferralFrom] = useState<{ id: string; name: string } | null>(null);

  const defaultSort: { key: SortKey; dir: "asc" | "desc" } = view
    ? {
        key: (isUrgent ? "age" : (view.sortBy as SortKey)) ?? "last",
        dir: view.sortDir ?? "desc",
      }
    : { key: "last", dir: "desc" };
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>(defaultSort);
  // Reset the sort when the user clicks into a different view.
  useEffect(() => {
    setSort(defaultSort);
    setSelected(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewId, key]);

  // Tick every second so the Urgent list stays live and its age columns update.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!isUrgent) return;
    const t = window.setInterval(() => setTick((v) => (v + 1) % 1000), 1000);
    return () => window.clearInterval(t);
  }, [isUrgent]);

  const latest = useMemo(() => latestByLead(state.activities), [state.activities]);

  if (viewId && !view) {
    return <div className="p-8 text-slate-600">That smart view isn't in the example data.</div>;
  }

  const list = getList(key, state, undefined, me);
  const isFutureSets = viewId === "my-future-sets";
  const rows = [...list.leads].sort((a, b) => {
    if (isTodaysSets && sort.key === "demo") {
      const ao = isFutureSets
        ? futureSetOpp(a.id, state.opportunities)
        : todaysSetOpp(a.id, state.opportunities);
      const bo = isFutureSets
        ? futureSetOpp(b.id, state.opportunities)
        : todaysSetOpp(b.id, state.opportunities);
      const at = ao ? new Date(ao.demoAt).getTime() : 0;
      const bt = bo ? new Date(bo.demoAt).getTime() : 0;
      return (at - bt) * (sort.dir === "asc" ? 1 : -1);
    }
    return compare(a, b, sort, latest, state.opportunities);
  });

  function toggle(next: SortKey) {
    setSort((current) => (current.key === next ? { key: next, dir: current.dir === "asc" ? "desc" : "asc" } : { key: next, dir: next === "name" ? "asc" : "desc" }));
  }

  function toggleRow(leadId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => {
      if (prev.size === rows.length) return new Set();
      return new Set(rows.map((r) => r.id));
    });
  }

  function startPowerDialer(mode: "all" | "selected") {
    // "Start Dialling" dials the list sequentially in its current sort order.
    // "Start from selected" starts at the first selected row and goes down.
    if (rows.length === 0) {
      flash("No leads in this list");
      return;
    }
    let startIndex = 0;
    if (mode === "selected") {
      const idx = rows.findIndex((r) => selected.has(r.id));
      if (idx < 0) {
        flash("Select a row to start from first");
        return;
      }
      startIndex = idx;
    }
    const leadIds = rows.map((r) => r.id);
    const sessionId = startSession({
      listTitle: list.title,
      listKey: key,
      leadIds,
      startIndex,
    });
    const firstId = leadIds[startIndex];
    if (sessionId && firstId) {
      navigate(`/leads/${firstId}?list=${key}&session=${sessionId}`);
    }
  }

  function startSingleLeadDialer(leadId: string) {
    const sessionId = startSession({
      listTitle: list.title,
      listKey: key,
      leadIds: [leadId],
      startIndex: 0,
    });
    if (sessionId) {
      navigate(`/leads/${leadId}?list=${key}&session=${sessionId}`);
    }
  }

  const dialerButton = (
    <Menu
      open={phoneMenu}
      onClose={() => setPhoneMenu(false)}
      menuClassName="left-0 top-full mt-1 w-60"
      menu={
        <>
          <MenuItem onClick={() => { setPhoneMenu(false); startPowerDialer("all"); }}>
            <div className="flex flex-col text-left">
              <span className="font-medium">Start Dialling · all leads</span>
              <span className="text-[11px] text-slate-500">Call every lead in this list in order</span>
            </div>
          </MenuItem>
          <MenuItem onClick={() => { setPhoneMenu(false); startPowerDialer("selected"); }}>
            <div className="flex flex-col text-left">
              <span className="font-medium">Start from selected</span>
              <span className="text-[11px] text-slate-500">
                {selected.size === 0 ? "No rows selected" : `${selected.size} selected`}
              </span>
            </div>
          </MenuItem>
        </>
      }
    >
      <span className="relative inline-flex h-9 overflow-hidden rounded-lg border border-emerald-400/40 bg-emerald-500/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md">
        <button
          type="button"
          onClick={() => startPowerDialer("all")}
          aria-label="Start Dialling"
          className="flex h-9 items-center gap-1.5 px-3 text-[13px] font-semibold text-emerald-50 hover:bg-emerald-500/30"
        >
          <Phone size={14} className="shrink-0" />
          <span>Start Dialling</span>
        </button>
        <span className="w-px bg-emerald-400/40" aria-hidden />
        <button
          type="button"
          onClick={() => setPhoneMenu((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={phoneMenu}
          aria-label="Dialling options"
          className="flex h-9 items-center px-1.5 text-emerald-100/85 hover:bg-emerald-500/30 hover:text-white"
        >
          <ChevronDown size={14} />
        </button>
      </span>
    </Menu>
  );

  const emailButton = (
    <button
      type="button"
      onClick={() => flash("Bulk email composer isn't wired in this build")}
      aria-label="Email list"
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/80 hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
    >
      <Mail size={15} />
    </button>
  );

  const meta = String(list.leads.length);

  return (
    <div className="flex h-full flex-col bg-black">
      <PageHeader title={list.title} meta={meta} dot={view?.dot} leftSlot={dialerButton} rightSlot={emailButton} />
      {isUrgent && (
        <div className="flex shrink-0 items-center gap-2 border-b border-red-500/20 bg-red-500/10 px-6 py-2 text-[12px] text-red-200">
          <span className="font-semibold uppercase tracking-wide">Urgent</span>
          <span className="text-red-200/80">
            Dial leads within 3 minutes or the lead will drop away!
          </span>
        </div>
      )}
      <div className="thin-scroll min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#1c1c1e] text-[11px] font-semibold uppercase tracking-wide text-white/45">
            <tr>
              <th className="w-10 px-4 py-2">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={rows.length > 0 && selected.size === rows.length}
                  onChange={toggleAll}
                  onClick={(e) => e.stopPropagation()}
                  className="h-3.5 w-3.5 cursor-pointer accent-sky-500"
                />
              </th>
              {isTodaysSets ? (
                <>
                  <Th label="Name" onClick={() => toggle("name")} />
                  <Th label="Time (EST)" onClick={() => toggle("demo")} />
                  <th className="px-4 py-2 font-semibold uppercase tracking-wide">Booking Type</th>
                  <th className="px-4 py-2 font-semibold uppercase tracking-wide">Closer</th>
                  <Th label="Source" onClick={() => toggle("source")} />
                  <th className="px-4 py-2 font-semibold uppercase tracking-wide">Detail</th>
                  <th className="px-4 py-2 font-semibold uppercase tracking-wide">Confirmed / Unconfirmed</th>
                  {/* Post-Call Disposition is not shown on the Unconfirmed
                      list (Raff, Dec 2026) — an unconfirmed upcoming call
                      has no post-call outcome yet. It's still on Today's
                      Sets and My Future Sets where closers log the result. */}
                  {viewId !== "unconfirmed-sets" && (
                    <th className="px-4 py-2 font-semibold uppercase tracking-wide">Post-Call Disposition</th>
                  )}
                </>
              ) : (
                <>
                  <Th label="Name" onClick={() => toggle("name")} />
                  {isUrgent ? (
                    <>
                      <Th label="Countdown" onClick={() => toggle("age")} />
                      <th className="px-4 py-2 font-semibold uppercase tracking-wide">Type</th>
                      <Th label="Source" onClick={() => toggle("source")} />
                      <th className="px-4 py-2 font-semibold uppercase tracking-wide">Detail</th>
                    </>
                  ) : (
                    <>
                      {isInbox ? (
                        <Th label="Channel" onClick={() => toggle("channel")} />
                      ) : (
                        <Th label="Status" onClick={() => toggle("status")} />
                      )}
                      {!hideOwner && <Th label="Owner" onClick={() => toggle("owner")} />}
                      <Th label="Source" onClick={() => toggle("source")} />
                      <th className="px-4 py-2 font-semibold uppercase tracking-wide">Detail</th>
                      {isResourceOptIn && (
                        <th className="px-4 py-2 font-semibold uppercase tracking-wide">Resource Opted-In</th>
                      )}
                      {isTzRelevant && <th className="px-4 py-2 font-semibold uppercase tracking-wide">Local Time</th>}
                      {isRga && <Th label="Closer" onClick={() => toggle("owner")} />}
                      {isRga && <Th label="Program" onClick={() => toggle("name")} />}
                      {isRga && <Th label="Next call" onClick={() => toggle("name")} />}
                      {isReferralList && (
                        <>
                          <th className="px-4 py-2 font-semibold uppercase tracking-wide">Referrals</th>
                          <th className="px-4 py-2 font-semibold uppercase tracking-wide">Add Referral</th>
                        </>
                      )}
                      {isNurture && <Th label="Tagged" onClick={() => toggle("last")} />}
                      <Th label="Last activity" onClick={() => toggle("last")} />
                      <Th label="Opp status" onClick={() => toggle("opp")} />
                    </>
                  )}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((lead) => {
              const last = latest.get(lead.id);
              const opp = primaryOpp(lead.id, state.opportunities);
              const inboundLast = isInbox
                ? state.activities
                    .filter((a) => a.leadId === lead.id && (a.kind === "sms" || a.kind === "email") && a.direction === "inbound")
                    .sort((a, b) => +new Date(b.at) - +new Date(a.at))[0]
                : null;
              return (
                <tr
                  key={lead.id}
                  className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                  onClick={() => navigate(`/leads/${lead.id}?list=${key}`)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") navigate(`/leads/${lead.id}?list=${key}`);
                  }}
                  tabIndex={0}
                >
                  <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${lead.name}`}
                      checked={selected.has(lead.id)}
                      onChange={() => toggleRow(lead.id)}
                      className="h-3.5 w-3.5 cursor-pointer accent-sky-500"
                    />
                  </td>
                  {isTodaysSets ? (
                    <TodaysSetsRow
                      lead={lead}
                      opp={
                        (isFutureSets
                          ? futureSetOpp(lead.id, state.opportunities)
                          : todaysSetOpp(lead.id, state.opportunities)) ??
                        primaryOpp(lead.id, state.opportunities)
                      }
                      onDispositionChange={(oppId, id) =>
                        applyPostCallDisposition(
                          { leadId: lead.id, oppId },
                          id || null,
                        )
                      }
                      onCall={() => startSingleLeadDialer(lead.id)}
                      onConfirm={confirmSet}
                      allowEditConfirmation={isTodaysSets}
                      showDispositionCell={viewId !== "unconfirmed-sets"}
                    />
                  ) : (
                    <>
                  <td className="px-4 py-2.5 font-medium text-slate-900">
                    <span className="flex items-center gap-2">
                      <span>{lead.name}</span>
                      <InlineCallButton
                        leadName={lead.name}
                        onCall={() => startSingleLeadDialer(lead.id)}
                      />
                      {lead.dnc && (
                        <span
                          title="Do Not Call"
                          className="inline-flex items-center rounded border border-red-200 bg-red-50 px-1 py-[1px] text-[9px] font-bold uppercase tracking-wide text-red-700"
                        >
                          <CircleSlash size={10} className="mr-0.5" />
                          DNC
                        </span>
                      )}
                    </span>
                  </td>
                  {isUrgent ? (
                    <>
                      <td className="px-4 py-2.5">
                        <UrgentCountdown lead={lead} state={state} />
                      </td>
                      <td className="px-4 py-2.5">
                        <UrgentTypePill lead={lead} state={state} />
                      </td>
                      <td className="px-4 py-2.5">
                        <SourcePill lead={lead} />
                      </td>
                      <td className="px-4 py-2.5">
                        <DetailPill lead={lead} />
                      </td>
                    </>
                  ) : (
                    <>
                      {isInbox ? (
                        <td className="px-4 py-2.5">
                          {leadIsUnconfirmedSet(state, lead.id) ? (
                            <span className={`${PILL_BASE} ${pillToneClass("amber")} inline-flex items-center gap-1`} title="Unconfirmed demo — confirm from the Unconfirmed list">
                              Needs Confirming
                            </span>
                          ) : (
                            <ChannelBadge kind={inboundLast?.kind ?? "email"} />
                          )}
                        </td>
                      ) : (
                        <td className="px-4 py-2.5">
                          <span className={`${PILL_BASE} ${leadStatusClass(lead.status)}`}>{lead.status}</span>
                        </td>
                      )}
                      {!hideOwner && <td className="px-4 py-2.5 text-slate-700">{lead.owner}</td>}
                      {/* Dec 2026 (Raff): every smart list now shows Source +
                          Detail side-by-side. On the Resource Opt-Ins list
                          the old Resource Opted-In pill still follows the
                          pair since that column names the specific resource
                          downloaded (Chadmaxing / Backend / Offer). */}
                      <td className="px-4 py-2.5">
                        <SourcePill lead={lead} />
                      </td>
                      <td className="px-4 py-2.5">
                        <DetailPill lead={lead} />
                      </td>
                      {isResourceOptIn && (
                        <td className="px-4 py-2.5">
                          <span className={`${PILL_BASE} ${pillToneClass(resourceOptInTone(lead))}`}>
                            {resourceOptInLabel(lead)}
                          </span>
                        </td>
                      )}
                      {isTzRelevant && (
                        <td className="px-4 py-2.5 tabular-nums text-slate-200">
                          {localTimeString(tzForPhone(state.contacts.find((c) => c.leadId === lead.id)?.phone))}
                        </td>
                      )}
                      {isRga && <td className="px-4 py-2.5 text-slate-700">{lead.closer || "—"}</td>}
                      {isRga && <td className="px-4 py-2.5 text-slate-500">{lead.program ?? "—"}</td>}
                      {isRga && <td className="px-4 py-2.5 text-slate-500">{lead.rgaCallType ?? "—"}</td>}
                      {isReferralList && (
                        <>
                          <td className="px-4 py-2.5 text-slate-300">
                            {state.leads.filter((l) => l.referrerLeadId === lead.id).length || "—"}
                          </td>
                          <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setReferralFrom({ id: lead.id, name: lead.name })}
                              className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11.5px] font-medium text-emerald-100 hover:bg-emerald-500/25"
                              title="Add a referral from this signed client — $2,000 offer"
                            >
                              <UserPlus size={12} /> Add Referral
                            </button>
                          </td>
                        </>
                      )}
                      {isNurture && (
                        <td className="px-4 py-2.5 text-slate-500">
                          {lead.nurtureTaggedAt ? formatRowWhen(lead.nurtureTaggedAt) : "—"}
                        </td>
                      )}
                      <td className="px-4 py-2.5 text-slate-500">{last ? `${kindLabel(last)} · ${formatRowWhen(last.at)}` : "—"}</td>
                      <td className="px-4 py-2.5">{opp ? <OppChip status={opp.status} /> : <span className="text-slate-400">—</span>}</td>
                    </>
                  )}
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="px-6 py-10 text-slate-500">No leads in this view.</p>}
      </div>
      {referralFrom && (
        <AddReferralModal
          fromLeadId={referralFrom.id}
          fromLeadName={referralFrom.name}
          onClose={() => setReferralFrom(null)}
          onCreated={(leadId) => navigate(`/leads/${leadId}?list=leads`)}
        />
      )}
    </div>
  );
}

/**
 * Bare 15px emerald phone icon placed right after the lead name in smart-list
 * Name cells. Replaces the old right-hand teal-circle call column — Raff
 * wanted the dial button one click from where the eye already is.
 */
function InlineCallButton({ leadName, onCall }: { leadName: string; onCall: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onCall();
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      aria-label={`Call ${leadName}`}
      title="Call"
      className="ml-1 inline-flex cursor-pointer items-center justify-center p-0.5 transition-transform duration-[120ms] ease-out hover:scale-[1.15]"
      style={{
        color: hover ? "#6EE7B7" : "#34D399",
        filter: hover ? "drop-shadow(0 0 6px rgba(52,211,153,0.8))" : undefined,
      }}
    >
      <Phone size={15} strokeWidth={2.25} aria-hidden />
    </button>
  );
}

function Th({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <th className="px-4 py-2 font-semibold">
      <button type="button" onClick={onClick} className="uppercase tracking-wide hover:text-slate-800">
        {label}
      </button>
    </th>
  );
}

function urgentRemainingMs(
  lead: Lead,
  state: ReturnType<typeof useCrm>["state"],
  nowMs = Date.now(),
): number {
  // Countdown of time left before the lead drops out of the urgent list.
  // For callbacks, count down to the task's dueAt. For fresh leads, count down
  // from the 3-min window.
  const task = state.tasks.find(
    (t) =>
      t.leadId === lead.id &&
      !t.completed &&
      /callback/i.test(t.text) &&
      new Date(t.dueAt).getTime() - nowMs <= URGENT_WINDOW_MS &&
      new Date(t.dueAt).getTime() - nowMs >= -5_000,
  );
  const createdRemaining = Math.max(
    0,
    URGENT_WINDOW_MS - (nowMs - new Date(lead.createdAt).getTime()),
  );
  if (task) {
    const taskRemaining = Math.max(0, new Date(task.dueAt).getTime() - nowMs);
    // If both branches are active (fresh lead AND callback), show whichever
    // expires first so the pill reflects the next action.
    return Math.min(createdRemaining, taskRemaining);
  }
  return createdRemaining;
}

type TypeTone = "offer" | "resource" | "webinar" | "directBooking" | "paid" | "organic" | "callback";

// Every lead-type pill routes through pillToneClass so it matches the
// one pastel style used for status / booking pills across the app.
function typeToneClass(tone: TypeTone): string {
  switch (tone) {
    case "offer":
      return pillToneClass("amber");
    case "resource":
      return pillToneClass("emerald");
    case "webinar":
      return pillToneClass("violet");
    case "directBooking":
      return pillToneClass("sky");
    case "paid":
      return pillToneClass("sky");
    case "organic":
      return pillToneClass("slate");
    case "callback":
      return pillToneClass("slateStrong");
  }
}

function shortSource(lead: Lead): string {
  switch (lead.source) {
    case "facebook":
      return "FB Ads";
    case "instagram":
      return "IG Ads";
    case "youtube":
      return "YT Ads";
    case "organic":
      return "Organic";
    case "referral":
      return "Referral";
    case "linkedin":
      return "LI";
    case "twitter":
      return "X";
    case "dmSetter":
      return "DM";
  }
}

function shortProgram(program: string | undefined): string {
  if (!program) return "";
  if (program === "7FRT Lifetime") return "7FRT";
  if (program === "License & Scale") return "L&S";
  if (program === "Launch & Land") return "L&L";
  if (program === "BizOps Install") return "BizOps";
  return program;
}

function urgentType(lead: Lead, state: ReturnType<typeof useCrm>["state"]): { label: string; tone: TypeTone } {
  const nowMs = Date.now();
  const callback = state.tasks.find(
    (t) =>
      t.leadId === lead.id &&
      !t.completed &&
      /callback/i.test(t.text) &&
      new Date(t.dueAt).getTime() - nowMs <= URGENT_WINDOW_MS &&
      new Date(t.dueAt).getTime() - nowMs >= -5_000,
  );
  if (callback) return { label: "Callback", tone: "callback" };

  const directOpp = state.opportunities.find((o) => o.leadId === lead.id && o.bookedVia === "direct");
  if (directOpp) {
    if (lead.funnelType === "webinar") return { label: "Webinar Direct Booking", tone: "webinar" };
    return { label: "Direct Booking", tone: "directBooking" };
  }

  if (lead.leadMagnet) {
    if (lead.funnelType === "resource") return { label: "Opt-In Resource", tone: "resource" };
    return { label: "Opt-In Offer", tone: "offer" };
  }

  if (lead.channel === "paid") {
    const src = shortSource(lead);
    const prog = shortProgram(lead.program);
    return { label: prog ? `${src} ${prog}` : src, tone: "paid" };
  }

  return { label: "Organic Lead", tone: "organic" };
}

function UrgentTypePill({ lead, state }: { lead: Lead; state: ReturnType<typeof useCrm>["state"] }) {
  const { label, tone } = urgentType(lead, state);
  return <span className={`${PILL_BASE} ${typeToneClass(tone)}`}>{label}</span>;
}

function UrgentCountdown({ lead, state }: { lead: Lead; state: ReturnType<typeof useCrm>["state"] }) {
  const remainingMs = urgentRemainingMs(lead, state);
  const danger = remainingMs <= URGENT_WARNING_MS;
  const mins = Math.floor(remainingMs / 60_000);
  const secs = Math.floor((remainingMs % 60_000) / 1000);
  const label = `${mins}:${String(secs).padStart(2, "0")}`;
  // iOS-style timer pill Raff asked for on 17 Dec: bigger numbers, dark glass
  // pane, red pulse ring in the last 30s so the setter notices without looking.
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[13px] font-bold tabular-nums ${
        danger
          ? "urgent-pulse-ring border-red-400/70 bg-red-500/20 text-red-100"
          : "border-amber-300/50 bg-amber-500/15 text-amber-100"
      }`}
      title={danger ? `${label} left — about to drop` : `${label} left of 3:00`}
    >
      <span
        className={`h-2 w-2 rounded-full ${
          danger ? "bg-red-400 animate-pulse" : "bg-amber-400"
        }`}
      />
      <span className="leading-none">{label}</span>
      <span className="text-[10px] font-semibold uppercase tracking-wider opacity-70">
        {danger ? "Final" : "Left"}
      </span>
    </span>
  );
}

function compare(
  a: Lead,
  b: Lead,
  sort: { key: SortKey; dir: "asc" | "desc" },
  latest: Map<string, Activity>,
  opportunities: ReturnType<typeof useCrm>["state"]["opportunities"],
): number {
  const dir = sort.dir === "asc" ? 1 : -1;
  if (sort.key === "name") return a.name.localeCompare(b.name) * dir;
  if (sort.key === "owner") return a.owner.localeCompare(b.owner) * dir;
  if (sort.key === "source") return a.source.localeCompare(b.source) * dir;
  if (sort.key === "status" || sort.key === "channel") return (LEAD_STATUSES.indexOf(a.status) - LEAD_STATUSES.indexOf(b.status)) * dir;
  if (sort.key === "created" || sort.key === "age") {
    return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
  }
  if (sort.key === "demo") {
    const ad = primaryOpp(a.id, opportunities)?.demoAt;
    const bd = primaryOpp(b.id, opportunities)?.demoAt;
    const at = ad ? new Date(ad).getTime() : 0;
    const bt = bd ? new Date(bd).getTime() : 0;
    return (at - bt) * dir;
  }
  if (sort.key === "opp") {
    const as = primaryOpp(a.id, opportunities)?.status ?? "";
    const bs = primaryOpp(b.id, opportunities)?.status ?? "";
    return as.localeCompare(bs) * dir;
  }
  const at = latest.get(a.id) ? new Date(latest.get(a.id)!.at).getTime() : 0;
  const bt = latest.get(b.id) ? new Date(latest.get(b.id)!.at).getTime() : 0;
  return (at - bt) * dir;
}

function sameEtDay(iso: string, now = new Date()): boolean {
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York",
      year: "numeric", month: "2-digit", day: "2-digit",
    }).format(d);
  return fmt(new Date(iso)) === fmt(now);
}

function todaysSetOpp(
  leadId: string,
  opportunities: ReturnType<typeof useCrm>["state"]["opportunities"],
) {
  const now = new Date();
  return opportunities
    .filter((o) => o.leadId === leadId && sameEtDay(o.setAt, now))
    .sort((a, b) => +new Date(b.setAt) - +new Date(a.setAt))[0];
}

/** My Future Sets row helper: the next upcoming Demo Booked opportunity
 *  on this lead. Mirrors `todaysSetOpp` but keyed on demoAt in the future. */
function futureSetOpp(
  leadId: string,
  opportunities: ReturnType<typeof useCrm>["state"]["opportunities"],
) {
  const nowMs = Date.now();
  return opportunities
    .filter(
      (o) =>
        o.leadId === leadId &&
        o.status === "Demo Booked" &&
        new Date(o.demoAt).getTime() > nowMs,
    )
    .sort((a, b) => +new Date(a.demoAt) - +new Date(b.demoAt))[0];
}

function formatEtTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

/**
 * Dec 2026 (Raff): Source + Detail pair shown side-by-side in every smart
 * list. `SourcePill` is the top-level acquisition channel (Facebook Ads,
 * YouTube Organic, Instagram Organic, Referral, Outbound DM, Cold Outbound,
 * Google Ads); `DetailPill` is the specific funnel / entry point / asset
 * (Typeform, Typeform Drop-Off, Webinar Funnel, 7 FRT Funnel, Offer Opt-In,
 * Resource Opt-In, Direct Booking, VSL Funnel, Client Referral, DM Outreach).
 * Both resolve via the central helpers in `src/lib/labels.ts`.
 */
function SourcePill({ lead }: { lead: Lead }) {
  const label = leadSource(lead);
  return (
    <span className={`${PILL_BASE} ${pillToneClass(leadSourcePillTone(label))} whitespace-nowrap`}>
      {label}
    </span>
  );
}

function DetailPill({ lead }: { lead: Lead }) {
  const label = leadDetail(lead);
  return (
    <span className={`${PILL_BASE} ${pillToneClass(leadDetailPillTone(label))} whitespace-nowrap`}>
      {label}
    </span>
  );
}

// Walkthrough-spec values for Resource Opt-Ins: Chadmaxing / Backend / Offer.
// Chadmaxing is Raff's lead-magnet funnel; Backend is a long-form resource;
// Offer is a tripwire. Mapped deterministically from the lead's funnelType
// so the same lead always shows the same tag.
function resourceOptInLabel(lead: Lead): "Chadmaxing" | "Backend" | "Offer" {
  if (lead.funnelType === "offer") return "Offer";
  if (lead.funnelType === "resource") return "Backend";
  const h = lead.id.charCodeAt(lead.id.length - 1) % 3;
  return (["Chadmaxing", "Backend", "Offer"] as const)[h] ?? "Chadmaxing";
}

function resourceOptInTone(lead: Lead): "sky" | "emerald" | "violet" {
  switch (resourceOptInLabel(lead)) {
    case "Chadmaxing":
      return "sky";
    case "Backend":
      return "emerald";
    case "Offer":
      return "violet";
  }
}

function TodaysSetsRow({
  lead,
  opp,
  onDispositionChange,
  onCall,
  onConfirm,
  allowEditConfirmation,
  showDispositionCell,
}: {
  lead: Lead;
  opp: ReturnType<typeof primaryOpp>;
  onDispositionChange: (oppId: string, dispositionId: string) => void;
  onCall: () => void;
  onConfirm: (oppId: string, status?: SetConfirmationStatus) => void;
  allowEditConfirmation: boolean;
  showDispositionCell: boolean;
}) {
  const status: SetConfirmationStatus = opp?.confirmationStatus ?? (opp?.confirmed === false ? "Unconfirmed" : "Confirmed");
  const confirmed = status === "Confirmed";
  const confirmationTone = confirmationPillTone(status);
  const dispositionId = opp?.postCallDisposition ?? "";
  const dispositionTone = findPostCallDisposition(dispositionId)?.tone;
  return (
    <>
      <td className="px-4 py-2.5 font-medium text-slate-900">
        <span className="flex items-center gap-2">
          <span>{lead.name}</span>
          <InlineCallButton leadName={lead.name} onCall={onCall} />
          {lead.dnc && (
            <span
              title="Do Not Call"
              className="inline-flex items-center rounded border border-red-200 bg-red-50 px-1 py-[1px] text-[9px] font-bold uppercase tracking-wide text-red-700"
            >
              <CircleSlash size={10} className="mr-0.5" />
              DNC
            </span>
          )}
        </span>
      </td>
      <td className="px-4 py-2.5 tabular-nums text-slate-700">
        {opp ? formatEtTime(opp.demoAt) : "—"}
      </td>
      <td className="px-4 py-2.5">
        <span className={`${PILL_BASE} ${pillToneClass(bookingPillTone(bookingType(opp)))}`}>
          {bookingType(opp)}
        </span>
      </td>
      <td className="px-4 py-2.5 text-slate-700">{lead.closer || "—"}</td>
      <td className="px-4 py-2.5">
        <SourcePill lead={lead} />
      </td>
      <td className="px-4 py-2.5">
        <DetailPill lead={lead} />
      </td>
      {/* Confirmed / Unconfirmed sits BEFORE the Post-Call Disposition per
          Raff (17 Dec) so the setter confirms status first, then logs the
          outcome. Always editable — not just on the Unconfirmed list. */}
      <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
        {opp ? (
          <div className="flex items-center gap-2">
            {allowEditConfirmation && (
              <input
                type="checkbox"
                aria-label={`Confirm ${lead.name}`}
                checked={confirmed}
                disabled={confirmed}
                onChange={(e) => {
                  if (e.target.checked) onConfirm(opp.id, "Confirmed");
                }}
                className="h-4 w-4 cursor-pointer accent-emerald-500"
                title={confirmed ? "Already confirmed" : "Mark as Confirmed"}
              />
            )}
            <select
              value={status}
              onChange={(e) => onConfirm(opp.id, e.target.value as SetConfirmationStatus)}
              aria-label={`Confirmation status for ${lead.name}`}
              className={`${PILL_BASE} ${pillToneClass(confirmationTone)} cursor-pointer appearance-none pr-6 outline-none focus:ring-1 focus:ring-sky-400`}
            >
              {SET_CONFIRMATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span className="text-slate-400">—</span>
        )}
      </td>
      {showDispositionCell && (
        <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
          {opp ? (
            <select
              value={dispositionId}
              onChange={(e) => onDispositionChange(opp.id, e.target.value)}
              aria-label={`Post-Call Disposition for ${lead.name}`}
              className={`cursor-pointer rounded-md border px-2 py-1 text-[12px] font-medium outline-none focus:border-sky-400 ${
                dispositionId && dispositionTone
                  ? postCallSelectTextClass(dispositionTone)
                  : "border-slate-300 bg-slate-50 text-slate-600"
              }`}
              title={dispositionId ? dispositionLabel(dispositionId) : "Not dispositioned"}
            >
              <option value="">Not dispositioned</option>
              {POST_CALL_DISPOSITIONS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-slate-400">—</span>
          )}
        </td>
      )}
    </>
  );
}

function confirmationPillTone(status: SetConfirmationStatus): "emerald" | "rose" | "amber" {
  switch (status) {
    case "Confirmed":
      return "emerald";
    case "Unconfirmed":
      return "rose";
    case "Reschedule Requested":
      return "amber";
  }
}

function ChannelBadge({ kind }: { kind: "sms" | "email" | "call" | "task" | "note" | "meeting" | "status" }) {
  if (kind === "email") {
    return (
      <span
        aria-label="Email reply"
        title="Email reply"
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white"
        style={{
          background: "linear-gradient(135deg, #0a84ff 0%, #5ac8fa 100%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.3), 0 4px 10px -4px rgba(10,132,255,0.6)",
        }}
      >
        <Mail size={13} />
      </span>
    );
  }
  return (
    <span
      aria-label="Text reply"
      title="Text reply"
      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white"
      style={{
        background: "linear-gradient(135deg, #30d158 0%, #34c759 100%)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.3), 0 4px 10px -4px rgba(52,199,89,0.6)",
      }}
    >
      <MessageCircle size={13} />
    </span>
  );
}
