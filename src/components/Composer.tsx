import { useState, type FormEvent } from "react";
import { firstName, partsET, shiftCivil, zonedETISO } from "../lib/format";
import type { Activity, Lead, OppStatus } from "../types";
import { EMAIL_TEMPLATES, OPP_STATUSES, SMS_TEMPLATES } from "../types";
import { COOLDOWN_SECONDS, TEMPLATE_WHISPERFLOW, useCrm } from "../state/CrmContext";
import { useTeam } from "../state/TeamContext";
import { withNames } from "../lib/team";
import { Modal } from "./ui";

export type ComposerMode = "call" | "sms" | "email" | "note" | "meeting" | "task" | "opportunity";

function tomorrowInput(): string {
  const p = partsET(new Date());
  const c = shiftCivil(p.y, p.m, p.d, 1);
  return `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}T14:00`;
}

function todayInput(): string {
  const p = partsET(new Date());
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

function fromDateTime(value: string): string {
  const [date, time] = value.split("T");
  const [y, m, d] = (date ?? "").split("-").map(Number);
  const [hh, mm] = (time ?? "09:00").split(":").map(Number);
  return zonedETISO(y || 2026, m || 1, d || 1, hh || 0, mm || 0);
}

function fromDate(value: string, hour = 17): string {
  const [y, m, d] = value.split("-").map(Number);
  return zonedETISO(y || 2026, m || 1, d || 1, hour, 0);
}

const labelCls = "mb-1 block text-[12px] font-medium text-slate-600";
const inputCls = "w-full rounded-lg border border-white/10 bg-[#1c1c1e] px-3 py-2 text-[13px] text-[#f5f5f7] outline-none focus:border-[#0a84ff]";

export function Composer({
  lead,
  mode,
  noteOppId,
  onClose,
}: {
  lead: Lead;
  mode: ComposerMode;
  noteOppId?: string | null;
  onClose: () => void;
}) {
  const { state, addActivity, addTask, addOpportunity, updateOpportunity, updateLead, flash, cooldownRemaining, sendWhisperflow, logDial, touchDial } = useCrm();
  const contact = state.contacts.find((item) => item.leadId === lead.id);
  const me = state.session.signedInAs ?? "";
  const team = useTeam();
  const users = withNames([me], team.members.map((m) => m.name));
  const [user, setUser] = useState(me);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<NonNullable<Activity["outcome"]>>("attempted");
  const [minutes, setMinutes] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [body, setBody] = useState(mode === "sms" ? TEMPLATE_WHISPERFLOW(me.split(" ")[0] ?? me) : "");
  const [subject, setSubject] = useState("");
  const [when, setWhen] = useState(tomorrowInput());
  const [due, setDue] = useState(todayInput());
  const [title, setTitle] = useState("Demo");
  const [status, setStatus] = useState<OppStatus>("Demo Booked");
  const [confidence, setConfidence] = useState(40);
  const [value, setValue] = useState(18000);
  const cooldown = cooldownRemaining(lead.id);
  const callBlocked = mode === "call" && cooldown > 0;

  function chooseOutcome(next: NonNullable<Activity["outcome"]>) {
    setOutcome(next);
    if (next === "attempted") {
      setMinutes(0);
      setSeconds(0);
    } else if (next === "answered") {
      setMinutes(3);
      setSeconds(0);
    } else {
      setMinutes(0);
      setSeconds(20);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const at = new Date().toISOString();
    if (mode === "call") {
      const result = logDial({ leadId: lead.id, outcome, durationSec: minutes * 60 + seconds });
      if (!result.ok) {
        setError(result.reason ?? "Call blocked.");
        return;
      }
      if (body.trim()) {
        addActivity({
          leadId: lead.id,
          contactId: contact?.id ?? "",
          kind: "note",
          at,
          user,
          body: body.trim(),
        });
      }
      touchDial();
      flash("Call logged");
      onClose();
      return;
    }
    if (mode === "sms") {
      if (!body.trim()) return setError("Write the message first.");
      addActivity({
        leadId: lead.id,
        contactId: contact?.id ?? "",
        kind: "sms",
        at,
        user,
        direction: "outbound",
        body: body.trim(),
        syncedFrom: "twilio",
      });
      flash("SMS logged");
      onClose();
      return;
    }
    if (mode === "email") {
      if (!subject.trim() || !body.trim()) return setError("Add a subject and a message.");
      addActivity({
        leadId: lead.id,
        contactId: contact?.id ?? "",
        kind: "email",
        at,
        user,
        direction: "outbound",
        subject: subject.trim(),
        preview: body.trim().slice(0, 160),
        body: body.trim(),
      });
      flash("Email logged");
      onClose();
      return;
    }
    if (mode === "note") {
      if (!body.trim()) return setError("Write the note first.");
      addActivity({
        leadId: lead.id,
        contactId: contact?.id ?? "",
        kind: "note",
        at,
        user,
        body: body.trim(),
      });
      if (noteOppId) {
        const opp = state.opportunities.find((item) => item.id === noteOppId);
        const next = opp?.note ? `${opp.note}\n${body.trim()}` : body.trim();
        updateOpportunity(noteOppId, { note: next });
      }
      flash("Note added");
      onClose();
      return;
    }
    if (mode === "meeting") {
      if (!title.trim()) return setError("Name the meeting.");
      addActivity({
        leadId: lead.id,
        contactId: contact?.id ?? "",
        kind: "meeting",
        at: fromDateTime(when),
        user,
        title: title.trim(),
        durationSec: 1800,
        body: body.trim() || undefined,
      });
      flash("Meeting logged");
      onClose();
      return;
    }
    if (mode === "task") {
      if (!title.trim()) return setError("Name the task.");
      addTask({
        leadId: lead.id,
        text: title.trim(),
        dueAt: fromDate(due),
        assignee: user,
      });
      flash("Task added");
      onClose();
      return;
    }
    addOpportunity({
      leadId: lead.id,
      contactId: contact?.id ?? "",
      status,
      confidence: Math.max(0, Math.min(100, confidence)),
      value: Math.max(0, value),
      note: body.trim(),
      setAt: at,
      demoAt: fromDateTime(when),
    });
    if (lead.status === "Potential" && (status === "Demo Booked" || status === "Demo Completed" || status === "Won")) {
      updateLead(lead.id, { status: "Qualified", owner: lead.closer });
    }
    flash("Opportunity added");
    onClose();
  }

  const titles: Record<ComposerMode, string> = {
    call: `Log a call with ${lead.name}`,
    sms: `Log an SMS to ${lead.name}`,
    email: `Log an email to ${lead.name}`,
    note: "Add a note",
    meeting: "Log a meeting",
    task: "Add a task",
    opportunity: "Add an opportunity",
  };

  return (
    <Modal title={titles[mode]} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 px-4 py-4">
        {mode !== "opportunity" && mode !== "task" && (
          <label className="block">
            <span className={labelCls}>Logged as</span>
            <select className={inputCls} value={user} onChange={(event) => setUser(event.target.value)}>
              {users.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        )}
        {mode === "task" && (
          <label className="block">
            <span className={labelCls}>Assignee</span>
            <select className={inputCls} value={user} onChange={(event) => setUser(event.target.value)}>
              {users.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        )}
        {mode === "call" && callBlocked && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-800">
            <p className="font-semibold">Cooldown active</p>
            <p>
              A dial to this lead was just logged. The next dial opens in {cooldown}s (of {COOLDOWN_SECONDS}s). Send the
              Whisperflow text instead.
            </p>
            <button
              type="button"
              onClick={() => {
                sendWhisperflow(lead.id);
                onClose();
              }}
              className="mt-2 rounded-full bg-[#0a84ff] px-3 py-1 text-[12px] font-semibold text-white"
            >
              Send Whisperflow text
            </button>
          </div>
        )}
        {mode === "call" && (
          <>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ["attempted", "No answer"],
                  ["answered", "Connected"],
                  ["voicemail", "Voicemail"],
                ] as const
              ).map(([id, text]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => chooseOutcome(id)}
                  className={`rounded-lg border px-2 py-2 text-[13px] font-medium ${outcome === id ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-600"}`}
                >
                  {text}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className={labelCls}>Minutes</span>
                <input className={inputCls} type="number" min={0} value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} />
              </label>
              <label>
                <span className={labelCls}>Seconds</span>
                <input className={inputCls} type="number" min={0} max={59} value={seconds} onChange={(event) => setSeconds(Number(event.target.value))} />
              </label>
            </div>
          </>
        )}
        {(mode === "email" || mode === "sms") && (
          <TemplatesRow
            mode={mode}
            lead={lead}
            me={me}
            onPick={(t) => {
              if (mode === "email") {
                setSubject(interpolate(t.subject ?? "", lead, me));
                setBody(interpolate(t.body, lead, me));
              } else {
                setBody(interpolate(t.body, lead, me));
              }
            }}
          />
        )}
        {(mode === "email" || mode === "meeting" || mode === "task") && (
          <label className="block">
            <span className={labelCls}>{mode === "email" ? "Subject" : mode === "task" ? "Task" : "Title"}</span>
            <input className={inputCls} value={mode === "email" ? subject : title} onChange={(event) => (mode === "email" ? setSubject(event.target.value) : setTitle(event.target.value))} />
          </label>
        )}
        {mode === "meeting" && (
          <label className="block">
            <span className={labelCls}>When (US Eastern)</span>
            <input className={inputCls} type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
          </label>
        )}
        {mode === "task" && (
          <label className="block">
            <span className={labelCls}>Due (US Eastern)</span>
            <input className={inputCls} type="date" value={due} onChange={(event) => setDue(event.target.value)} />
          </label>
        )}
        {mode === "opportunity" && (
          <>
            <label className="block">
              <span className={labelCls}>Status</span>
              <select className={inputCls} value={status} onChange={(event) => setStatus(event.target.value as OppStatus)}>
                {OPP_STATUSES.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className={labelCls}>Confidence %</span>
                <input className={inputCls} type="number" min={0} max={100} value={confidence} onChange={(event) => setConfidence(Number(event.target.value))} />
              </label>
              <label>
                <span className={labelCls}>Value (USD)</span>
                <input className={inputCls} type="number" min={0} value={value} onChange={(event) => setValue(Number(event.target.value))} />
              </label>
            </div>
            <label className="block">
              <span className={labelCls}>Demo time (US Eastern)</span>
              <input className={inputCls} type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
            </label>
          </>
        )}
        {mode !== "task" && (
          <label className="block">
            <span className={labelCls}>{mode === "call" || mode === "opportunity" ? "Note" : mode === "email" ? "Message" : "Text"}</span>
            <textarea className={`${inputCls} min-h-28`} value={body} onChange={(event) => setBody(event.target.value)} />
          </label>
        )}
        {error && <p className="text-[12px] text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100">
            Cancel
          </button>
          <button
            type="submit"
            disabled={callBlocked}
            className="rounded-lg bg-[#0a84ff] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#409cff] disabled:opacity-40"
          >
            {mode === "task" || mode === "opportunity" || mode === "note" ? "Save" : "Log"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function interpolate(text: string, lead: Lead, me: string): string {
  return text
    .replaceAll("{FirstName}", firstName(lead.name))
    .replaceAll("{Resource}", lead.optInResource || "the resource")
    .replaceAll("{User}", firstName(me));
}

function TemplatesRow({
  mode,
  lead,
  me,
  onPick,
}: {
  mode: "email" | "sms";
  lead: Lead;
  me: string;
  onPick: (t: { label: string; subject?: string; body: string }) => void;
}) {
  const options = mode === "email" ? EMAIL_TEMPLATES : SMS_TEMPLATES;
  const [previewing, setPreviewing] = useState<string | null>(null);
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Templates</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((t) => (
          <button
            key={t.label}
            type="button"
            onClick={() => {
              onPick(t);
              setPreviewing(t.label);
            }}
            className="rounded-full border border-white/15 bg-white/[0.04] px-3 py-1 text-[12px] text-slate-200 hover:border-white/25 hover:text-white"
            title={interpolate(t.body, lead, me)}
          >
            {t.label}
            {previewing === t.label && <span className="ml-1 text-emerald-300">✓</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
