import { useMemo, useState } from "react";
import { AlertTriangle, CalendarPlus, Check, ChevronLeft, ChevronRight, Lock, X } from "lucide-react";
import type { Contact, Lead, BookingType } from "../types";
import { BOOKING_TYPES } from "../types";
import { useCrm } from "../state/CrmContext";
import { CLOSERS } from "../data/seed";
import { tzForPhone, tzLabel } from "../lib/leadTz";
import { PILL_BASE, actionBtn, pillToneClass } from "./ui";

/**
 * Calendly-style "Book Them In" panel Raff asked for on 17 Dec. Opens from
 * any lead-bound surface (Lead Page, Power Dialer) pre-filled with the
 * lead's name/email/phone. The flow is:
 *
 *   1. Pick which closer owns the call (defaults to lead.closer).
 *   2. Scroll a 7-day strip.
 *   3. Pick a 30-min slot between 8am and 7pm in the lead's local time.
 *   4. The panel checks every closer's existing opportunities and greys
 *      out slots that would double-book them (red "busy" pill).
 *   5. Pick a booking type (Direct / Triage / Outbound / DM Setter).
 *   6. Confirm → creates a "Demo Booked" opportunity + a timeline entry.
 */

const SLOT_MINUTES = 30;
const DAY_START_HOUR = 8;
const DAY_END_HOUR = 19;
const DEFAULT_CALL_MIN = 30;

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
  const { state, addOpportunity, addActivity, flash } = useCrm();
  const name = lead.name;
  const [email, setEmail] = useState(contact?.email ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [notes, setNotes] = useState("");
  const [closer, setCloser] = useState<string>(lead.closer || CLOSERS[0]);
  const [bookingType, setBookingType] = useState<BookingType>(lead.closer ? "Triage" : "Direct");
  const days = useMemo(() => buildDays(7), []);
  const [dayIdx, setDayIdx] = useState(0);
  const [slot, setSlot] = useState<string>("");

  // Opportunities that already hold a time slot on the selected day for the
  // selected closer. Used to grey out slots and prevent double booking.
  const closerBookings = useMemo(() => {
    const day = days[dayIdx]!.date;
    const start = startOfDayLocal(day);
    const end = new Date(start.getTime() + 24 * 60 * 60_000);
    return state.opportunities
      .filter((opp) => {
        if (!opp.demoAt) return false;
        // Match by current closer either on the lead or the opp's lead.
        const oppLead = state.leads.find((l) => l.id === opp.leadId);
        if (!oppLead) return false;
        if (oppLead.closer !== closer) return false;
        const at = new Date(opp.demoAt);
        return at >= start && at < end;
      })
      .map((opp) => ({
        at: new Date(opp.demoAt).getTime(),
        dur: DEFAULT_CALL_MIN,
        oppId: opp.id,
        leadName: state.leads.find((l) => l.id === opp.leadId)?.name ?? "Lead",
      }));
  }, [closer, dayIdx, days, state.leads, state.opportunities]);

  const tz = tzLabel(tzForPhone(contact?.phone));
  const slots = useMemo(() => buildSlots(days[dayIdx]!.date), [days, dayIdx]);
  const slotConflicts = useMemo(() => {
    const out: Record<string, { leadName: string } | undefined> = {};
    for (const s of slots) {
      const sStart = new Date(s.iso).getTime();
      const sEnd = sStart + DEFAULT_CALL_MIN * 60_000;
      const hit = closerBookings.find((b) => {
        const bStart = b.at;
        const bEnd = bStart + b.dur * 60_000;
        return sStart < bEnd && sEnd > bStart;
      });
      if (hit) out[s.iso] = { leadName: hit.leadName };
    }
    return out;
  }, [slots, closerBookings]);

  const conflictOnPicked = slot ? slotConflicts[slot] : undefined;

  function confirm() {
    if (!slot) return;
    // 17 Dec correction: double bookings are ALLOWED — the closer makes the
    // call. We just warn, we don't block.
    const nowIso = new Date().toISOString();
    addOpportunity({
      leadId: lead.id,
      contactId: contact?.id ?? "",
      status: "Demo Booked",
      confidence: 40,
      value: 0,
      note: notes.trim(),
      setAt: nowIso,
      demoAt: slot,
      bookedVia: bookingType === "Direct" ? "direct" : bookingType === "Outbound" ? "outbound" : bookingType === "DM Setter" ? "dmSetter" : "setter",
      confirmed: true,
      confirmationStatus: "Confirmed",
    });
    addActivity({
      leadId: lead.id,
      contactId: contact?.id ?? "",
      kind: "meeting",
      at: nowIso,
      user: "You",
      body: `Booked ${bookingType} with ${closer} · ${new Date(slot).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })}`,
    });
    flash("Booked them in");
    onBooked?.();
    onClose();
    void email;
    void phone;
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-end bg-black/50 px-4 py-6 sm:items-center sm:justify-center">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/10 bg-[#141416] text-[13px] text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-400">
              <CalendarPlus size={12} /> Book Them In · Calendly-style
            </div>
            <h2 className="mt-0.5 text-[15px] font-semibold text-white">{name}</h2>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-white/5 hover:text-white">
            <X size={14} />
          </button>
        </div>
        <div className="space-y-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <span className={`${PILL_BASE} ${pillToneClass("slate")}`}>Discovery · {DEFAULT_CALL_MIN} min</span>
            <span className={`${PILL_BASE} ${pillToneClass("emerald")}`}>In-app booking</span>
            <span className="inline-flex items-center gap-1"><Lock size={10} /> Lead-local time ({tz})</span>
          </div>
          <Field label="Closer">
            <select
              value={closer}
              onChange={(e) => {
                setCloser(e.target.value);
                setSlot("");
              }}
              className={input}
            >
              {CLOSERS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Booking Type">
            <div className="flex flex-wrap gap-1.5">
              {BOOKING_TYPES.map((bt) => (
                <button
                  key={bt}
                  type="button"
                  onClick={() => setBookingType(bt)}
                  className={`rounded-full border px-2.5 py-1 text-[11.5px] font-medium ${
                    bookingType === bt
                      ? "border-sky-400/50 bg-sky-500/15 text-sky-100"
                      : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
                  }`}
                >
                  {bt}
                </button>
              ))}
            </div>
          </Field>
          <Field label={`Pick a day · ${tz}`}>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDayIdx((i) => Math.max(0, i - 1))}
                disabled={dayIdx === 0}
                className="rounded-full p-1 text-slate-300 hover:bg-white/10 disabled:opacity-30"
                aria-label="Earlier day"
              >
                <ChevronLeft size={14} />
              </button>
              <div className="flex flex-1 gap-1 overflow-x-auto">
                {days.map((d, i) => {
                  const active = i === dayIdx;
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => {
                        setDayIdx(i);
                        setSlot("");
                      }}
                      className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-center text-[11px] ${
                        active
                          ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-100"
                          : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
                      }`}
                    >
                      <div className="font-medium uppercase tracking-wide">{d.weekday}</div>
                      <div className="text-[14px] font-semibold leading-tight">{d.dayNum}</div>
                      <div className="text-[9.5px] opacity-70">{d.monthShort}</div>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setDayIdx((i) => Math.min(days.length - 1, i + 1))}
                disabled={dayIdx === days.length - 1}
                className="rounded-full p-1 text-slate-300 hover:bg-white/10 disabled:opacity-30"
                aria-label="Later day"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </Field>
          <Field label={`Pick a time · 8 AM – 7 PM ${tz}`}>
            <div className="grid max-h-48 grid-cols-4 gap-1.5 overflow-y-auto rounded-lg border border-white/10 bg-black/20 p-1.5">
              {slots.map((s) => {
                const active = s.iso === slot;
                const busy = !!slotConflicts[s.iso];
                return (
                  <button
                    key={s.iso}
                    type="button"
                    onClick={() => setSlot(s.iso)}
                    title={
                      busy
                        ? `Double booking — ${slotConflicts[s.iso]?.leadName} already with ${closer}. Allowed, confirmed with a warning.`
                        : s.label
                    }
                    className={`relative rounded-md border px-2 py-1 text-center text-[11.5px] ${
                      active
                        ? busy
                          ? "border-amber-400/60 bg-amber-500/15 text-amber-100"
                          : "border-emerald-400/40 bg-emerald-400/10 text-emerald-100"
                        : busy
                          ? "border-amber-400/30 bg-amber-500/5 text-amber-200/90 hover:bg-amber-500/10"
                          : "border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.07]"
                    }`}
                  >
                    {s.label}
                    {busy && (
                      <span className="pointer-events-none absolute -right-1 -top-1 flex h-3 w-3 items-center justify-center rounded-full bg-amber-400 text-[8px] font-bold text-slate-900">!</span>
                    )}
                  </button>
                );
              })}
            </div>
          </Field>
          {conflictOnPicked && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 py-1.5 text-[12px] font-medium text-amber-100">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>
                Double booking: {closer} already has a call with {conflictOnPicked.leadName} at this time. Booking is allowed.
              </span>
            </div>
          )}
          <Field label="Email"><input value={email} onChange={(e) => setEmail(e.target.value)} className={input} /></Field>
          <Field label="Phone"><input value={phone} onChange={(e) => setPhone(e.target.value)} className={input} /></Field>
          <Field label="Notes (optional)">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={input} placeholder="Qualification notes for the closer" />
          </Field>
        </div>
        <div className="flex justify-end gap-2 border-t border-white/10 bg-black/20 px-4 py-2">
          <button type="button" onClick={onClose} className={actionBtn}>Cancel</button>
          <button
            type="button"
            onClick={confirm}
            disabled={!slot}
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
              conflictOnPicked
                ? "border-amber-400/50 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30"
                : "border-emerald-400/40 bg-emerald-400/15 text-emerald-100 hover:bg-emerald-400/25"
            }`}
            title={conflictOnPicked ? "Confirm with double-booking warning" : "Book this slot"}
          >
            <Check size={13} /> Book Them In
          </button>
        </div>
      </div>
    </div>
  );
}

const input =
  "w-full rounded-lg border border-white/10 bg-black/20 px-2.5 py-1.5 text-[13px] text-white placeholder:text-slate-500 focus:border-white/20 focus:bg-black/30 focus:outline-none";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] uppercase tracking-wider text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function startOfDayLocal(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

function buildDays(count: number): { iso: string; date: Date; weekday: string; dayNum: string; monthShort: string }[] {
  const today = startOfDayLocal(new Date());
  const out: { iso: string; date: Date; weekday: string; dayNum: string; monthShort: string }[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(today.getTime() + i * 24 * 60 * 60_000);
    out.push({
      iso: d.toISOString(),
      date: d,
      weekday: d.toLocaleDateString([], { weekday: "short" }),
      dayNum: String(d.getDate()),
      monthShort: d.toLocaleDateString([], { month: "short" }),
    });
  }
  return out;
}

function buildSlots(day: Date): { iso: string; label: string }[] {
  const out: { iso: string; label: string }[] = [];
  const base = startOfDayLocal(day);
  for (let h = DAY_START_HOUR; h < DAY_END_HOUR; h++) {
    for (let m = 0; m < 60; m += SLOT_MINUTES) {
      const d = new Date(base);
      d.setHours(h, m, 0, 0);
      const label = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      out.push({ iso: d.toISOString(), label });
    }
  }
  return out;
}
