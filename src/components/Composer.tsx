import { useRef, useState, type FormEvent } from "react";
import { partsET, shiftCivil, zonedETISO } from "../lib/format";
import type { Activity, Lead, OppStatus } from "../types";
import { EMAIL_TEMPLATES, OPP_STATUSES, SMS_TEMPLATES } from "../types";
import { COOLDOWN_SECONDS, TEMPLATE_WHISPERFLOW, useCrm } from "../state/CrmContext";
import { useTeam } from "../state/TeamContext";
import { withNames } from "../lib/team";
import { attemptFor, fillTemplate, type TextAttempt } from "../lib/textTemplate";
import { MAX_TEXT_CHARS, sendText, TEXTING_OFF_MESSAGE, useTextingStatus } from "../lib/texts";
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
  const texting = useTextingStatus();
  const textingOn = texting.state === "on";
  const [sending, setSending] = useState(false);
  const lastText = useRef<TextAttempt | null>(null);
  /** Texting off (or not known yet): the SMS composer only says so, there is nothing to type into. */
  const smsClosed = mode === "sms" && !textingOn;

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
      // Sent through the dialer; it lands on the timeline once it went out. Never logged while texting is off.
      if (!textingOn || sending) return;
      if (!contact) return setError("This lead has no contact to text. Add one with a phone number first.");
      if (!body.trim()) return setError("Write the text first.");
      const text = attemptFor(lastText.current, body.trim(), () => crypto.randomUUID());
      lastText.current = text;
      setError("");
      setSending(true);
      sendText({ leadId: lead.id, contactId: contact.id, body: text.body, idempotencyKey: text.key }).then(
        () => {
          flash("Text sent");
          onClose();
        },
        (err: unknown) => {
          setSending(false);
          setError(err instanceof Error ? err.message : "The text wasn't sent. Try again.");
        },
      );
      return;
    }
    if (mode === "email") {
      // No email service is connected: the words can be kept as a note, never logged as a sent email.
      if (!body.trim()) return setError("Write the message first.");
      addActivity({
        leadId: lead.id,
        contactId: contact?.id ?? "",
        kind: "note",
        at,
        user: me,
        body: subject.trim() ? `${subject.trim()}\n\n${body.trim()}` : body.trim(),
      });
      flash("Saved as a note. No email was sent.");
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
    sms: `Text ${lead.name}`,
    email: `Email ${lead.name}`,
    note: "Add a note",
    meeting: "Log a meeting",
    task: "Add a task",
    opportunity: "Add an opportunity",
  };

  return (
    <Modal title={titles[mode]} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 px-4 py-4">
        {smsClosed && (
          <Notice>
            {texting.state === "checking"
              ? "Checking whether texting is switched on…"
              : texting.state === "unknown"
                ? `Couldn't check whether texting is switched on: ${texting.message}`
                : TEXTING_OFF_MESSAGE}
          </Notice>
        )}
        {mode === "sms" && textingOn && (
          <p className="text-[12px] text-slate-500">
            Sends a real text from your dialer's number to {contact?.phone || "this lead"}, as {me}.
          </p>
        )}
        {mode === "email" && (
          <Notice>Email isn't connected, so nothing is sent from here. You can save what you write as a note on this lead.</Notice>
        )}
        {mode !== "opportunity" && mode !== "task" && mode !== "sms" && mode !== "email" && (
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
              A dial to this lead was just logged. The next dial opens in {cooldown}s (of {COOLDOWN_SECONDS}s).
              {textingOn && " Send the Whisperflow text instead."}
            </p>
            {textingOn && (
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
            )}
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
        {(mode === "email" || (mode === "sms" && !smsClosed)) && (
          <TemplatesRow
            mode={mode}
            lead={lead}
            me={me}
            onPick={(t) => {
              if (mode === "email") {
                setSubject(fillTemplate(t.subject ?? "", lead, me));
                setBody(fillTemplate(t.body, lead, me));
              } else {
                setBody(fillTemplate(t.body, lead, me));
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
        {mode !== "task" && !smsClosed && (
          <label className="block">
            <span className={labelCls}>{mode === "call" || mode === "opportunity" ? "Note" : mode === "email" ? "Message" : "Text"}</span>
            <textarea
              className={`${inputCls} min-h-28`}
              value={body}
              maxLength={mode === "sms" ? MAX_TEXT_CHARS : undefined}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
        )}
        {error && <p className="text-[12px] text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100">
            {smsClosed ? "Close" : "Cancel"}
          </button>
          {!smsClosed && (
            <button
              type="submit"
              disabled={callBlocked || sending}
              className="rounded-lg bg-[#0a84ff] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#409cff] disabled:opacity-40"
            >
              {mode === "sms"
                ? sending
                  ? "Sending…"
                  : "Send text"
                : mode === "email"
                  ? "Save as note"
                  : mode === "task" || mode === "opportunity" || mode === "note"
                    ? "Save"
                    : "Log"}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

function Notice({ children }: { children: string }) {
  return (
    <p role="status" className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-100">
      {children}
    </p>
  );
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
            title={fillTemplate(t.body, lead, me)}
          >
            {t.label}
            {previewing === t.label && <span className="ml-1 text-emerald-300">✓</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
