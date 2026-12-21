import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { ChevronDown, CircleSlash, Mail, MessageSquare, Phone, UserPlus } from "lucide-react";
import { AddReferralModal } from "./AddReferralModal";
import { useLockAwareNavigate } from "../lib/navigationLock";
import { localTimeString, tzForPhone } from "../lib/leadTz";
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
  bookingPillTone,
  bookingType,
  leadDetail,
  leadDetailPillTone,
  leadSource,
  leadSourcePillTone,
} from "../lib/labels";
import {
  closedDateFor,
  dispositionPillClass,
  dispositionText,
  formatClosedDate,
  formatDayAndTimeEst,
  formatTimeEst,
  latestDispositionFor,
  latestInboundChannel,
  timeOfBookingFor,
  tzOffsetLabel,
} from "../lib/listFormat";
import { Menu, MenuItem, OppChip, PageHeader, PILL_BASE, leadStatusClass, pillToneClass } from "./ui";

type SortKey =
  | "name"
  | "status"
  | "owner"
  | "source"
  | "last"
  | "opp"
  | "created"
  | "demo"
  | "channel"
  | "age"
  | "optin"
  | "booking"
  | "closed"
  | "countdown"
  | "disposition";

/**
 * Dec 2026 (Raff): declarative column config. Every smart list resolves to
 * an ordered array of `ColumnDef`s so the thead and tbody never drift out
 * of sync. Sorting is attached per-column via `sortKey`. The leading
 * Select checkbox and the inline-dial icon inside the Name cell stay the
 * same on every list and are rendered outside this config.
 */
interface ColumnCtx {
  lead: Lead;
  state: ReturnType<typeof useCrm>["state"];
  latest: Map<string, Activity>;
  now: Date;
}

interface ColumnDef {
  id: string;
  header: ReactNode;
  sortKey?: SortKey;
  /** Tailwind classes applied to the `<td>`. Headers inherit padding from the <th>. */
  cellClass?: string;
  renderCell: (ctx: ColumnCtx) => ReactNode;
}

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
  const { state, flash } = useCrm();
  const me = state.session.signedInAs ?? CURRENT_USER;
  const view = viewId ? findView(viewId) : undefined;
  const key = listKey ?? (viewId ? `view:${viewId}` : "leads");
  const isUrgent = viewId === "urgent-dials-3m";
  const isTzRelevant = viewId === "tz-relevant";

  // Keep tz-relevant ticking so the Local Time column stays current.
  const [, setTzTick] = useState(0);
  useEffect(() => {
    if (!isTzRelevant) return;
    const t = window.setInterval(() => setTzTick((v) => (v + 1) % 1000), 30_000);
    return () => window.clearInterval(t);
  }, [isTzRelevant]);

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [phoneMenu, setPhoneMenu] = useState(false);
  const [referralFrom, setReferralFrom] = useState<{ id: string; name: string } | null>(null);

  const defaultSort: { key: SortKey; dir: "asc" | "desc" } = view
    ? {
        key: (isUrgent ? "countdown" : (view.sortBy as SortKey)) ?? "last",
        dir: view.sortDir ?? "desc",
      }
    : { key: "last", dir: "desc" };
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>(defaultSort);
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
  const columns = columnsForView({
    viewId,
    listKey: key,
  });

  const rows = [...list.leads].sort((a, b) =>
    compareLeads(a, b, sort, latest, state.opportunities),
  );

  function toggle(next: SortKey) {
    setSort((current) =>
      current.key === next
        ? { key: next, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key: next, dir: next === "name" ? "asc" : "desc" },
    );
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
  const now = new Date();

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
              {columns.map((col) => (
                <th key={col.id} className="px-4 py-2 font-semibold uppercase tracking-wide">
                  {col.sortKey ? (
                    <button
                      type="button"
                      onClick={() => col.sortKey && toggle(col.sortKey)}
                      className="uppercase tracking-wide hover:text-white/80"
                    >
                      {col.header}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((lead) => {
              const ctx: ColumnCtx = { lead, state, latest, now };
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
                  {columns.map((col) => (
                    <td
                      key={col.id}
                      className={col.cellClass ?? "px-4 py-2.5"}
                      onClick={
                        col.id === "add-referral" || col.id === "disposition"
                          ? (e) => e.stopPropagation()
                          : undefined
                      }
                    >
                      {col.id === "name" ? (
                        <NameCell
                          lead={lead}
                          onCall={() => startSingleLeadDialer(lead.id)}
                        />
                      ) : col.id === "add-referral" ? (
                        <AddReferralCell
                          lead={lead}
                          onOpen={() => setReferralFrom({ id: lead.id, name: lead.name })}
                        />
                      ) : (
                        col.renderCell(ctx)
                      )}
                    </td>
                  ))}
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

// -------------------------------------------------------------------------
// Column definitions. Each `col*` helper returns a ColumnDef, so a view's
// column list is just a short `[nameCol(), timeOptInCol(), …]` composition.
// -------------------------------------------------------------------------

function colName(): ColumnDef {
  return {
    id: "name",
    header: "Name",
    sortKey: "name",
    cellClass: "px-4 py-2.5 font-medium text-slate-900",
    renderCell: () => null, // Rendered via <NameCell> special-case above.
  };
}

function colStatus(): ColumnDef {
  return {
    id: "status",
    header: "Status",
    sortKey: "status",
    renderCell: ({ lead }) => (
      <span className={`${PILL_BASE} ${leadStatusClass(lead.status)}`}>{lead.status}</span>
    ),
  };
}

function colOwner(): ColumnDef {
  return {
    id: "owner",
    header: "Owner",
    sortKey: "owner",
    cellClass: "px-4 py-2.5 text-slate-700",
    renderCell: ({ lead }) => <>{lead.owner}</>,
  };
}

function colSource(): ColumnDef {
  return {
    id: "source",
    header: "Source",
    sortKey: "source",
    renderCell: ({ lead }) => <SourcePill lead={lead} />,
  };
}

function colDetail(): ColumnDef {
  return {
    id: "detail",
    header: "Detail",
    renderCell: ({ lead }) => <DetailPill lead={lead} />,
  };
}

function colLastActivity(): ColumnDef {
  return {
    id: "last",
    header: "Last activity",
    sortKey: "last",
    cellClass: "px-4 py-2.5 text-slate-500",
    renderCell: ({ lead, latest }) => {
      const last = latest.get(lead.id);
      return <>{last ? `${kindLabel(last)} · ${formatRowWhen(last.at)}` : "—"}</>;
    },
  };
}

function colOppStatus(): ColumnDef {
  return {
    id: "opp",
    header: "Opp status",
    sortKey: "opp",
    renderCell: ({ lead, state }) => {
      const opp = primaryOpp(lead.id, state.opportunities);
      return opp ? <OppChip status={opp.status} /> : <span className="text-slate-400">—</span>;
    },
  };
}

function colTimeEst(mode: "todays" | "future"): ColumnDef {
  return {
    id: "time-est",
    header: "Time (EST)",
    sortKey: "demo",
    cellClass: "px-4 py-2.5 tabular-nums text-slate-700",
    renderCell: ({ lead, state }) => {
      const opp =
        mode === "future"
          ? futureSetOpp(lead.id, state.opportunities)
          : todaysSetOpp(lead.id, state.opportunities);
      return <>{opp ? formatTimeEst(opp.demoAt) : "—"}</>;
    },
  };
}

function colBookingType(): ColumnDef {
  return {
    id: "booking-type",
    header: "Booking Type",
    renderCell: ({ lead, state }) => {
      const opp = primaryOpp(lead.id, state.opportunities);
      const type = bookingType(opp);
      return (
        <span className={`${PILL_BASE} ${pillToneClass(bookingPillTone(type))}`}>{type}</span>
      );
    },
  };
}

function colCloser(): ColumnDef {
  return {
    id: "closer",
    header: "Closer",
    cellClass: "px-4 py-2.5 text-slate-700",
    renderCell: ({ lead }) => <>{lead.closer || "—"}</>,
  };
}

function colTimeOfOptIn(mode: "time" | "dayAndTime"): ColumnDef {
  return {
    id: "opt-in-time",
    header: "Time of Opt-In",
    sortKey: "optin",
    cellClass: "px-4 py-2.5 tabular-nums text-slate-200",
    renderCell: ({ lead, now }) => (
      <>
        {mode === "dayAndTime"
          ? formatDayAndTimeEst(lead.createdAt, now)
          : formatTimeEst(lead.createdAt)}
      </>
    ),
  };
}

function colCountdown(): ColumnDef {
  return {
    id: "countdown",
    header: "Countdown",
    sortKey: "countdown",
    renderCell: ({ lead, state }) => <UrgentCountdown lead={lead} state={state} />,
  };
}

function colTimeOfBooking(): ColumnDef {
  return {
    id: "booking-time",
    header: "Time of Booking",
    sortKey: "booking",
    cellClass: "px-4 py-2.5 tabular-nums text-slate-200",
    renderCell: ({ lead, state, now }) => {
      const at = timeOfBookingFor(lead.id, state.opportunities);
      return <>{at ? formatDayAndTimeEst(at, now) : "—"}</>;
    },
  };
}

function colClosedDate(): ColumnDef {
  return {
    id: "closed-date",
    header: "Closed Date",
    sortKey: "closed",
    cellClass: "px-4 py-2.5 tabular-nums text-slate-200",
    renderCell: ({ lead, state }) => {
      const at = closedDateFor(lead.id, state.opportunities);
      return <>{formatClosedDate(at)}</>;
    },
  };
}

function colTimeZone(): ColumnDef {
  return {
    id: "time-zone",
    header: "Time Zone",
    cellClass: "px-4 py-2.5 text-slate-300",
    renderCell: ({ lead, state }) => {
      const contact = state.contacts.find((c) => c.leadId === lead.id);
      return <>{tzOffsetLabel(contact?.phone)}</>;
    },
  };
}

function colLocalTime(): ColumnDef {
  return {
    id: "local-time",
    header: "Local Time",
    cellClass: "px-4 py-2.5 tabular-nums text-slate-200",
    renderCell: ({ lead, state }) => {
      const contact = state.contacts.find((c) => c.leadId === lead.id);
      return <>{localTimeString(tzForPhone(contact?.phone))}</>;
    },
  };
}

function colChannel(): ColumnDef {
  return {
    id: "channel",
    header: "Channel",
    sortKey: "channel",
    renderCell: ({ lead, state }) => {
      // For the main Inbox view, surface "Needs Confirming" when the lead
      // has an unconfirmed booked opportunity (preserves the Dec 2026
      // behaviour — Raff only wanted Channel added for Positive EM/TXT).
      if (leadIsUnconfirmedSet(state, lead.id)) {
        return (
          <span
            className={`${PILL_BASE} ${pillToneClass("amber")} inline-flex items-center gap-1`}
            title="Unconfirmed demo — confirm from the Unconfirmed list"
          >
            Needs Confirming
          </span>
        );
      }
      const channel = latestInboundChannel(lead.id, state);
      if (channel === "email") return <ChannelPill kind="email" />;
      if (channel === "sms") return <ChannelPill kind="sms" />;
      return <ChannelPill kind="sms" />;
    },
  };
}

function colDisposition(): ColumnDef {
  return {
    id: "disposition",
    header: "Disposition",
    sortKey: "disposition",
    renderCell: ({ lead, state }) => {
      const resolved = latestDispositionFor(lead, state.opportunities);
      return (
        <span className={`${PILL_BASE} whitespace-nowrap ${dispositionPillClass(resolved)}`}>
          {dispositionText(resolved, "Not Set")}
        </span>
      );
    },
  };
}

function colReferrals(): ColumnDef {
  return {
    id: "referrals",
    header: "Referrals",
    cellClass: "px-4 py-2.5 text-slate-300",
    renderCell: ({ lead, state }) => (
      <>{state.leads.filter((l) => l.referrerLeadId === lead.id).length || "—"}</>
    ),
  };
}

function colAddReferral(): ColumnDef {
  return {
    id: "add-referral",
    header: "Add Referral",
    renderCell: () => null, // Rendered via <AddReferralCell> special-case above.
  };
}

// -------------------------------------------------------------------------
// Per-view column lists. The rendering loop reads these directly, so
// headers and cells stay perfectly aligned.
// -------------------------------------------------------------------------

function columnsForView(args: { viewId: string | undefined; listKey: string }): ColumnDef[] {
  const { viewId, listKey } = args;

  // Three "sets" views share the simplified Dec 2026 layout — no more
  // Confirmed / Unconfirmed cell, no more Post-Call Disposition dropdown.
  if (viewId === "todays-sets" || viewId === "my-future-sets" || viewId === "unconfirmed-sets") {
    const mode = viewId === "my-future-sets" ? "future" : "todays";
    return [colName(), colTimeEst(mode), colBookingType(), colCloser(), colSource(), colDetail()];
  }

  if (viewId === "my-non-dispositioned") {
    return [colName(), colStatus(), colOwner(), colSource(), colDetail(), colDisposition()];
  }

  if (viewId === "urgent-dials-3m") {
    return [colName(), colCountdown(), colTimeOfOptIn("time"), colSource(), colDetail()];
  }

  if (viewId === "speed-to-lead-all") {
    return [colName(), colTimeOfOptIn("dayAndTime"), colSource(), colDetail(), colLastActivity()];
  }

  if (viewId === "opt-in-leads") {
    return [colName(), colSource(), colDetail(), colLastActivity()];
  }

  if (viewId === "direct-bookings-no-triage") {
    return [
      colName(),
      colCloser(),
      colTimeOfBooking(),
      colSource(),
      colDetail(),
      colLastActivity(),
    ];
  }

  if (viewId === "my-callback-nurture" || viewId === "shared-nurture") {
    return [colName(), colLastActivity(), colSource(), colDetail(), colDisposition()];
  }

  if (
    viewId === "webinar-direct-bookings" ||
    viewId === "webinar-nb" ||
    viewId === "webinar-optin-ns"
  ) {
    return [colName(), colSource(), colDetail(), colLastActivity()];
  }

  if (
    viewId === "organic-under-7" ||
    viewId === "paid-under-7" ||
    viewId === "organic-paid-7-30" ||
    viewId === "seven-frt-lifetime"
  ) {
    return [colName(), colSource(), colDetail(), colLastActivity()];
  }

  if (viewId === "tz-relevant") {
    return [colName(), colSource(), colDetail(), colTimeZone(), colLocalTime(), colLastActivity()];
  }

  if (viewId === "ns-ca-rs" || viewId === "show-no-close-14") {
    return [colName(), colSource(), colDetail(), colLastActivity()];
  }

  if (viewId === "positive-em-txt") {
    return [colName(), colChannel(), colSource(), colDetail(), colLastActivity()];
  }

  if (viewId === "rga-signed-clients") {
    return [colName(), colCloser(), colClosedDate(), colLastActivity()];
  }

  if (viewId === "rga-referrals") {
    return [
      colName(),
      colCloser(),
      colClosedDate(),
      colReferrals(),
      colAddReferral(),
      colLastActivity(),
    ];
  }

  // Inbox keeps the original channel + opp-status surface.
  if (listKey === "inbox") {
    return [colName(), colChannel(), colOwner(), colSource(), colDetail(), colLastActivity(), colOppStatus()];
  }

  // Default: the "All Leads" list — unchanged per Raff's spec.
  return [colName(), colStatus(), colOwner(), colSource(), colDetail(), colLastActivity(), colOppStatus()];
}

function compareLeads(
  a: Lead,
  b: Lead,
  sort: { key: SortKey; dir: "asc" | "desc" },
  latest: Map<string, Activity>,
  opportunities: ReturnType<typeof useCrm>["state"]["opportunities"],
): number {
  const dir = sort.dir === "asc" ? 1 : -1;
  if (sort.key === "name") return a.name.localeCompare(b.name) * dir;
  if (sort.key === "owner") return a.owner.localeCompare(b.owner) * dir;
  if (sort.key === "source") return leadSource(a).localeCompare(leadSource(b)) * dir;
  if (sort.key === "status") return (LEAD_STATUSES.indexOf(a.status) - LEAD_STATUSES.indexOf(b.status)) * dir;
  if (sort.key === "channel") {
    // Channel sort orders by lead status as a reasonable proxy for Inbox.
    return (LEAD_STATUSES.indexOf(a.status) - LEAD_STATUSES.indexOf(b.status)) * dir;
  }
  if (sort.key === "created" || sort.key === "age" || sort.key === "optin" || sort.key === "countdown") {
    return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
  }
  if (sort.key === "demo" || sort.key === "booking") {
    const ad = timeOfBookingFor(a.id, opportunities) ?? primaryOpp(a.id, opportunities)?.demoAt;
    const bd = timeOfBookingFor(b.id, opportunities) ?? primaryOpp(b.id, opportunities)?.demoAt;
    const at = ad ? new Date(ad).getTime() : 0;
    const bt = bd ? new Date(bd).getTime() : 0;
    return (at - bt) * dir;
  }
  if (sort.key === "closed") {
    const ad = closedDateFor(a.id, opportunities);
    const bd = closedDateFor(b.id, opportunities);
    const at = ad ? new Date(ad).getTime() : 0;
    const bt = bd ? new Date(bd).getTime() : 0;
    return (at - bt) * dir;
  }
  if (sort.key === "opp") {
    const as = primaryOpp(a.id, opportunities)?.status ?? "";
    const bs = primaryOpp(b.id, opportunities)?.status ?? "";
    return as.localeCompare(bs) * dir;
  }
  if (sort.key === "disposition") {
    const al = latestDispositionFor(a, opportunities)?.disposition.label ?? "";
    const bl = latestDispositionFor(b, opportunities)?.disposition.label ?? "";
    // "" sorts to the bottom (Not Set) regardless of direction.
    if (al === "" && bl === "") return 0;
    if (al === "") return 1;
    if (bl === "") return -1;
    return al.localeCompare(bl) * dir;
  }
  const at = latest.get(a.id) ? new Date(latest.get(a.id)!.at).getTime() : 0;
  const bt = latest.get(b.id) ? new Date(latest.get(b.id)!.at).getTime() : 0;
  return (at - bt) * dir;
}

// -------------------------------------------------------------------------
// Cell components
// -------------------------------------------------------------------------

function NameCell({ lead, onCall }: { lead: Lead; onCall: () => void }) {
  return (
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
  );
}

function AddReferralCell({ lead, onOpen }: { lead: Lead; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11.5px] font-medium text-emerald-100 hover:bg-emerald-500/25"
      title={`Add a referral from ${lead.name} — $2,000 offer`}
    >
      <UserPlus size={12} /> Add Referral
    </button>
  );
}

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

/**
 * Positive EM/TXT Channel pill: label on the LEFT, icon on the RIGHT, per
 * Raff's spec. Message uses MessageSquare (teal); Email uses Mail (sky).
 */
function ChannelPill({ kind }: { kind: "sms" | "email" }) {
  if (kind === "email") {
    return (
      <span
        className={`${PILL_BASE} ${pillToneClass("sky")} inline-flex items-center gap-1.5`}
        title="Latest reply came by email"
      >
        Email
        <Mail size={11} className="shrink-0" aria-hidden />
      </span>
    );
  }
  return (
    <span
      className={`${PILL_BASE} ${pillToneClass("emerald")} inline-flex items-center gap-1.5`}
      title="Latest reply came by text / SMS"
    >
      Message
      <MessageSquare size={11} className="shrink-0" aria-hidden />
    </span>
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

function urgentRemainingMs(
  lead: Lead,
  state: ReturnType<typeof useCrm>["state"],
  nowMs = Date.now(),
): number {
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
    return Math.min(createdRemaining, taskRemaining);
  }
  return createdRemaining;
}

function UrgentCountdown({ lead, state }: { lead: Lead; state: ReturnType<typeof useCrm>["state"] }) {
  const remainingMs = urgentRemainingMs(lead, state);
  const danger = remainingMs <= URGENT_WARNING_MS;
  const mins = Math.floor(remainingMs / 60_000);
  const secs = Math.floor((remainingMs % 60_000) / 1000);
  const label = `${mins}:${String(secs).padStart(2, "0")}`;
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
