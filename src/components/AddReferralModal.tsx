import { useState } from "react";
import { UserPlus, X, Gift } from "lucide-react";
import { useCrm } from "../state/CrmContext";

/**
 * Add Referral modal — opened from a signed client's lead page or from the
 * Signed Clients · Referral List. Creates a brand-new lead linked back to
 * the referrer with the $2,000 referral offer noted. Raff spec'd this on
 * 17 Dec so the team can turn signed clients into a referral pipeline
 * without leaving the list.
 */
export function AddReferralModal({
  fromLeadId,
  fromLeadName,
  onClose,
  onCreated,
}: {
  fromLeadId: string;
  fromLeadName: string;
  onClose: () => void;
  onCreated?: (leadId: string) => void;
}) {
  const { addReferral } = useCrm();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");

  function submit() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const id = addReferral(fromLeadId, { name: trimmed, email, phone, note });
    if (id) onCreated?.(id);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-end bg-black/50 px-4 py-6 sm:items-center sm:justify-center">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#141416] text-[13px] text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-slate-400">
              <UserPlus size={12} /> Add Referral
            </div>
            <h2 className="mt-0.5 text-[15px] font-semibold text-white">
              From {fromLeadName}
            </h2>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-white/5 hover:text-white">
            <X size={14} />
          </button>
        </div>
        <div className="space-y-3 px-4 py-3">
          <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-100">
            <Gift size={14} className="text-emerald-300" />
            <span className="font-medium">$2,000 referral offer</span>
            <span className="text-emerald-200/70">paid on a signed deal.</span>
          </div>
          <Field label="Referral Name">
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Alex Rivers"
              className={input}
            />
          </Field>
          <Field label="Email (optional)">
            <input value={email} onChange={(e) => setEmail(e.target.value)} className={input} placeholder="alex@example.com" />
          </Field>
          <Field label="Phone (optional)">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className={input} placeholder="+1 (555) 123-4567" />
          </Field>
          <Field label="Note (optional)">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className={input}
              placeholder={`What ${fromLeadName.split(" ")[0]} said about them`}
            />
          </Field>
        </div>
        <div className="flex justify-end gap-2 border-t border-white/10 bg-black/20 px-4 py-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[12px] font-medium text-white/80 hover:bg-white/[0.1]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!name.trim()}
            className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-400/15 px-3 py-1 text-[12px] font-medium text-emerald-100 hover:bg-emerald-400/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <UserPlus size={13} /> Add Referral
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
