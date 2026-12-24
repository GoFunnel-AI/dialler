import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { useTeam } from "../state/TeamContext";
import { withNames } from "../lib/team";
import {
  civilInET,
  firstName,
  partsET,
  shiftCivil,
  formatTime,
  formatDayYear,
  zonedETISO,
} from "../lib/format";
import {
  buildCalendarEvents,
  DAY_START_HOUR,
  daysOfWeek,
  EDGE_COLORS,
  EDGE_LEGEND,
  etDayLabel,
  etWeekRangeLabel,
  EVENT_KINDS,
  FILL_LEGEND,
  hoursInView,
  layoutDay,
  nowOffsetPct,
  sameCivilDay,
  startOfWeekET,
  eventsInWeek,
  matchesFilter,
  withGoogleCalls,
  type CalendarFilter,
  type CalEvent,
} from "../lib/calendar";
import { byId } from "../lib/byLead";
import { useGoogleCalls } from "../lib/googleCalls";
import { bookedViaLabel, bookingPillTone, bookingType } from "../lib/labels";
import { confirmationPatch } from "../lib/sets";
import { Avatar, OppChip, PageHeader, PILL_BASE, pillToneClass, useDismiss } from "./ui";

type Tab = "setter" | "closer" | "team" | "blocked";

// 17 Dec correction: tabs are Team / Setter / Closer / Blocked. The
// personal Calendly tab is gone, and the stand-alone Unbooked tab moves
// into Closer View as the Unbooked Direct panel above the grid.
function buildTabs(_meFirst: string): { id: Tab; label: string }[] {
  return [
    { id: "team", label: "Team View" },
    { id: "setter", label: "Setter View" },
    { id: "closer", label: "Closer View" },
    { id: "blocked", label: "Blocked View" },
  ];
}

const HOUR_PX = 56;
const TIME_COL_PX = 64;

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function hourLabel(h: number): string {
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

const ALL_SETTERS = "All Setters";
const ALL_CLOSERS = "All Closers";
const NO_FILTER: CalendarFilter = { edge: null, fill: null };

export function CalendarPage() {
  const { state, updateOpportunity, flash } = useCrm();
  const now = useNow();
  const team = useTeam();
  const meFirst = firstName(state.session.signedInAs ?? "");
  const TABS = useMemo(() => buildTabs(meFirst), [meFirst]);
  const [tab, setTab] = useState<Tab>("team");
  const [offsetWeeks, setOffsetWeeks] = useState(0);
  const [setterPick, setSetterPick] = useState<string>(ALL_SETTERS);
  const [closerPick, setCloserPick] = useState<string>(ALL_CLOSERS);
  const [selected, setSelected] = useState<CalEvent | null>(null);
  const [filter, setFilter] = useState<CalendarFilter>(NO_FILTER);

  const weekStart = useMemo(() => {
    const base = startOfWeekET(now);
    return shiftCivil(base.y, base.m, base.d, offsetWeeks * 7);
  }, [now, offsetWeeks]);

  const days = useMemo(() => daysOfWeek(weekStart), [weekStart]);

  const google = useGoogleCalls(zonedETISO(weekStart.y, weekStart.m, weekStart.d, 0, 0));
  const allEvents = useMemo(() => withGoogleCalls(buildCalendarEvents(state), google.calls), [state, google.calls]);
  // The pickers list the team's setters / closers, plus anyone else on a saved set.
  const setterOptions = useMemo(() => withNames(team.setters, allEvents.map((ev) => ev.setter)), [team.setters, allEvents]);
  const closerOptions = useMemo(() => withNames(team.closers, allEvents.map((ev) => ev.closer)), [team.closers, allEvents]);

  const todayCivil = civilInET(now);
  const isCivilToday = (c: { y: number; m: number; d: number }) =>
    c.y === todayCivil.y && c.m === todayCivil.m && c.d === todayCivil.d;

  /**
   * Filter the full event list to what the current tab + dropdown pick should show.
   * Each booking is stored ONCE (not mirrored per rep), so filter on closer / setter fields.
   * Team meetings carry an `attendees` group; a Setter view sees setter-wide meetings, etc.
   */
  const visibleEvents = useMemo(() => {
    const matchesBooking = (ev: CalEvent): boolean => {
      if (tab === "setter") {
        if (!ev.setter) return false;
        if (setterPick === ALL_SETTERS) return true;
        return ev.setter === setterPick;
      }
      if (tab === "closer") {
        if (!ev.closer) return false;
        if (closerPick === ALL_CLOSERS) return true;
        return ev.closer === closerPick;
      }
      return true;
    };
    const matchesMeeting = (ev: CalEvent): boolean => {
      if (tab === "setter") return ev.attendees === "all" || ev.attendees === "setters";
      if (tab === "closer") return ev.attendees === "all" || ev.attendees === "closers";
      return true;
    };
    // 17 Dec correction: blocks only appear in Blocked View. Every other
    // tab filters them out entirely so bookings and meetings stand alone.
    return eventsInWeek(allEvents, weekStart).filter((ev) => {
      const meta = EVENT_KINDS[ev.type];
      if (meta.family === "block") return tab === "blocked";
      if (tab === "blocked" || !matchesFilter(ev, filter)) return false;
      if (meta.family === "booking") return matchesBooking(ev);
      if (meta.family === "meeting") return matchesMeeting(ev);
      return false;
    });
  }, [allEvents, weekStart, tab, setterPick, closerPick, filter]);

  const weekHasEvents = visibleEvents.length > 0;
  const emptyWeekText =
    tab === "blocked"
      ? "Time blocks aren't saved in the CRM yet, so there are none to show."
      : weekHasEvents
        ? null
        : filter.edge || filter.fill
          ? "No calls like that this week."
          : "No calls booked this week.";

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Calendar" meta="US Eastern" />

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-6 pb-3">
        {TABS.map((item) => {
          if (item.id === "setter") {
            return (
              <TabDropdown
                key="setter"
                label={setterPick === ALL_SETTERS ? "Setter View" : setterPick}
                active={tab === "setter"}
                options={[ALL_SETTERS, ...setterOptions]}
                selected={setterPick}
                onPick={(val) => {
                  setSetterPick(val);
                  setTab("setter");
                  setSelected(null);
                }}
              />
            );
          }
          if (item.id === "closer") {
            return (
              <TabDropdown
                key="closer"
                label={closerPick === ALL_CLOSERS ? "Closer View" : closerPick}
                active={tab === "closer"}
                options={[ALL_CLOSERS, ...closerOptions]}
                selected={closerPick}
                onPick={(val) => {
                  setCloserPick(val);
                  setTab("closer");
                  setSelected(null);
                }}
              />
            );
          }
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setSelected(null);
              }}
              className={`rounded-full px-3 py-1.5 text-[12px] font-medium transition ${
                tab === item.id ? "bg-white/[0.12] text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-3 px-6 py-3">
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => setOffsetWeeks((o) => o - 1)}
            className="rounded-full border border-white/10 p-1.5 text-slate-300 hover:text-white"
            aria-label="Previous week"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            onClick={() => setOffsetWeeks(0)}
            className="rounded-full border border-white/10 px-3 py-1 text-[12px] font-medium text-slate-200 hover:text-white"
          >
            This Week
          </button>
          <button
            type="button"
            onClick={() => setOffsetWeeks((o) => o + 1)}
            className="rounded-full border border-white/10 p-1.5 text-slate-300 hover:text-white"
            aria-label="Next week"
          >
            <ChevronRight size={14} />
          </button>
        </div>
        {emptyWeekText && <span className="text-[12px] text-slate-400">{emptyWeekText}</span>}
        {google.unreadable.length > 0 && (
          <span className="text-[12px] text-amber-200">
            Can't read {google.unreadable.join(", ")} in Google Calendar, so calls added there may be missing.
          </span>
        )}
        <div className="ml-auto text-[13px] font-medium text-slate-300">
          {etWeekRangeLabel(days[0]!, days[6]!)}
        </div>
      </div>

      <CalendarLegend filter={filter} onChange={setFilter} />

      <div className="min-h-0 flex-1 overflow-auto px-6 pb-6">
        {/* Closer View gets the Unbooked Direct panel above its grid so the
            closer can Confirm + Call the direct bookings before anything
            else. Raff asked for this on 17 Dec. */}
        {tab === "closer" && (
          <UnbookedList
            events={allEvents.filter(
              (ev) =>
                ev.edge === "edge-unconfirmed" &&
                (ev.bookedVia === "direct" || ev.bookedVia === "calendly") &&
                (closerPick === ALL_CLOSERS || ev.closer === closerPick),
            )}
            state={state}
            now={now}
            onConfirm={(oppId, name) => {
              // Both fields, the same as confirmSet: the Unconfirmed view reads confirmationStatus.
              updateOpportunity(oppId, confirmationPatch());
              flash(`Confirmed ${name}`);
            }}
            onSelect={(ev) => setSelected(ev)}
          />
        )}
        <div className="glass-pane relative rounded-2xl" style={{ paddingTop: 0 }}>
          <WeekGrid
            days={days}
            events={visibleEvents}
            now={now}
            isCivilToday={isCivilToday}
            onSelect={setSelected}
          />
        </div>
      </div>

      {selected && (
        <EventPopover
          event={selected}
          onClose={() => setSelected(null)}
          onConfirm={() => {
            if (selected.oppId) {
              updateOpportunity(selected.oppId, confirmationPatch());
              flash(`Confirmed ${selected.leadName ?? "booking"}`);
              setSelected({ ...selected, confirmed: true, edge: "edge-confirmed" });
            }
          }}
        />
      )}
    </div>
  );
}

function TabDropdown({
  label,
  active,
  options,
  selected,
  onPick,
}: {
  label: string;
  active: boolean;
  options: string[];
  selected: string;
  onPick: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-medium transition ${
          active ? "bg-white/[0.12] text-white" : "text-slate-400 hover:text-white"
        }`}
      >
        {label}
        <ChevronDown size={12} />
      </button>
      {open && (
        <div className="glass-menu absolute left-0 top-full mt-1 min-w-[200px] rounded-xl py-1.5">
          {options.map((opt) => {
            const isSelected = opt === selected;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onPick(opt);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] transition ${
                  isSelected ? "bg-white/[0.08] text-white" : "text-slate-200 hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                {opt !== "All Setters" && opt !== "All Closers" && <Avatar name={opt} size={20} />}
                <span className="min-w-0 flex-1 truncate">{opt}</span>
                {isSelected && <Check size={14} className="text-sky-300" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Top-of-calendar legend bar. Two groups: edge (confirmation) and fill (type). Click a label to see only those calls; again for all. */
function CalendarLegend({ filter, onChange }: { filter: CalendarFilter; onChange: (f: CalendarFilter) => void }) {
  const pickEdge = (edge: NonNullable<CalendarFilter["edge"]>) => onChange({ ...filter, edge: filter.edge === edge ? null : edge });
  const pickFill = (fill: NonNullable<CalendarFilter["fill"]>) => onChange({ ...filter, fill: filter.fill === fill ? null : fill });
  return (
    <div className="shrink-0 px-6 pb-2">
      <div className="glass-pane flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl px-4 py-2 text-[11px] text-slate-300">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Edge</span>
          {EDGE_LEGEND.map((e) => (
            <LegendChip key={e.id} label={e.label} on={filter.edge === e.id} onClick={() => pickEdge(e.id)}>
              <span className="h-3 w-[3px] rounded-sm" style={{ background: EDGE_COLORS[e.id] }} />
            </LegendChip>
          ))}
          <LegendChip label="Unclaimed" on={filter.edge === "unclaimed"} onClick={() => pickEdge("unclaimed")} />
        </div>
        <div className="h-4 w-px bg-white/10" />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">Fill</span>
          {FILL_LEGEND.map((e) => (
            <LegendChip key={e.id} label={e.label} on={filter.fill === e.id} onClick={() => pickFill(e.id)}>
              <span className="h-3 w-4 rounded-sm" style={{ background: EVENT_KINDS[e.id].fill }} />
            </LegendChip>
          ))}
        </div>
      </div>
    </div>
  );
}

function LegendChip({ label, on, onClick, children }: { label: string; on: boolean; onClick: () => void; children?: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 hover:text-white ${
        on ? "border-white/40 bg-white/[0.12] text-white" : "border-white/10"
      }`}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

function UnbookedList({
  events,
  state,
  onConfirm,
  onSelect,
}: {
  events: CalEvent[];
  state: ReturnType<typeof useCrm>["state"];
  now: Date;
  onConfirm: (oppId: string, name: string) => void;
  onSelect: (ev: CalEvent) => void;
}) {
  if (events.length === 0) {
    return (
      <div className="min-h-0 flex-1 overflow-auto p-6">
        <p className="text-slate-400">No unconfirmed direct bookings.</p>
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto p-6">
      <ul className="grid gap-2">
        {events
          .slice()
          .sort((a, b) => +new Date(a.startISO) - +new Date(b.startISO))
          .map((ev) => {
            const lead = byId(state.leads, ev.leadId);
            return (
              <li
                key={ev.id}
                className="glass-pane flex flex-wrap items-center gap-3 rounded-2xl p-3"
              >
                <button type="button" onClick={() => onSelect(ev)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <Avatar name={lead?.name ?? ev.leadName ?? "Lead"} size={32} rounded="lg" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {lead ? (
                        <Link
                          to={`/leads/${lead.id}?list=leads`}
                          className="font-semibold text-white hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {lead.name}
                        </Link>
                      ) : (
                        <span className="font-semibold text-white">{ev.leadName ?? "Lead"}</span>
                      )}
                      {ev.oppStatus && <OppChip status={ev.oppStatus} />}
                      <span className={`${PILL_BASE} ${pillToneClass("sky")}`}>Direct</span>
                      <span className={`${PILL_BASE} ${pillToneClass("rose")}`}>Unconfirmed</span>
                    </div>
                    <p className="text-[12px] text-slate-400">
                      {formatDayYear(ev.startISO)} · {formatTime(ev.startISO)} · closer {ev.closer ?? "—"}
                    </p>
                  </div>
                </button>
                {ev.oppId && (
                  <button
                    type="button"
                    onClick={() => onConfirm(ev.oppId!, lead?.name ?? ev.leadName ?? "booking")}
                    className="pill-button rounded-full px-3 py-1 text-[12px] text-white"
                  >
                    Confirm
                  </button>
                )}
              </li>
            );
          })}
      </ul>
    </div>
  );
}

function WeekGrid({
  days,
  events,
  now,
  isCivilToday,
  onSelect,
}: {
  days: { y: number; m: number; d: number }[];
  events: CalEvent[];
  now: Date;
  isCivilToday: (c: { y: number; m: number; d: number }) => boolean;
  onSelect: (ev: CalEvent) => void;
}) {
  const totalHeight = hoursInView() * HOUR_PX;
  const nowTopPct = nowOffsetPct(now);

  return (
    <div className="relative" style={{ width: "100%" }}>
      <div className="sticky top-0 z-10 flex border-b border-white/10 bg-[rgba(18,18,22,0.75)] backdrop-blur">
        <div style={{ width: TIME_COL_PX }} className="shrink-0" />
        {days.map((d) => {
          const isToday = isCivilToday(d);
          return (
            <div
              key={`${d.y}-${d.m}-${d.d}`}
              className={`min-w-0 flex-1 border-l border-white/10 px-2 py-2 text-center text-[12px] ${
                isToday ? "text-white" : "text-slate-400"
              }`}
              style={
                isToday
                  ? {
                      background:
                        "linear-gradient(180deg, rgba(255,69,58,0.14) 0%, rgba(255,69,58,0.04) 100%)",
                      borderBottom: "2px solid #ff453a",
                    }
                  : undefined
              }
            >
              <div className={`font-semibold ${isToday ? "text-white" : ""}`}>{etDayLabel(d)}</div>
              {isToday && (
                <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-red-400/60 bg-red-500/20 px-1.5 py-[1px] text-[10px] font-semibold text-red-100">
                  <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                  Today
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex" style={{ height: totalHeight }}>
        <div style={{ width: TIME_COL_PX }} className="relative shrink-0 border-r border-white/10 text-right">
          {Array.from({ length: hoursInView() }, (_, i) => DAY_START_HOUR + i).map((h) => (
            <div key={h} className="pr-2 text-[11px] text-slate-500" style={{ height: HOUR_PX }}>
              <span style={{ position: "relative", top: -6 }}>{hourLabel(h)}</span>
            </div>
          ))}
        </div>
        {days.map((d) => (
          <DayCol
            key={`${d.y}-${d.m}-${d.d}`}
            day={d}
            events={events}
            totalHeight={totalHeight}
            isToday={isCivilToday(d)}
            nowTopPct={nowTopPct}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  );
}

function DayCol({
  day,
  events,
  totalHeight,
  isToday,
  nowTopPct,
  onSelect,
}: {
  day: { y: number; m: number; d: number };
  events: CalEvent[];
  totalHeight: number;
  isToday: boolean;
  nowTopPct: number;
  onSelect: (ev: CalEvent) => void;
}) {
  const dayEvents = useMemo(
    () => events.filter((ev) => sameCivilDay(ev.startISO, day)),
    [events, day],
  );
  const laid = useMemo(() => layoutDay(dayEvents), [dayEvents]);
  const hourLines = Array.from({ length: hoursInView() }, (_, i) => i);
  return (
    <div
      className="relative min-w-0 flex-1 border-l border-white/10"
      style={{
        height: totalHeight,
        background: isToday
          ? "linear-gradient(180deg, rgba(255,69,58,0.055) 0%, rgba(255,69,58,0.015) 100%)"
          : undefined,
      }}
    >
      {hourLines.map((i) => (
        <div key={i} className="border-b border-white/5" style={{ height: HOUR_PX }} />
      ))}
      {laid.map((n) => (
        <EventBlock key={n.event.id} laid={n} onSelect={onSelect} />
      ))}
      {isToday && nowTopPct >= 0 && nowTopPct <= 100 && (
        <div
          className="pointer-events-none absolute left-0 right-0 z-[5]"
          style={{ top: `${nowTopPct}%`, borderTop: "2px solid #ff453a" }}
        >
          <span className="absolute -left-[5px] -top-[5px] h-3 w-3 rounded-full" style={{ background: "#ff453a" }} />
        </div>
      )}
    </div>
  );
}

function EventBlock({
  laid,
  onSelect,
}: {
  laid: ReturnType<typeof layoutDay>[number];
  onSelect: (ev: CalEvent) => void;
}) {
  const ev = laid.event;
  const meta = EVENT_KINDS[ev.type];
  const edge = EDGE_COLORS[ev.edge];
  const isBlock = meta.family === "block";
  const style: CSSProperties = {
    position: "absolute",
    top: `${laid.topPct}%`,
    height: `${laid.heightPct}%`,
    left: `calc(${laid.leftPct}% + 2px)`,
    width: `calc(${laid.widthPct}% - 4px)`,
    background: isBlock
      ? `repeating-linear-gradient(135deg, rgba(255,255,255,0.03) 0 4px, rgba(255,255,255,0.09) 4px 8px), ${meta.fill}`
      : meta.fill,
    borderLeft: `4px solid ${edge}`,
    color: meta.text,
    opacity: isBlock ? 0.85 : 1,
  };
  const timeStr = formatTime(ev.startISO).replace(" ET", "");
  return (
    <button
      type="button"
      onClick={() => onSelect(ev)}
      style={style}
      className="overflow-hidden rounded-md px-1.5 py-1 text-left text-[11px] leading-tight transition hover:brightness-125"
    >
      <div className="truncate font-semibold">{ev.title}</div>
      <div className="truncate text-[10px] opacity-80">
        {timeStr}
        {!isBlock && ev.oppStatus ? ` · ${ev.oppStatus}` : ""}
      </div>
    </button>
  );
}

/**
 * Centred-modal event detail popover. Raff flagged Dec 2026 that the old
 * glass-pane variant was too transparent and overlapped calendar events.
 * Rewrite: near-opaque dark glass, top z-index, dimmed backdrop, section
 * dividers, two-column grid with fixed-width muted labels, pastel pills.
 */
function EventPopover({
  event,
  onClose,
  onConfirm,
}: {
  event: CalEvent;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const ref = useDismiss(true, onClose);
  const meta = EVENT_KINDS[event.type];
  const edgeColor = EDGE_COLORS[event.edge];
  const { state } = useCrm();
  const lead = event.leadId ? state.leads.find((l) => l.id === event.leadId) : null;
  const endP = partsET(new Date(event.endISO));
  const endLabel = `${endP.hour % 12 === 0 ? 12 : endP.hour % 12}:${String(endP.minute).padStart(2, "0")} ${endP.hour < 12 ? "AM" : "PM"} ET`;
  const startLabel = formatTime(event.startISO).replace(" ET", "");
  const isBooking = meta.family === "booking";
  const isBlock = meta.family === "block";
  const isMeeting = meta.family === "meeting";

  const bookingTypeLabel = isBooking && !event.fromGoogle ? bookingType(event) : null;
  const bookingTone = bookingTypeLabel ? bookingPillTone(bookingTypeLabel) : null;

  // Panel colour: near-opaque dark glass so it reads over any calendar event.
  const panelStyle: CSSProperties = {
    background: "rgba(20, 22, 28, 0.96)",
    backdropFilter: "blur(28px) saturate(180%)",
    WebkitBackdropFilter: "blur(28px) saturate(180%)",
    boxShadow:
      "inset 0 1px 0 rgba(255,255,255,0.06), 0 40px 80px -20px rgba(0,0,0,0.65), 0 10px 24px -10px rgba(0,0,0,0.6)",
    borderLeft: `3px solid ${edgeColor}`,
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4">
      <div
        ref={ref}
        className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-white/10 text-[13px] text-slate-100"
        style={panelStyle}
      >
        {/* Header */}
        <div className="relative px-5 pt-4 pb-3">
          <div className="pr-8">
            <h2 className="truncate text-[16px] font-semibold text-white">
              {isBlock ? "Block" : lead?.name ?? event.leadName ?? event.title}
            </h2>
            {!isBlock && (event.setter || event.closer) && (
              <p className="mt-0.5 text-[12px] text-slate-400">
                {event.setter && event.closer
                  ? `${event.setter} → ${event.closer}`
                  : event.setter
                    ? `Setter · ${event.setter}`
                    : `Closer · ${event.closer}`}
              </p>
            )}
            {isBlock && <p className="mt-0.5 text-[12px] text-slate-400">Personal block</p>}
            {isMeeting && <p className="mt-0.5 text-[12px] text-slate-400">Team meeting · {event.title}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {bookingTypeLabel && bookingTone && (
                <span className={`${PILL_BASE} ${pillToneClass(bookingTone)}`}>
                  {bookingTypeLabel}
                </span>
              )}
              {isBooking && event.confirmed === true && (
                <span className={`${PILL_BASE} ${pillToneClass("emerald")}`}>Confirmed</span>
              )}
              {isBooking && event.confirmed === false && (
                <span className={`${PILL_BASE} ${pillToneClass("rose")}`}>Unconfirmed</span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute right-3 top-3 rounded-full p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X size={15} />
          </button>
        </div>

        <div className="border-t border-white/10" />

        {/* Body */}
        <dl className="grid grid-cols-[88px_1fr] items-center gap-x-4 gap-y-3 px-5 py-4 text-[13px]">
          <dt className="text-[12px] text-slate-500">When</dt>
          <dd className="text-white tabular-nums">
            {formatDayYear(event.startISO)} · {startLabel} – {endLabel}
          </dd>

          {event.closer && (
            <>
              <dt className="text-[12px] text-slate-500">Closer</dt>
              <dd className="flex items-center gap-2 text-white">
                <Avatar name={event.closer} size={20} />
                {event.closer}
              </dd>
            </>
          )}

          {event.setter && (
            <>
              <dt className="text-[12px] text-slate-500">Setter</dt>
              <dd className="flex items-center gap-2 text-white">
                <Avatar name={event.setter} size={20} />
                {event.setter}
              </dd>
            </>
          )}

          {lead && !isBlock && (
            <>
              <dt className="text-[12px] text-slate-500">Lead</dt>
              <dd>
                <Link
                  to={`/leads/${lead.id}?list=leads`}
                  className="text-sky-300 hover:underline"
                  onClick={onClose}
                >
                  {lead.name}
                </Link>
              </dd>
            </>
          )}

          {event.oppStatus && (
            <>
              <dt className="text-[12px] text-slate-500">Status</dt>
              <dd>
                <OppChip status={event.oppStatus} />
              </dd>
            </>
          )}

          {event.fromGoogle && (
            <>
              <dt className="text-[12px] text-slate-500">Booked Via</dt>
              <dd className="text-slate-100">Google Calendar</dd>
            </>
          )}

          {event.bookedVia && (
            <>
              <dt className="text-[12px] text-slate-500">Booked Via</dt>
              <dd className="text-slate-100">{bookedViaLabel(event.bookedVia)}</dd>
            </>
          )}
        </dl>

        {isBooking && event.confirmed === false && event.oppId && (
          <>
            <div className="border-t border-white/10" />
            <div className="flex justify-end px-5 py-3">
              <button
                type="button"
                onClick={onConfirm}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-400/15 px-3.5 py-1.5 text-[12px] font-medium text-emerald-100 hover:bg-emerald-400/25"
              >
                Confirm booking
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
