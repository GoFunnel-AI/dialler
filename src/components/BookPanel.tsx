import { useMemo, useState } from "react";
import { CalendarPlus, Check, Lock, X } from "lucide-react";
import type { Contact, Lead } from "../types";
import { useCrm } from "../state/CrmContext";
import { PILL_BASE, actionBtn, pillToneClass } from "./ui";

/**
 * Lightweight mock of the in-app Calendly booking panel Raff asked for on
 * Dec 2026. Opens from any lead-bound surface (Lead Page, Power Dialer),
 * pre-filled with the lead's name/email/phone. On confirm we create a
 * "Demo Booked" opportunity marked as directly booked (no manual set entry).
 */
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
  const { addOpportunity, addActivity, flash } = useCrm();
  const name = lead.name;
  const [email, setEmail] = useState(contact?.email ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const slots = useMemo(buildMockSlots, []);
  const [slot, setSlot] = useState<string>(slots[0]?.iso ?? "");
  const [notes, setNotes] = useState("");

  function confirm() {
    if (!slot) return;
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
      bookedVia: "calendly",
      confirmed: true,
      confirmationStatus: "Confirmed",
    });
    addActivity({
      leadId: lead.id,
      contactId: contact?.id ?? "",
      kind: "meeting",
      at: nowIso,
      user: "You",
      body: `Booked via in-app Calendly · ${new Date(slot).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`,
    });
    flash("Demo booked");
    onBooked?.();
    onClose();
    void email;
    void phone;
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-end bg-black/50 px-4 py-6 sm:items-center sm:justify-center">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#141416] text-[13px] text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-400">
              <CalendarPlus size={12} /> Book a call · Calendly
            </div>
            <h2 className="mt-0.5 text-[15px] font-semibold text-white">{name}</h2>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-white/5 hover:text-white">
            <X size={14} />
          </button>
        </div>
        <div className="space-y-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <span className={`${PILL_BASE} ${pillToneClass("slate")}`}>Discovery · 30 min</span>
            <span className={`${PILL_BASE} ${pillToneClass("emerald")}`}>In-app booking</span>
            <span className="inline-flex items-center gap-1"><Lock size={10} /> Mock Calendly</span>
          </div>
          <Field label="Name"><input disabled value={name} className={input} /></Field>
          <Field label="Email"><input value={email} onChange={(e) => setEmail(e.target.value)} className={input} /></Field>
          <Field label="Phone"><input value={phone} onChange={(e) => setPhone(e.target.value)} className={input} /></Field>
          <Field label="Pick a time (ET)">
            <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-auto rounded-lg border border-white/10 bg-black/20 p-1.5">
              {slots.map((s) => {
                const active = s.iso === slot;
                return (
                  <button
                    key={s.iso}
                    type="button"
                    onClick={() => setSlot(s.iso)}
                    className={`rounded-md border px-2 py-1 text-left text-[12px] ${
                      active
                        ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-100"
                        : "border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.07]"
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="Notes (optional)">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={input} placeholder="Qualification notes for the closer" />
          </Field>
        </div>
        <div className="flex justify-end gap-2 border-t border-white/10 bg-black/20 px-4 py-2">
          <button type="button" onClick={onClose} className={actionBtn}>Cancel</button>
          <button
            type="button"
            onClick={confirm}
            className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-400/15 px-3 py-1 text-[12px] font-medium text-emerald-100 hover:bg-emerald-400/25"
          >
            <Check size={13} /> Confirm booking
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

/**
 * Build the next ~8 half-hour slots starting from the next hour today.
 */
function buildMockSlots(): { iso: string; label: string }[] {
  const out: { iso: string; label: string }[] = [];
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + 1);
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getTime() + i * 30 * 60_000);
    const label = d.toLocaleString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    out.push({ iso: d.toISOString(), label });
  }
  return out;
}
