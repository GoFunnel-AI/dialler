import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  Shuffle,
  X,
} from "lucide-react";
import type { Contact, Lead } from "../types";
import { useCrm } from "../state/CrmContext";
import { useTeam } from "../state/TeamContext";
import { tzForPhone, tzLabel } from "../lib/leadTz";
import { bookerPatch } from "../lib/leadHolder";
import { bookInCalendly, useCalendlyWeek } from "../lib/calendly";
import { useGoogleCalls } from "../lib/googleCalls";
import { bookingPillTone, bookingType } from "../lib/labels";
import { civilInET, formatDayYear, formatTime, shiftCivil, zonedETISO } from "../lib/format";
import {
  buildCalendarEvents,
  eventsInWeek,
  withGoogleCalls,
  DAY_START_HOUR,
  daysOfWeek,
  EDGE_COLORS,
  etDayLabel,
  etWeekRangeLabel,
  EVENT_KINDS,
  hoursInView,
  layoutDay,
  nowOffsetPct,
  sameCivilDay,
  startOfWeekET,
  type CalEvent,
} from "../lib/calendar";
import { Avatar, PILL_BASE, actionBtn, pillToneClass } from "./ui";

/**
 * Push 2 (17 Dec): split-screen "Book Them In" drawer. The left side is the
 * prefilled booking form (name, email, phone + the WhatsApp Group Created
 * tick that used to live at the bottom of the lead-page fields panel,
 * booking type, closer, selected slot, notes, Confirm). The right side is a
 * live week calendar matching the main Calendar page, with tabs for Team
 * View and each individual closer. Unlike the main Calendar's Team/Closer
 * tabs, this calendar ALWAYS shows blocked-out time blocks so the setter
 * can see every closer's availability at a glance. Clicking an open slot
 * populates the form; clicking a busy/blocked slot still allows the booking
 * with an amber warning.
 */

const SLOT_MINUTES = 30;
const DAY_START = 8;
const DAY_END = 19;
const DEFAULT_CALL_MIN = 30;

const HOUR_PX = 40;
const TIME_COL_PX = 52;

// The booking types Raff asked for (22 Dec), in his order. `tag` is the short
// pill beside each option; the set itself is named by `bookingType()`.
type BookingTypeOption = {
  label: string;
  tag: "Direct" | "Triage" | "Outbound";
  bookedVia: "direct" | "setter" | "phoneSetter" | "dmSetter";
};

const BOOKING_TYPE_OPTIONS: BookingTypeOption[] = [
  { label: "Direct", tag: "Direct", bookedVia: "direct" },
  { label: "Direct Triage", tag: "Triage", bookedVia: "setter" },
  { label: "Outbound Phone Setter", tag: "Outbound", bookedVia: "phoneSetter" },
  { label: "Outbound DM Setter", tag: "Outbound", bookedVia: "dmSetter" },
];

const ROUND_ROBIN = "Round Robin";

type RightTab = "team" | string; // "team" or a closer name

export function BookPanel({
  lead,
  contact,
  onClose,
  onBooked,
}: {
  lead: Lead;
  contact?: Contact;
  onClose: () => void;
  onBooked?: () => void;
}) {
  const { state, addOpportunity, addActivity, updateLead, saveLeadContact, flash } = useCrm();
  const { closers: teamClosers } = useTeam();
  const me = state.session.signedInAs ?? "";

  // ---------- Form state ----------
  const [email, setEmail] = useState(contact?.email ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [whatsapp, setWhatsapp] = useState<boolean>(lead.whatsappGroupCreated ?? false);
  const [notes, setNotes] = useState("");
  const [bookedVia, setBookedVia] = useState<BookingTypeOption["bookedVia"]>(lead.closer ? "setter" : "direct");
  const [closerPick, setCloser] = useState<string>(lead.closer || ROUND_ROBIN);
  const [slot, setSlot] = useState<string>("");
  const [slotSetterPulse, setSlotSetterPulse] = useState(0);

  const typeOption = BOOKING_TYPE_OPTIONS.find((o) => o.bookedVia === bookedVia) ?? BOOKING_TYPE_OPTIONS[0]!;
  const typeTone = bookingPillTone(bookingType({ bookedVia }));

  // ---------- Right-hand calendar state ----------
  const now = useMemo(() => new Date(), []);
  const [offsetWeeks, setOffsetWeeks] = useState(0);
  const [rightTab, setRightTab] = useState<RightTab>(lead.closer ? lead.closer : "team");

  const weekStart = useMemo(() => {
    const base = startOfWeekET(now);
    return shiftCivil(base.y, base.m, base.d, offsetWeeks * 7);
  }, [now, offsetWeeks]);
  const days = useMemo(() => daysOfWeek(weekStart), [weekStart]);

  // ---------- Calendly ----------
  // On: the closers and open times come from Calendly, and confirming books
  // there. Off: the CRM's own calendar, as below.
  const [calendlyClosers, setCalendlyClosers] = useState<string[] | null>(null);
  const weekStartISO = isoAtET(weekStart.y, weekStart.m, weekStart.d, 0, 0);
  // A closer Calendly has no event for (they left, or it's still loading) counts as Round Robin.
  const askCloser = calendlyClosers?.includes(closerPick) ? closerPick : "";
  const { week, error: calendlyError, loading: calendlyLoading, reload } = useCalendlyWeek(askCloser, weekStartISO);
  const calendly = week && week.preview !== undefined ? week : null;
  useEffect(() => {
    if (week && week.preview !== undefined) setCalendlyClosers(week.closers);
  }, [week]);
  const closers = calendly ? calendly.closers : teamClosers;
  const closer = calendly ? askCloser || ROUND_ROBIN : closerPick;
  const viewTab = calendly ? askCloser || "team" : rightTab;
  const callMinutes = calendly ? calendly.minutes : DEFAULT_CALL_MIN;
  const openTimes = calendly ? (calendlyLoading || calendlyError ? [] : calendly.times) : null;
  const [booking, setBooking] = useState(false);
  const [bookError, setBookError] = useState("");
  const todayCivil = civilInET(now);
  const isCivilToday = (c: { y: number; m: number; d: number }) =>
    c.y === todayCivil.y && c.m === todayCivil.m && c.d === todayCivil.d;

  const { calls: googleCalls } = useGoogleCalls(weekStartISO);
  const allEvents = useMemo(() => withGoogleCalls(buildCalendarEvents(state), googleCalls), [state, googleCalls]);

  const visibleEvents = useMemo(() => {
    // Team View shows every closer's bookings + blocks + team meetings.
    // A single-closer tab narrows to that closer's bookings + blocks.
    // Unlike the main Calendar page, we ALWAYS show `block` events here so
    // setters can see each closer's time blocks before booking.
    return eventsInWeek(allEvents, weekStart).filter((ev) => {
      const meta = EVENT_KINDS[ev.type];
      if (meta.family === "meeting") {
        if (viewTab === "team") return ev.attendees === "all" || ev.attendees === "closers";
        return ev.attendees === "all" || ev.attendees === "closers";
      }
      if (meta.family === "block") {
        if (viewTab === "team") return !!ev.rep && closers.includes(ev.rep);
        return ev.rep === viewTab;
      }
      if (meta.family === "booking") {
        if (viewTab === "team") return true;
        return ev.closer === viewTab;
      }
      return false;
    });
  }, [allEvents, weekStart, viewTab, closers]);

  // ---------- Conflict detection for the chosen slot + closer ----------
  const conflictForSlot = useMemo(() => {
    if (!slot || calendly) return null; // Calendly only offers times that are free
    const effectiveCloser = closer === ROUND_ROBIN ? null : closer;
    const sStart = new Date(slot).getTime();
    const sEnd = sStart + DEFAULT_CALL_MIN * 60_000;
    const targets = allEvents.filter((ev) => {
      const meta = EVENT_KINDS[ev.type];
      if (meta.family === "meeting") return false; // meetings aren't closer-owned
      // bookings and blocks: filter by closer/rep
      if (meta.family === "booking") {
        if (!ev.closer) return false;
        if (!effectiveCloser) return false;
        return ev.closer === effectiveCloser;
      }
      if (meta.family === "block") {
        if (!ev.rep) return false;
        if (!effectiveCloser) return false;
        return ev.rep === effectiveCloser;
      }
      return false;
    });
    const hit = targets.find((ev) => {
      const evStart = new Date(ev.startISO).getTime();
      const evEnd = new Date(ev.endISO).getTime();
      return sStart < evEnd && sEnd > evStart;
    });
    if (!hit) return null;
    const meta = EVENT_KINDS[hit.type];
    return {
      kind: meta.family as "booking" | "block",
      leadName: hit.leadName,
      title: hit.title,
    };
  }, [slot, closer, allEvents, calendly]);

  // Rotate slot-picker highlight when a slot is clicked on the right-hand grid.
  useEffect(() => {
    if (slotSetterPulse === 0) return;
    const t = setTimeout(() => setSlotSetterPulse(0), 650);
    return () => clearTimeout(t);
  }, [slotSetterPulse]);

  /** With Calendly, each closer has their own open times: a new pick starts over. */
  function pickCloser(name: string) {
    setCloser(name);
    if (!calendly) return;
    setSlot("");
    setBookError("");
  }

  function pickTab(tab: RightTab) {
    if (calendly) pickCloser(tab === "team" ? ROUND_ROBIN : tab);
    else setRightTab(tab);
  }

  function pickSlotFromGrid(iso: string, suggestedCloser?: string) {
    setSlot(iso);
    setSlotSetterPulse((n) => n + 1);
    setBookError("");
    if (calendly) return;
    if (suggestedCloser && closers.includes(suggestedCloser)) {
      setCloser(suggestedCloser);
    } else if (rightTab !== "team" && closers.includes(rightTab)) {
      setCloser(rightTab);
    }
  }

  async function confirm() {
    if (!slot || booking) return;
    if (!calendly) {
      save(closer === ROUND_ROBIN ? pickRoundRobinCloser(closers, allEvents, slot) : closer);
      return;
    }
    setBooking(true);
    setBookError("");
    try {
      const booked = await bookInCalendly({
        leadId: lead.id,
        closer: askCloser,
        startTime: slot,
        email: email.trim(),
        phone: phone.trim(),
        timezone: tzForPhone(phone),
        bookedVia,
      });
      save(booked.closer, booked.setId);
    } catch (err) {
      setBookError((err as Error).message);
      setBooking(false);
      reload();
    }
  }

  /** Saves the booking on the lead. `setId`: the id of a call booked in Calendly. */
  function save(effectiveCloser: string, setId?: string) {
    const nowIso = new Date().toISOString();
    addOpportunity({
      ...(setId ? { id: setId } : {}),
      leadId: lead.id,
      contactId: contact?.id ?? "",
      status: "Demo Booked",
      confidence: 40,
      value: 0,
      note: notes.trim(),
      setAt: nowIso,
      demoAt: slot,
      bookedVia,
      confirmed: true,
      confirmationStatus: "Confirmed",
    });
    addActivity({
      leadId: lead.id,
      contactId: contact?.id ?? "",
      kind: "meeting",
      at: nowIso,
      user: me,
      body: `Booked ${bookingType({ bookedVia })}${effectiveCloser ? ` with ${effectiveCloser}` : ""} · ${formatDayYear(slot)}, ${formatTime(slot)}${whatsapp ? " · WhatsApp group created" : ""}`,
    });
    // Keep what the form says: the WhatsApp tick and the closer on the lead,
    // the email and phone on its contact.
    // Booking a lead nobody owns makes me its setter, so the set counts as mine.
    const leadPatch: Partial<Lead> = { whatsappGroupCreated: whatsapp, ...bookerPatch(lead, me) };
    if (effectiveCloser) {
      leadPatch.closer = effectiveCloser;
    }
    updateLead(lead.id, leadPatch);
    saveLeadContact(lead.id, { email, phone });
    const said = setId ? `Booked in Calendly${effectiveCloser ? ` with ${effectiveCloser}` : ""}` : "Booked them in";
    flash(whatsapp ? `${said} · WhatsApp group noted` : said);
    onBooked?.();
    onClose();
  }

  const tz = tzLabel(tzForPhone(contact?.phone));
  const closerForConflictLabel = closer === ROUND_ROBIN ? "the selected closer" : closer;

  // Portal to <body> so the modal escapes the glass-pane backdrop-filter
  // stacking context of the main region — otherwise the TopBar notifications
  // overlay the right side of the calendar.
  //
  // Dec 2026 (Raff): render as a dead-center modal against the whole
  // viewport, NOT a right-aligned drawer. `fixed inset-0 flex items-center
  // justify-center p-6` on the outer wrapper gives symmetric breathing room
  // on all four sides; the inner card caps at 1140×88vh so it never kisses
  // the viewport edges, regardless of what sidebar or transformed ancestor
  // the opener sits under.
  const drawer = (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/55 p-6 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative flex max-h-[88vh] w-full max-w-[1140px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[rgba(16,16,20,0.96)] text-[13px] text-slate-100 shadow-[0_40px_80px_-20px_rgba(0,0,0,0.6)]"
        style={{
          backdropFilter: "blur(28px) saturate(170%)",
          WebkitBackdropFilter: "blur(28px) saturate(170%)",
        }}
      >
        {/* Header */}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] text-slate-400">
              <CalendarPlus size={12} /> Book Them In
            </div>
            <h2 className="mt-1 truncate text-[17px] font-semibold text-white">{lead.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
              <span className={`${PILL_BASE} ${pillToneClass(typeTone)}`}>{typeOption.label}</span>
              <span className={`${PILL_BASE} ${pillToneClass("slate")}`}>{callMinutes}-min slot</span>
              <span className="inline-flex items-center gap-1">
                <Lock size={10} /> Lead-local time ({tz})
              </span>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X size={16} />
          </button>
        </header>

        {/* Split body */}
        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[minmax(340px,440px)_minmax(0,1fr)]">
          {/* LEFT · Booking form */}
          <section className="min-h-0 overflow-y-auto border-white/10 px-6 py-4 lg:border-r">
            <div className="space-y-4">
              <Field label="Lead Name">
                <input value={lead.name} readOnly className={`${input} opacity-80`} />
              </Field>
              <Field label="Email">
                <input value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
              </Field>
              <Field label="Phone Number">
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={input}
                  placeholder="+1 555 555 1234"
                />
              </Field>

              {/* WhatsApp Group Created tick — sits directly under Phone Number
                  per the Push 2 spec. */}
              <WhatsappToggle value={whatsapp} onChange={setWhatsapp} />

              <Field label="Booking Type" group>
                <div className="grid gap-1.5">
                  {BOOKING_TYPE_OPTIONS.map((opt) => {
                    const active = opt.bookedVia === bookedVia;
                    return (
                      <button
                        key={opt.bookedVia}
                        type="button"
                        onClick={() => setBookedVia(opt.bookedVia)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-[12.5px] transition ${
                          active
                            ? "border-white/25 bg-white/[0.08] text-white"
                            : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]"
                        }`}
                      >
                        <span className="font-medium">{opt.label}</span>
                        <span className={`${PILL_BASE} ${pillToneClass(bookingPillTone(bookingType(opt)))}`}>{opt.tag}</span>
                      </button>
                    );
                  })}
                </div>
              </Field>

              <Field label="Closer">
                <select
                  value={closer}
                  onChange={(e) => pickCloser(e.target.value)}
                  disabled={booking}
                  className={input}
                >
                  <option value={ROUND_ROBIN}>Round Robin</option>
                  {closers.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                {calendly && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
                    <Shuffle size={10} />{" "}
                    {closer === ROUND_ROBIN
                      ? "Calendly picks the closer who is free."
                      : `Books on ${closer}'s own Calendly.`}
                  </p>
                )}
                {!calendly && closer === ROUND_ROBIN && closers.length > 0 && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
                    <Shuffle size={10} /> Assigned when you confirm — picks the closer with the lowest booked load.
                  </p>
                )}
                {!calendly && closer === ROUND_ROBIN && closers.length === 0 && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    No closers on the team yet: the call is booked without a closer.
                  </p>
                )}
              </Field>

              <Field label="Selected Date & Time (ET)">
                <div
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[13px] transition ${
                    slot
                      ? conflictForSlot
                        ? "border-amber-400/40 bg-amber-500/10 text-amber-100"
                        : "border-emerald-400/40 bg-emerald-400/10 text-emerald-100"
                      : "border-dashed border-white/15 bg-white/[0.02] text-slate-500"
                  } ${slotSetterPulse ? "animate-pulse" : ""}`}
                >
                  {slot ? (
                    <>
                      <Check size={13} />
                      <span className="font-medium">{formatDayYear(slot)}</span>
                      <span className="text-slate-300">·</span>
                      <span>{formatTime(slot)}</span>
                    </>
                  ) : (
                    <span>Pick an open slot on the right →</span>
                  )}
                </div>
              </Field>

              {conflictForSlot && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[12px] font-medium text-amber-100">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  <span>
                    {conflictForSlot.kind === "block"
                      ? `${closerForConflictLabel} has a time block at this slot.`
                      : `${closerForConflictLabel} already has ${
                          conflictForSlot.leadName ? `a call with ${conflictForSlot.leadName}` : "a booking"
                        } at this time.`}{" "}
                    Double booking is allowed — confirm if you still want to book.
                  </span>
                </div>
              )}

              {(bookError || calendlyError) && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-[12px] font-medium text-red-100"
                >
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  <span>
                    {bookError || calendlyError}{" "}
                    {calendlyError && !bookError && (
                      <button type="button" onClick={reload} className="underline">
                        Try again
                      </button>
                    )}
                  </span>
                </div>
              )}

              <Field label="Notes (optional)">
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  className={input}
                  placeholder="Qualification notes for the closer"
                />
              </Field>
            </div>
          </section>

          {/* RIGHT · Live closers calendar */}
          <section className="flex min-h-0 min-w-0 flex-col overflow-hidden">
            {/* Tabs */}
            <div className="shrink-0 border-b border-white/10 px-5 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <CalendarTabPill
                  label={calendly ? "Round Robin" : "Team View"}
                  active={viewTab === "team"}
                  onClick={() => pickTab("team")}
                />
                {closers.map((c) => (
                  <CalendarTabPill
                    key={c}
                    label={c}
                    active={viewTab === c}
                    onClick={() => pickTab(c)}
                    avatar
                  />
                ))}
              </div>
              {/* Week nav */}
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOffsetWeeks((o) => o - 1)}
                  className="rounded-full border border-white/10 p-1.5 text-slate-300 hover:text-white"
                  aria-label="Previous week"
                >
                  <ChevronLeft size={13} />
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
                  <ChevronRight size={13} />
                </button>
                <span className="ml-auto text-[12px] font-medium text-slate-300">
                  {etWeekRangeLabel(days[0]!, days[6]!)}
                </span>
              </div>
              {/* Legend */}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] text-slate-400">
                {calendly && (
                  <LegendDot
                    colour="rgba(52,211,153,0.45)"
                    label={
                      calendlyLoading
                        ? "Reading Calendly's open times…"
                        : calendly.times.length
                          ? `Open in Calendly (${calendly.times.length})`
                          : "No open times in Calendly this week"
                    }
                  />
                )}
                <LegendDot colour={EVENT_KINDS["booking-triaged"].fill} label="Triage" />
                <LegendDot colour={EVENT_KINDS["booking-outbound"].fill} label="Outbound" />
                <LegendDot colour={EVENT_KINDS["booking-direct"].fill} label="Direct" />
                <LegendEdge colour={EDGE_COLORS["edge-confirmed"]} label="Confirmed" />
                <LegendEdge colour={EDGE_COLORS["edge-unconfirmed"]} label="Unconfirmed" />
              </div>
            </div>

            {/* Week grid */}
            <div className="min-h-0 flex-1 overflow-auto px-5 pb-5 pt-3">
              <OutOfViewTimes times={openTimes ?? []} selected={slot} onPick={(iso) => pickSlotFromGrid(iso)} />
              <WeekGrid
                openTimes={openTimes}
                days={days}
                events={visibleEvents}
                now={now}
                isCivilToday={isCivilToday}
                selectedSlot={slot}
                onPickOpen={(iso) => pickSlotFromGrid(iso)}
                onPickBooking={(ev) => {
                  pickSlotFromGrid(ev.startISO, ev.closer);
                }}
                onPickBlock={(ev) => {
                  pickSlotFromGrid(ev.startISO, ev.rep);
                }}
              />
            </div>
          </section>
        </div>

        {/* Footer */}
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-black/25 px-6 py-3">
          <div className="text-[11.5px] text-slate-400">
            {calendly
              ? calendly.on
                ? "Confirming books it in Calendly, which sends the lead the invite and reminders."
                : "Preview: booking through Calendly is switched off, so nothing can be confirmed here."
              : "Clicking a booked or blocked slot on the right still allows double booking with a warning."}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={actionBtn}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={!slot || booking || !week || (calendly !== null && !calendly.on)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
                conflictForSlot
                  ? "border-amber-400/60 bg-amber-500/25 text-amber-50 hover:bg-amber-500/35"
                  : "border-emerald-400/50 bg-emerald-400/20 text-emerald-50 hover:bg-emerald-400/30"
              }`}
              title={conflictForSlot ? "Confirm with double-booking warning" : "Confirm this booking"}
            >
              <Check size={14} /> {booking ? "Booking…" : "Confirm Booking"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );

  if (typeof document === "undefined") return drawer;
  return createPortal(drawer, document.body);
}

// ---------- Small UI helpers (scoped to this file) ----------

const input =
  "w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[13px] text-white placeholder:text-slate-500 focus:border-white/25 focus:bg-black/35 focus:outline-none";

/** `group`: several buttons under one heading, not a <label> (clicking its text would press the first button). */
function Field({ label, group, children }: { label: string; group?: boolean; children: React.ReactNode }) {
  const Tag = group ? "div" : "label";
  return (
    <Tag className="block">
      <span className="mb-1.5 block text-[11px] uppercase tracking-[0.1em] text-slate-400">{label}</span>
      {children}
    </Tag>
  );
}

function WhatsappToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition ${
        value
          ? "border-emerald-400/50 bg-emerald-500/10 text-emerald-100"
          : "border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.06]"
      }`}
      title={value ? "Yes — WhatsApp group created" : "No — no WhatsApp group yet"}
    >
      <div className="min-w-0">
        <div className="text-[11px] uppercase tracking-[0.1em] text-slate-400">WhatsApp Group Created</div>
        <div className={`mt-0.5 text-[13px] font-medium ${value ? "text-emerald-200" : "text-slate-300"}`}>
          {value ? "Yes · noted for closer handoff" : "No · tick when you've made the group"}
        </div>
      </div>
      <span
        className={`relative inline-flex h-6 w-11 items-center rounded-full border transition ${
          value ? "border-emerald-400/60 bg-emerald-500/40" : "border-white/15 bg-white/[0.08]"
        }`}
      >
        <span
          className={`inline-flex h-4 w-4 items-center justify-center rounded-full bg-white transition ${
            value ? "translate-x-6" : "translate-x-1"
          }`}
        >
          {value && <Check size={11} className="text-emerald-600" />}
        </span>
      </span>
    </button>
  );
}

function CalendarTabPill({
  label,
  active,
  onClick,
  avatar,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  avatar?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition ${
        active ? "bg-white/[0.14] text-white" : "text-slate-400 hover:bg-white/[0.06] hover:text-white"
      }`}
    >
      {avatar && <Avatar name={label} size={16} />}
      {label}
    </button>
  );
}

function LegendDot({ colour, label, hatch }: { colour: string; label: string; hatch?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2 py-0.5">
      <span
        className="h-2.5 w-3.5 rounded-sm"
        style={{
          background: hatch
            ? `repeating-linear-gradient(135deg, rgba(255,255,255,0.03) 0 3px, rgba(255,255,255,0.09) 3px 6px), ${colour}`
            : colour,
          border: hatch ? "1px dashed rgba(255,255,255,0.22)" : undefined,
        }}
      />
      {label}
    </span>
  );
}

function LegendEdge({ colour, label }: { colour: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2 py-0.5">
      <span className="h-3 w-[3px] rounded-sm" style={{ background: colour }} />
      {label}
    </span>
  );
}

// ---------- Week grid ----------

/** Open times earlier or later than the hours the calendar shows. */
function OutOfViewTimes({ times, selected, onPick }: { times: string[]; selected: string; onPick: (iso: string) => void }) {
  const hidden = times.filter((iso) => {
    const min = minutesIntoView(iso);
    return min < 0 || min >= hoursInView() * 60;
  });
  if (!hidden.length) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
      Also open:
      {hidden.map((iso) => (
        <button
          key={iso}
          type="button"
          onClick={() => onPick(iso)}
          className={`rounded-full border px-2 py-0.5 ${
            iso === selected ? "border-emerald-300 bg-emerald-400/40 text-white" : "border-emerald-400/40 text-emerald-100 hover:bg-emerald-400/15"
          }`}
        >
          {formatDayYear(iso)}, {formatTime(iso)}
        </button>
      ))}
    </div>
  );
}

function WeekGrid({
  openTimes,
  days,
  events,
  now,
  isCivilToday,
  selectedSlot,
  onPickOpen,
  onPickBooking,
  onPickBlock,
}: {
  /** Calendly's open times: the only ones that can be picked. null = any half hour. */
  openTimes: string[] | null;
  days: { y: number; m: number; d: number }[];
  events: CalEvent[];
  now: Date;
  isCivilToday: (c: { y: number; m: number; d: number }) => boolean;
  selectedSlot: string;
  onPickOpen: (iso: string) => void;
  onPickBooking: (ev: CalEvent) => void;
  onPickBlock: (ev: CalEvent) => void;
}) {
  const totalHeight = hoursInView() * HOUR_PX;
  const nowTopPct = nowOffsetPct(now);
  return (
    <div className="relative" style={{ width: "100%", minWidth: 760 }}>
      <div className="sticky top-0 z-10 flex border-b border-white/10 bg-[rgba(16,16,20,0.9)] backdrop-blur">
        <div style={{ width: TIME_COL_PX }} className="shrink-0" />
        {days.map((d) => {
          const isToday = isCivilToday(d);
          return (
            <div
              key={`${d.y}-${d.m}-${d.d}`}
              className={`min-w-0 flex-1 border-l border-white/10 px-2 py-2 text-center text-[11.5px] ${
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
              <div className="font-semibold">{etDayLabel(d)}</div>
            </div>
          );
        })}
      </div>
      <div className="flex" style={{ height: totalHeight }}>
        <div
          style={{ width: TIME_COL_PX }}
          className="relative shrink-0 border-r border-white/10 text-right"
        >
          {Array.from({ length: hoursInView() }, (_, i) => DAY_START_HOUR + i).map((h) => (
            <div key={h} className="pr-2 text-[10px] text-slate-500" style={{ height: HOUR_PX }}>
              <span style={{ position: "relative", top: -5 }}>{hourLabel(h)}</span>
            </div>
          ))}
        </div>
        {days.map((d) => (
          <DayCol
            key={`${d.y}-${d.m}-${d.d}`}
            day={d}
            openTimes={openTimes}
            events={events}
            totalHeight={totalHeight}
            isToday={isCivilToday(d)}
            nowTopPct={nowTopPct}
            selectedSlot={selectedSlot}
            onPickOpen={onPickOpen}
            onPickBooking={onPickBooking}
            onPickBlock={onPickBlock}
          />
        ))}
      </div>
    </div>
  );
}

function DayCol({
  day,
  openTimes,
  events,
  totalHeight,
  isToday,
  nowTopPct,
  selectedSlot,
  onPickOpen,
  onPickBooking,
  onPickBlock,
}: {
  openTimes: string[] | null;
  day: { y: number; m: number; d: number };
  events: CalEvent[];
  totalHeight: number;
  isToday: boolean;
  nowTopPct: number;
  selectedSlot: string;
  onPickOpen: (iso: string) => void;
  onPickBooking: (ev: CalEvent) => void;
  onPickBlock: (ev: CalEvent) => void;
}) {
  const dayEvents = useMemo(
    () => events.filter((ev) => sameCivilDay(ev.startISO, day)),
    [events, day],
  );
  const laid = useMemo(() => layoutDay(dayEvents), [dayEvents]);
  const totalMin = hoursInView() * 60;

  // Build pickable empty slots between DAY_START and DAY_END (ET local).
  const slots = useMemo(
    () =>
      openTimes
        ? openTimes
            .filter((iso) => sameCivilDay(iso, day))
            .map((iso) => ({ iso, label: formatTime(iso), startMin: minutesIntoView(iso) }))
            .filter((s) => s.startMin >= 0 && s.startMin < hoursInView() * 60)
        : buildDaySlots(day),
    [day, openTimes],
  );
  const selectedInThisDay = selectedSlot && sameCivilDay(selectedSlot, day) ? selectedSlot : "";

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
      {Array.from({ length: hoursInView() }, (_, i) => (
        <div key={i} className="border-b border-white/5" style={{ height: HOUR_PX }} />
      ))}

      {/* Open empty slots — half-hour targets inside working hours */}
      {slots.map((s) => {
        const topPct = (s.startMin / totalMin) * 100;
        const heightPct = (SLOT_MINUTES / totalMin) * 100;
        const isSelected = s.iso === selectedInThisDay;
        return (
          <button
            key={s.iso}
            type="button"
            onClick={() => onPickOpen(s.iso)}
            style={{
              position: "absolute",
              top: `${topPct}%`,
              height: `${heightPct}%`,
              left: 0,
              right: 0,
            }}
            className={`group mx-0.5 rounded-sm transition ${openTimes ? "z-[3] text-[10.5px] font-semibold text-emerald-50" : "z-[1]"} ${
              openTimes
                ? isSelected
                  ? "border border-emerald-200 bg-emerald-400/70"
                  : "border border-emerald-400/50 bg-emerald-400/25 hover:bg-emerald-400/45"
                : isSelected
                ? "border border-emerald-400/70 bg-emerald-400/15"
                : "border border-transparent hover:border-emerald-400/30 hover:bg-emerald-400/5"
            }`}
            title={s.label}
            aria-label={`Pick ${s.label}`}
          >
            {openTimes ? s.label.replace(" ET", "") : null}
          </button>
        );
      })}

      {laid.map((n) => (
        <EventBlock
          key={n.event.id}
          laid={n}
          faded={!!openTimes}
          onClick={() => {
            const fam = EVENT_KINDS[n.event.type].family;
            if (fam === "block") onPickBlock(n.event);
            else if (fam === "booking") onPickBooking(n.event);
          }}
        />
      ))}

      {isToday && nowTopPct >= 0 && nowTopPct <= 100 && (
        <div
          className="pointer-events-none absolute left-0 right-0 z-[5]"
          style={{ top: `${nowTopPct}%`, borderTop: "2px solid #ff453a" }}
        >
          <span
            className="absolute -left-[5px] -top-[5px] h-3 w-3 rounded-full"
            style={{ background: "#ff453a" }}
          />
        </div>
      )}
    </div>
  );
}

function EventBlock({
  laid,
  faded,
  onClick,
}: {
  /** Shown for context only, behind Calendly's open times. */
  faded: boolean;
  laid: ReturnType<typeof layoutDay>[number];
  onClick: () => void;
}) {
  const ev = laid.event;
  const meta = EVENT_KINDS[ev.type];
  const edge = EDGE_COLORS[ev.edge];
  const isBlock = meta.family === "block";
  const isMeeting = meta.family === "meeting";
  const style: CSSProperties = {
    position: "absolute",
    top: `${laid.topPct}%`,
    height: `${laid.heightPct}%`,
    left: `calc(${laid.leftPct}% + 2px)`,
    width: `calc(${laid.widthPct}% - 4px)`,
    background: isBlock
      ? `repeating-linear-gradient(135deg, rgba(255,255,255,0.03) 0 4px, rgba(255,255,255,0.09) 4px 8px), ${meta.fill}`
      : meta.fill,
    borderLeft: `3px solid ${edge}`,
    color: meta.text,
    opacity: faded ? 0.4 : isBlock ? 0.9 : 1,
    pointerEvents: faded ? "none" : undefined,
    cursor: isMeeting ? "default" : "pointer",
  };
  const timeStr = formatTime(ev.startISO).replace(" ET", "");
  const title = isBlock ? "Blocked" : ev.title;
  return (
    <button
      type="button"
      onClick={isMeeting ? undefined : onClick}
      style={style}
      className="z-[2] overflow-hidden rounded-md px-1.5 py-1 text-left text-[10.5px] leading-tight transition hover:brightness-125"
      title={isBlock ? `Blocked · ${timeStr}` : `${ev.title} · ${timeStr}`}
    >
      <div className="truncate font-semibold">{title}</div>
      <div className="truncate text-[9.5px] opacity-80">{timeStr}</div>
    </button>
  );
}

// ---------- Helpers ----------

/** The closer to book with, or "" when the team has no closers. */
function pickRoundRobinCloser(closers: readonly string[], allEvents: CalEvent[], slotIso: string): string {
  // Pick the closer with the fewest bookings in the ±7 day window around
  // the chosen slot, avoiding any closer already busy at the slot itself.
  const slotStart = new Date(slotIso).getTime();
  const slotEnd = slotStart + DEFAULT_CALL_MIN * 60_000;
  const windowStart = slotStart - 3 * 24 * 3600_000;
  const windowEnd = slotStart + 4 * 24 * 3600_000;
  const load = new Map<string, number>();
  const busyAtSlot = new Set<string>();
  for (const closer of closers) load.set(closer, 0);
  for (const ev of allEvents) {
    const fam = EVENT_KINDS[ev.type].family;
    if (fam === "booking" && ev.closer && load.has(ev.closer)) {
      const t = new Date(ev.startISO).getTime();
      if (t >= windowStart && t <= windowEnd) {
        load.set(ev.closer, (load.get(ev.closer) ?? 0) + 1);
      }
    }
    const checkRep = fam === "booking" ? ev.closer : fam === "block" ? ev.rep : null;
    if (checkRep && closers.includes(checkRep)) {
      const evStart = new Date(ev.startISO).getTime();
      const evEnd = new Date(ev.endISO).getTime();
      if (slotStart < evEnd && slotEnd > evStart) busyAtSlot.add(checkRep);
    }
  }
  // Prefer the lightest-loaded closer who isn't already busy; fall back to
  // the lightest-loaded closer overall if everyone is busy.
  const ranked = [...closers].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0));
  const free = ranked.find((c) => !busyAtSlot.has(c));
  return free ?? ranked[0] ?? "";
}

function buildDaySlots(day: { y: number; m: number; d: number }): {
  iso: string;
  label: string;
  startMin: number;
}[] {
  const out: { iso: string; label: string; startMin: number }[] = [];
  for (let h = DAY_START; h < DAY_END; h++) {
    for (let m = 0; m < 60; m += SLOT_MINUTES) {
      const iso = isoAtET(day.y, day.m, day.d, h, m);
      const label = formatTime(iso);
      const startMin = (h - DAY_START_HOUR) * 60 + m;
      out.push({ iso, label, startMin });
    }
  }
  return out;
}

/** Minutes from the top of the calendar to this time (ET). */
function minutesIntoView(iso: string): number {
  return (nowOffsetPct(new Date(iso)) / 100) * hoursInView() * 60;
}

function isoAtET(y: number, m: number, d: number, hour: number, minute: number): string {
  return zonedETISO(y, m, d, hour, minute);
}

function hourLabel(h: number): string {
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}
