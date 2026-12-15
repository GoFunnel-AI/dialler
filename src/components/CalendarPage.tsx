import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Flame, UserPlus, X } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { CLOSERS, CURRENT_USER, SETTERS } from "../data/seed";
import {
  civilInET,
  partsET,
  shiftCivil,
  weekdayIndex,
  formatTime,
  formatDayYear,
} from "../lib/format";
import {
  buildCalendarEvents,
  DAY_END_HOUR,
  DAY_START_HOUR,
  etDayLabel,
  EVENT_KINDS,
  eventMinutesFromStart,
  eventDurationMinutes,
  hoursInView,
  layoutDay,
  nowOffsetPct,
  sameCivilDay,
  type CalEvent,
  type EventType,
} from "../lib/calendar";
import { Avatar, OppChip, PageHeader, useDismiss } from "./ui";

type Tab = "mine" | "setter" | "closer" | "team" | "unbooked" | "calendly";
type ViewMode = "day" | "week";

const TABS: { id: Tab; label: string }[] = [
  { id: "mine", label: "My Calendar" },
  { id: "setter", label: "Setter View" },
  { id: "closer", label: "Closer View" },
  { id: "team", label: "Team View" },
  { id: "unbooked", label: "Unbooked (direct)" },
  { id: "calendly", label: "Calendly" },
];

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

export function CalendarPage() {
  const { state, updateOpportunity, flash } = useCrm();
  const now = useNow();
  const [tab, setTab] = useState<Tab>("mine");
  const [view, setView] = useState<ViewMode>("day");
  const [offsetDays, setOffsetDays] = useState(0);
  const [weekFilter, setWeekFilter] = useState<string>(CURRENT_USER);
  const [selected, setSelected] = useState<CalEvent | null>(null);

  const allEvents = useMemo(() => buildCalendarEvents(state, now), [state, now]);

  const anchor = useMemo(() => {
    const t = civilInET(now);
    if (view === "day") return shiftCivil(t.y, t.m, t.d, offsetDays);
    // week: anchor to start of week
    const dow = weekdayIndex(t.y, t.m, t.d);
    return shiftCivil(t.y, t.m, t.d, -dow + offsetDays * 7);
  }, [now, offsetDays, view]);

  const days = useMemo(() => {
    if (view === "day") return [anchor];
    return Array.from({ length: 7 }, (_, i) => shiftCivil(anchor.y, anchor.m, anchor.d, i));
  }, [anchor, view]);

  const reps: string[] = useMemo(() => {
    if (tab === "mine") return [CURRENT_USER];
    if (tab === "setter") return [...SETTERS];
    if (tab === "closer") return [...CLOSERS];
    if (tab === "team") return [CURRENT_USER, ...CLOSERS, ...SETTERS];
    return [];
  }, [tab]);

  const todayCivil = civilInET(now);
  const isCivilToday = (c: { y: number; m: number; d: number }) =>
    c.y === todayCivil.y && c.m === todayCivil.m && c.d === todayCivil.d;

  const onFireUnconfirmed = useMemo(() => {
    return allEvents.filter((ev) => {
      if (ev.type !== "strategy") return false;
      if (ev.confirmed !== false) return false;
      const start = new Date(ev.startISO);
      return sameCivilDay(ev.startISO, todayCivil) && start.getTime() >= now.getTime();
    });
  }, [allEvents, todayCivil, now]);

  // -------- Unbooked / Calendly / grid rendering --------
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Calendar" meta="US Eastern · Example data" />

      {/* Top tab bar */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 px-6 pb-3">
        {TABS.map((item) => (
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
        ))}
      </div>

      {/* Toolbar: day/week + nav (only on grid tabs) */}
      {tab !== "calendly" && tab !== "unbooked" && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 px-6 py-3">
          <div className="inline-flex rounded-full border border-white/10 bg-white/[0.04] p-0.5">
            <button
              type="button"
              onClick={() => {
                setView("day");
                setOffsetDays(0);
              }}
              className={`rounded-full px-3 py-1 text-[12px] font-medium ${
                view === "day" ? "bg-white/[0.15] text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              Day
            </button>
            <button
              type="button"
              onClick={() => {
                setView("week");
                setOffsetDays(0);
              }}
              className={`rounded-full px-3 py-1 text-[12px] font-medium ${
                view === "week" ? "bg-white/[0.15] text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              Week
            </button>
          </div>
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setOffsetDays((o) => o - 1)}
              className="rounded-full border border-white/10 p-1.5 text-slate-300 hover:text-white"
              aria-label="Previous"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              onClick={() => setOffsetDays(0)}
              className="rounded-full border border-white/10 px-3 py-1 text-[12px] font-medium text-slate-200 hover:text-white"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setOffsetDays((o) => o + 1)}
              className="rounded-full border border-white/10 p-1.5 text-slate-300 hover:text-white"
              aria-label="Next"
            >
              <ChevronRight size={14} />
            </button>
          </div>
          <div className="text-[13px] font-medium text-slate-300">
            {view === "day"
              ? etDayLabel(anchor)
              : `${etDayLabel(days[0]!)} – ${etDayLabel(days[6]!)}`}
          </div>

          {view === "week" && tab !== "mine" && (
            <select
              value={reps.includes(weekFilter) ? weekFilter : (reps[0] ?? CURRENT_USER)}
              onChange={(e) => setWeekFilter(e.target.value)}
              className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[12px] text-slate-200 outline-none"
            >
              {reps.map((r) => (
                <option key={r} value={r} className="bg-[#1c1c1e] text-white">
                  {r}
                </option>
              ))}
            </select>
          )}

          <div className="ml-auto flex flex-wrap items-center justify-end gap-2 text-[11px] text-slate-400">
            <LegendChip type="strategy" />
            <LegendChip type="power-dial" />
            <LegendChip type="speed-to-lead" />
            <LegendChip type="callback" />
            <LegendChip type="huddle" />
            <LegendChip type="one-on-one" />
            <LegendChip type="training" />
            <LegendChip type="lunch" />
            <LegendChip type="admin" />
            <LegendChip type="out" />
          </div>
        </div>
      )}

      {/* On-fire strip (only on grid tabs when relevant) */}
      {tab !== "calendly" && tab !== "unbooked" && onFireUnconfirmed.length > 0 && (
        <div className="shrink-0 px-6 pb-2">
          <div
            className="glass-pane flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 text-[12px] text-white"
            style={{
              background:
                "radial-gradient(1200px 160px at 0% 50%, rgba(255, 90, 40, 0.28) 0%, transparent 65%), rgba(28,28,30,0.55)",
              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08), 0 20px 50px -12px rgba(255,100,20,0.35)",
            }}
          >
            <span className="flex items-center gap-1 rounded-full bg-[#ff6b00]/85 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
              <Flame size={11} /> On fire · today
            </span>
            {onFireUnconfirmed.map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => setSelected(ev)}
                className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white hover:bg-white/15"
              >
                {formatTime(ev.startISO)} · {leadNameFromTitle(ev.title)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main area */}
      {tab === "calendly" && <CalendlyPane />}

      {tab === "unbooked" && (
        <UnbookedList
          events={allEvents.filter((ev) => ev.type === "strategy" && ev.bookedVia === "direct" && ev.confirmed === false)}
          state={state}
          now={now}
          onConfirm={(oppId, name) => {
            updateOpportunity(oppId, { confirmed: true });
            flash(`Confirmed ${name}`);
          }}
          onSelect={(ev) => setSelected(ev)}
        />
      )}

      {(tab === "mine" || tab === "setter" || tab === "closer" || tab === "team") && (
        <div className="min-h-0 flex-1 overflow-auto px-6 pb-6">
          <div className="glass-pane relative rounded-2xl" style={{ paddingTop: 0 }}>
            {view === "day" ? (
              <DayGrid
                day={anchor}
                reps={reps}
                events={allEvents}
                now={now}
                isToday={isCivilToday(anchor)}
                onSelect={setSelected}
              />
            ) : (
              <WeekGrid
                days={days}
                rep={tab === "mine" ? CURRENT_USER : reps.includes(weekFilter) ? weekFilter : (reps[0] ?? CURRENT_USER)}
                events={allEvents}
                now={now}
                todayCivil={todayCivil}
                onSelect={setSelected}
              />
            )}
          </div>
        </div>
      )}

      {/* Event popover */}
      {selected && (
        <EventPopover
          event={selected}
          onClose={() => setSelected(null)}
          onConfirm={() => {
            if (selected.oppId) {
              updateOpportunity(selected.oppId, { confirmed: true });
              flash(`Confirmed ${leadNameFromTitle(selected.title)}`);
              setSelected({ ...selected, confirmed: true });
            }
          }}
        />
      )}
    </div>
  );
}

function leadNameFromTitle(title: string): string {
  const i = title.indexOf(" — ");
  return i > 0 ? title.slice(0, i) : title;
}

function LegendChip({ type }: { type: EventType }) {
  const meta = EVENT_KINDS[type];
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2 py-0.5">
      <span className="h-2 w-2 rounded-full" style={{ background: meta.accent }} />
      <span>{meta.label}</span>
    </span>
  );
}

function CalendlyPane() {
  return (
    <div className="mx-auto w-full max-w-2xl p-6">
      <div className="glass-pane flex flex-col items-center gap-3 rounded-3xl p-10 text-center">
        <UserPlus size={28} className="text-sky-300" />
        <h2 className="text-[18px] font-semibold">Calendly bookings would land here</h2>
        <p className="text-[13px] text-slate-400">
          The embed shows every setter's Calendly, routing rules, and the routed-to history. This build ships a
          placeholder — it needs the Calendly API key and a server route to proxy events.
        </p>
        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">
          Example
        </span>
      </div>
    </div>
  );
}

function UnbookedList({
  events,
  state,
  now,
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
  const todayCivil = civilInET(now);
  return (
    <div className="min-h-0 flex-1 overflow-auto p-6">
      <ul className="grid gap-2">
        {events
          .slice()
          .sort((a, b) => +new Date(a.startISO) - +new Date(b.startISO))
          .map((ev) => {
            const lead = state.leads.find((l) => l.id === ev.leadId);
            const start = new Date(ev.startISO);
            const isTodayUnbooked = sameCivilDay(ev.startISO, todayCivil) && start.getTime() >= now.getTime();
            return (
              <li
                key={ev.id}
                className={`glass-pane flex flex-wrap items-center gap-3 rounded-2xl p-3 ${isTodayUnbooked ? "ring-2 ring-[#ff9f0a]" : ""}`}
                style={
                  isTodayUnbooked
                    ? {
                        background:
                          "radial-gradient(1200px 160px at 0% 50%, rgba(255, 90, 40, 0.28) 0%, transparent 65%), rgba(28,28,30,0.55)",
                        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08), 0 20px 50px -12px rgba(255,100,20,0.45)",
                      }
                    : undefined
                }
              >
                {isTodayUnbooked && (
                  <span className="flex items-center gap-1 rounded-full bg-[#ff6b00]/85 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
                    <Flame size={11} /> On fire · today
                  </span>
                )}
                <button type="button" onClick={() => onSelect(ev)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <Avatar name={lead?.name ?? ev.rep} size={32} rounded="lg" />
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
                        <span className="font-semibold text-white">{ev.rep}</span>
                      )}
                      {ev.oppStatus && <OppChip status={ev.oppStatus} />}
                      <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] text-slate-300">direct booking</span>
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">unconfirmed</span>
                    </div>
                    <p className="text-[12px] text-slate-400">
                      {formatDayYear(ev.startISO)} · {formatTime(ev.startISO)} · closer {ev.rep}
                    </p>
                  </div>
                </button>
                {ev.oppId && (
                  <button
                    type="button"
                    onClick={() => onConfirm(ev.oppId!, lead?.name ?? ev.rep)}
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

// -------- Day grid (time column + N rep columns) --------
function DayGrid({
  day,
  reps,
  events,
  now,
  isToday,
  onSelect,
}: {
  day: { y: number; m: number; d: number };
  reps: string[];
  events: CalEvent[];
  now: Date;
  isToday: boolean;
  onSelect: (ev: CalEvent) => void;
}) {
  const totalHeight = hoursInView() * HOUR_PX;
  const hours = Array.from({ length: hoursInView() + 1 }, (_, i) => DAY_START_HOUR + i);
  const nowTopPct = nowOffsetPct(now);

  return (
    <div className="relative" style={{ width: "100%" }}>
      {/* Header row */}
      <div className="sticky top-0 z-10 flex border-b border-white/10 bg-[rgba(18,18,22,0.75)] backdrop-blur">
        <div style={{ width: TIME_COL_PX }} className="shrink-0" />
        {reps.map((rep) => (
          <div key={rep} className="flex min-w-0 flex-1 items-center gap-2 border-l border-white/10 px-2 py-2">
            <Avatar name={rep} size={22} />
            <span className="truncate text-[12px] font-semibold text-white">{rep}</span>
          </div>
        ))}
      </div>
      <div className="flex" style={{ height: totalHeight }}>
        {/* Time column */}
        <div style={{ width: TIME_COL_PX }} className="relative shrink-0 border-r border-white/10 text-right">
          {hours.slice(0, -1).map((h) => (
            <div
              key={h}
              className="pr-2 text-[11px] text-slate-500"
              style={{ height: HOUR_PX, paddingTop: 0 }}
            >
              <span style={{ position: "relative", top: -6 }}>{hourLabel(h)}</span>
            </div>
          ))}
        </div>
        {/* Person columns */}
        {reps.map((rep) => (
          <RepColumn
            key={rep}
            day={day}
            rep={rep}
            events={events}
            totalHeight={totalHeight}
            onSelect={onSelect}
          />
        ))}

        {/* Red current-time line (across all columns) */}
        {isToday && nowTopPct >= 0 && nowTopPct <= 100 && (
          <div
            className="pointer-events-none absolute left-0 right-0 z-[5]"
            style={{ top: `calc(${nowTopPct}% )`, borderTop: "2px solid #ff453a" }}
          >
            <span
              className="absolute -left-1 -top-[5px] h-3 w-3 rounded-full"
              style={{ background: "#ff453a", left: TIME_COL_PX - 6 }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function RepColumn({
  day,
  rep,
  events,
  totalHeight,
  onSelect,
}: {
  day: { y: number; m: number; d: number };
  rep: string;
  events: CalEvent[];
  totalHeight: number;
  onSelect: (ev: CalEvent) => void;
}) {
  const dayEvents = useMemo(
    () => events.filter((ev) => ev.rep === rep && sameCivilDay(ev.startISO, day)),
    [events, rep, day],
  );
  const laid = useMemo(() => layoutDay(dayEvents), [dayEvents]);

  const hourLines = Array.from({ length: hoursInView() }, (_, i) => i);

  return (
    <div className="relative min-w-0 flex-1 border-l border-white/10" style={{ height: totalHeight }}>
      {hourLines.map((i) => (
        <div
          key={i}
          className="border-b border-white/5"
          style={{ height: HOUR_PX }}
        />
      ))}
      {laid.map((n) => (
        <EventBlock key={n.event.id} laid={n} onSelect={onSelect} />
      ))}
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
  const meta = EVENT_KINDS[laid.event.type];
  const isStripe = laid.event.type === "out";
  const style: CSSProperties = {
    position: "absolute",
    top: `${laid.topPct}%`,
    height: `${laid.heightPct}%`,
    left: `calc(${laid.leftPct}% + 2px)`,
    width: `calc(${laid.widthPct}% - 4px)`,
    background: isStripe
      ? `repeating-linear-gradient(135deg, ${meta.color} 0 8px, rgba(28,28,30,0.55) 8px 14px)`
      : meta.color,
    borderLeft: `3px solid ${meta.accent}`,
    color: meta.text,
  };
  const timeStr = formatTime(laid.event.startISO).replace(" ET", "");
  return (
    <button
      type="button"
      onClick={() => onSelect(laid.event)}
      style={style}
      className="overflow-hidden rounded-md px-1.5 py-1 text-left text-[11px] leading-tight transition hover:brightness-125"
    >
      <div className="truncate font-semibold">{laid.event.title}</div>
      <div className="truncate text-[10px] opacity-80">
        {timeStr}
        {laid.event.oppStatus ? ` · ${laid.event.oppStatus}` : ""}
      </div>
    </button>
  );
}

// -------- Week grid (7 days for a single rep) --------
function WeekGrid({
  days,
  rep,
  events,
  now,
  todayCivil,
  onSelect,
}: {
  days: { y: number; m: number; d: number }[];
  rep: string;
  events: CalEvent[];
  now: Date;
  todayCivil: { y: number; m: number; d: number };
  onSelect: (ev: CalEvent) => void;
}) {
  const totalHeight = hoursInView() * HOUR_PX;
  const nowTopPct = nowOffsetPct(now);

  return (
    <div className="relative" style={{ width: "100%" }}>
      <div className="sticky top-0 z-10 flex border-b border-white/10 bg-[rgba(18,18,22,0.75)] backdrop-blur">
        <div style={{ width: TIME_COL_PX }} className="shrink-0" />
        {days.map((d) => {
          const isToday = d.y === todayCivil.y && d.m === todayCivil.m && d.d === todayCivil.d;
          return (
            <div
              key={`${d.y}-${d.m}-${d.d}`}
              className={`min-w-0 flex-1 border-l border-white/10 px-2 py-2 text-center text-[12px] ${isToday ? "text-white" : "text-slate-400"}`}
            >
              <div className="font-semibold">{etDayLabel(d)}</div>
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
        {days.map((d) => {
          const isToday = d.y === todayCivil.y && d.m === todayCivil.m && d.d === todayCivil.d;
          return (
            <div key={`${d.y}-${d.m}-${d.d}`} className="relative min-w-0 flex-1">
              <RepColumn day={d} rep={rep} events={events} totalHeight={totalHeight} onSelect={onSelect} />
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
        })}
      </div>
    </div>
  );
}

// -------- Event popover --------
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
  const { state } = useCrm();
  const lead = event.leadId ? state.leads.find((l) => l.id === event.leadId) : null;
  const endP = partsET(new Date(event.endISO));
  const endLabel = `${endP.hour % 12 === 0 ? 12 : endP.hour % 12}:${String(endP.minute).padStart(2, "0")} ${endP.hour < 12 ? "AM" : "PM"} ET`;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
      <div ref={ref} className="glass-pane w-full max-w-md rounded-3xl p-5">
        <div className="mb-3 flex items-start gap-3">
          <span
            className="mt-1 h-3 w-3 rounded-full"
            style={{ background: meta.accent, boxShadow: `0 0 10px ${meta.accent}` }}
          />
          <div className="min-w-0 flex-1">
            <h3 className="text-[16px] font-semibold text-white">{event.title}</h3>
            <p className="text-[12px] text-slate-400">{meta.label}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-slate-400 hover:text-white"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[13px]">
          <dt className="text-slate-500">Rep</dt>
          <dd className="flex items-center gap-2 text-white">
            <Avatar name={event.rep} size={18} />
            {event.rep}
          </dd>

          <dt className="text-slate-500">When</dt>
          <dd className="text-white">
            {formatDayYear(event.startISO)} · {formatTime(event.startISO).replace(" ET", "")} – {endLabel}
          </dd>

          {lead && (
            <>
              <dt className="text-slate-500">Lead</dt>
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
              <dt className="text-slate-500">Status</dt>
              <dd>
                <OppChip status={event.oppStatus} />
              </dd>
            </>
          )}

          {event.bookedVia && (
            <>
              <dt className="text-slate-500">Booked via</dt>
              <dd className="text-slate-200">{event.bookedVia}</dd>
            </>
          )}

          {event.confirmed !== undefined && event.type === "strategy" && (
            <>
              <dt className="text-slate-500">Confirmed</dt>
              <dd className="text-slate-200">{event.confirmed ? "Yes" : "No"}</dd>
            </>
          )}
        </dl>

        {event.type === "strategy" && event.confirmed === false && event.oppId && (
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={onConfirm}
              className="pill-button rounded-full px-4 py-1.5 text-[12px] text-white"
            >
              Confirm
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Silence unused warnings for helpers that only this module imports but used indirectly in types.
export const _calendarUses = { eventMinutesFromStart, eventDurationMinutes, DAY_END_HOUR };
