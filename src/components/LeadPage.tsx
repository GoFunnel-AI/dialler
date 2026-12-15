import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Activity,
  AlignLeft,
  Calendar,
  ChevronDown,
  ChevronUp,
  Ellipsis,
  Link2,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  StickyNote,
} from "lucide-react";
import { CLOSERS, CURRENT_USER, SETTERS } from "../data/seed";
import { formatMoney, formatRowWhen, formatTime, firstName } from "../lib/format";
import { getList } from "../lib/views";
import { LEAD_STATUSES, LOST_REASONS, OPP_STATUSES, SERVICES, SOURCES, type OppStatus } from "../types";
import { useCrm } from "../state/CrmContext";
import { ActivityFeed } from "./Timeline";
import { Composer, type ComposerMode } from "./Composer";
import { Avatar, EditableSelect, EditableText, Menu, MenuItem, OppChip, actionBtn, leadStatusClass } from "./ui";

export function LeadPage() {
  const { leadId = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const listKey = params.get("list") || "leads";
  const { state, setStatus, updateLead, updateOpportunity, addActivity, completeTask, addFile, flash } = useCrm();
  const lead = state.leads.find((item) => item.id === leadId);
  const [panel, setPanel] = useState<"details" | "files">("details");
  const [composer, setComposer] = useState<ComposerMode | null>(null);
  const [noteOppId, setNoteOppId] = useState<string | null>(null);
  const [summary, setSummary] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [fileName, setFileName] = useState("");

  if (!lead) {
    return (
      <div className="p-8">
        <p className="text-slate-600">This lead isn't in the example data.</p>
        <Link to="/leads" className="mt-2 inline-block text-blue-700">
          Back to leads
        </Link>
      </div>
    );
  }

  const list = getList(listKey, state);
  const index = list.leads.findIndex((item) => item.id === lead.id);
  const contacts = state.contacts.filter((item) => item.leadId === lead.id);
  const opps = state.opportunities.filter((item) => item.leadId === lead.id);
  const openTasks = state.tasks.filter((item) => item.leadId === lead.id && !item.completed);
  const listHref = listKey === "inbox" ? "/inbox" : listKey === "leads" ? "/leads" : listKey.startsWith("view:") ? `/views/${listKey.slice(5)}` : "/leads";

  function go(next: number) {
    const target = list.leads[next];
    if (!target) return;
    navigate(`/leads/${target.id}?list=${listKey}`);
  }

  function openComposer(mode: ComposerMode, oppId?: string) {
    setCallOpen(false);
    setActivityOpen(false);
    setNoteOppId(oppId ?? null);
    setComposer(mode);
  }

  function quickCall(outcome: "attempted" | "answered" | "voicemail") {
    const durationSec = outcome === "answered" ? 180 : outcome === "voicemail" ? 20 : 0;
    addActivity({
      leadId: lead!.id,
      contactId: contacts[0]?.id ?? "",
      kind: "call",
      at: new Date().toISOString(),
      user: CURRENT_USER,
      direction: "outbound",
      outcome,
      durationSec,
    });
    flash(outcome === "attempted" ? "No-answer logged" : outcome === "answered" ? "Connected call logged" : "Voicemail logged");
    setCallOpen(false);
  }

  const summaryText = buildSummary(lead, state);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2 text-slate-500">
          <Link to={listHref} className="truncate hover:text-slate-800">
            {list.title}
          </Link>
          <span>/</span>
          <Avatar name={lead.name} size={16} rounded="lg" />
          <span className="truncate font-medium text-slate-800">{lead.name}</span>
        </div>
        <div className="flex items-center gap-1 text-slate-500">
          <span className="tabular-nums">{index >= 0 ? `${index + 1} of ${list.leads.length}` : `— of ${list.leads.length}`}</span>
          <button type="button" aria-label="Previous lead" disabled={index <= 0} onClick={() => go(index - 1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30">
            <ChevronUp size={16} />
          </button>
          <button type="button" aria-label="Next lead" disabled={index < 0 || index >= list.leads.length - 1} onClick={() => go(index + 1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30">
            <ChevronDown size={16} />
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={lead.name} size={42} rounded="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-[20px] font-semibold tracking-tight text-slate-900">{lead.name}</h1>
              <Menu
                open={statusOpen}
                onClose={() => setStatusOpen(false)}
                menu={LEAD_STATUSES.map((status) => (
                  <MenuItem key={status} onClick={() => { setStatus(lead.id, status); setStatusOpen(false); }}>
                    {status}
                  </MenuItem>
                ))}
              >
                <button type="button" onClick={() => setStatusOpen((v) => !v)} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-medium ${leadStatusClass(lead.status)}`}>
                  {lead.status}
                  <ChevronDown size={14} />
                </button>
              </Menu>
              <Menu
                open={contactsOpen}
                onClose={() => setContactsOpen(false)}
                menu={
                  contacts.length === 0 ? (
                    <p className="px-3 py-2 text-slate-500">No contacts</p>
                  ) : (
                    contacts.map((contact) => (
                      <div key={contact.id} className="px-3 py-2">
                        <div className="font-medium text-slate-900">{contact.name}</div>
                        <div className="text-[12px] text-slate-500">{contact.title}</div>
                        <div className="text-[12px] text-slate-600">{contact.email}</div>
                        <div className="text-[12px] text-slate-600">{contact.phone || "No phone"}</div>
                      </div>
                    ))
                  )
                }
              >
                <button type="button" onClick={() => setContactsOpen((v) => !v)} className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-[#2c2c2e] px-2 py-0.5 text-[13px] text-white/80">
                  {contacts.length}
                  <ChevronDown size={14} />
                </button>
              </Menu>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={actionBtn} onClick={() => openComposer("meeting")}>
            <Calendar size={14} /> Meeting
          </button>
          <button type="button" className={actionBtn} onClick={() => openComposer("note")}>
            <StickyNote size={14} /> Note
          </button>
          <button type="button" className={actionBtn} onClick={() => openComposer("email")}>
            <Mail size={14} /> Email
          </button>
          <button type="button" className={actionBtn} onClick={() => openComposer("sms")}>
            <MessageSquare size={14} /> SMS
          </button>
          <Menu
            open={callOpen}
            onClose={() => setCallOpen(false)}
            menuClassName="right-0 top-full mt-1"
            menu={
              <>
                <MenuItem onClick={() => quickCall("attempted")}>No answer</MenuItem>
                <MenuItem onClick={() => quickCall("answered")}>Connected · 3 min</MenuItem>
                <MenuItem onClick={() => quickCall("voicemail")}>Left voicemail</MenuItem>
                <MenuItem onClick={() => openComposer("call")}>Log a call…</MenuItem>
              </>
            }
          >
            <div className="inline-flex">
              <button type="button" className={`${actionBtn} rounded-r-none`} onClick={() => openComposer("call")}>
                <Phone size={14} /> Call
              </button>
              <button type="button" aria-label="Call options" className="rounded-r-lg border border-l-0 border-white/10 bg-[#2c2c2e] px-1.5 text-white/70 hover:bg-[#3a3a3c]" onClick={() => setCallOpen((v) => !v)}>
                <ChevronDown size={14} />
              </button>
            </div>
          </Menu>
          <Menu
            open={activityOpen}
            onClose={() => setActivityOpen(false)}
            menuClassName="right-0 top-full mt-1"
            menu={
              <>
                <MenuItem onClick={() => openComposer("meeting")}>Log a meeting</MenuItem>
                <MenuItem onClick={() => openComposer("note")}>Log a note</MenuItem>
                <MenuItem onClick={() => openComposer("email")}>Log an email</MenuItem>
                <MenuItem onClick={() => openComposer("sms")}>Log an SMS</MenuItem>
                <MenuItem onClick={() => openComposer("call")}>Log a call</MenuItem>
                <MenuItem onClick={() => openComposer("task")}>Add a task</MenuItem>
              </>
            }
          >
            <button type="button" className={actionBtn} onClick={() => setActivityOpen((v) => !v)}>
              <Activity size={14} /> Activity <ChevronDown size={14} />
            </button>
          </Menu>
          <Menu
            open={moreOpen}
            onClose={() => setMoreOpen(false)}
            menuClassName="right-0 top-full mt-1"
            menu={
              <MenuItem
                onClick={() => {
                  void navigator.clipboard?.writeText(lead.url).then(
                    () => flash("Copied example link"),
                    () => flash("Couldn't copy"),
                  );
                  setMoreOpen(false);
                }}
              >
                Copy example link
              </MenuItem>
            }
          >
            <button type="button" aria-label="More" className="rounded-lg border border-white/10 bg-[#2c2c2e] p-1.5 text-white/70 hover:bg-[#3a3a3c]" onClick={() => setMoreOpen((v) => !v)}>
              <Ellipsis size={16} />
            </button>
          </Menu>
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[360px_1fr]">
        <section className="thin-scroll overflow-auto border-r border-slate-200">
          <div className="flex gap-4 border-b border-slate-200 px-4">
            <button type="button" onClick={() => setPanel("details")} className={`border-b-2 py-2 text-[13px] font-medium ${panel === "details" ? "border-white text-white" : "border-transparent text-slate-500"}`}>
              Details
            </button>
            <button type="button" onClick={() => setPanel("files")} className={`border-b-2 py-2 text-[13px] font-medium ${panel === "files" ? "border-white text-white" : "border-transparent text-slate-500"}`}>
              Files
            </button>
          </div>
          {panel === "files" ? (
            <div className="space-y-3 p-3">
              {lead.files.length === 0 && <p className="px-1 text-slate-500">No files yet.</p>}
              <ul className="space-y-1">
                {lead.files.map((file) => (
                  <li key={file.id} className="rounded-lg border border-slate-200 px-3 py-2">
                    <div className="font-medium">{file.name}</div>
                    <div className="text-[12px] text-slate-500">{formatRowWhen(file.addedAt)} · {formatTime(file.addedAt)}</div>
                  </li>
                ))}
              </ul>
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  addFile(lead.id, fileName);
                  setFileName("");
                  flash("File name saved");
                }}
              >
                <input value={fileName} onChange={(event) => setFileName(event.target.value)} placeholder="File name" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[13px]" />
                <button type="submit" className="rounded-lg border border-slate-200 px-2 py-1.5 text-[13px] font-medium">
                  Add
                </button>
              </form>
              <p className="text-[12px] text-slate-400">Names only. Example data doesn't upload files.</p>
            </div>
          ) : (
            <div className="space-y-3 p-3">
              <Section title="ABOUT" icon={<span className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-400" />}>
                <div className="space-y-2 px-3 pb-3">
                  <AboutRow icon={<MapPin size={14} />}>
                    <EditableText value={lead.address} placeholder="Add location..." onSave={(address) => updateLead(lead.id, { address })} />
                  </AboutRow>
                  <AboutRow icon={<Link2 size={14} />}>
                    <EditableText className="text-blue-700" value={lead.url} placeholder="Add lead URL..." onSave={(url) => updateLead(lead.id, { url })} />
                  </AboutRow>
                  <AboutRow icon={<AlignLeft size={14} />}>
                    <EditableText value={lead.description} placeholder="Add description..." onSave={(description) => updateLead(lead.id, { description })} />
                  </AboutRow>
                </div>
              </Section>
              <Section title="TASKS" count={openTasks.length} icon={<span className="text-slate-400">☑</span>} onAdd={() => openComposer("task")}>
                {openTasks.length === 0 ? null : (
                  <ul className="px-3 pb-2">
                    {openTasks.map((task) => (
                      <li key={task.id} className="flex items-start gap-2 py-1.5">
                        <input type="checkbox" aria-label={`Complete ${task.text}`} className="mt-0.5" onChange={() => completeTask(task.id)} />
                        <span>
                          <span className="block">{task.text}</span>
                          <span className="text-[12px] text-slate-500">
                            {formatRowWhen(task.dueAt)} · {task.assignee}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
              <Section title="OPPORTUNITIES" count={opps.length} icon={<span className="text-slate-400">◉</span>} onAdd={() => openComposer("opportunity")}>
                <div className="space-y-2 px-3 pb-3">
                  {opps.length === 0 && <p className="text-slate-500">No opportunities yet.</p>}
                  {opps.map((opp) => {
                    const contact = contacts.find((item) => item.id === opp.contactId) ?? contacts[0];
                    return (
                      <div key={opp.id}>
                        <div className="rounded-lg border border-white/10 bg-[#2c2c2e] p-3">
                          <div className="flex items-start gap-2">
                            <Avatar name={contact?.name || lead.name} size={32} />
                            <div className="min-w-0">
                              <div className="font-medium">{contact?.name || lead.name}</div>
                              <button
                                type="button"
                                className="text-[12px] text-slate-500"
                                onClick={() => {
                                  const next = window.prompt("Confidence %", String(opp.confidence));
                                  if (next == null) return;
                                  const n = Number(next);
                                  if (Number.isFinite(n)) updateOpportunity(opp.id, { confidence: Math.max(0, Math.min(100, Math.round(n))) });
                                }}
                              >
                                {opp.confidence}%
                              </button>
                              <div className="mt-1">
                                <OppStatusMenu
                                  status={opp.status}
                                  onChange={(status) => {
                                    updateOpportunity(opp.id, { status });
                                    flash(`Opportunity marked ${status}`);
                                  }}
                                />
                              </div>
                              <button
                                type="button"
                                className="mt-1 text-[12px] text-slate-500"
                                onClick={() => {
                                  const next = window.prompt("Value in USD", String(opp.value));
                                  if (next == null) return;
                                  const n = Number(next);
                                  if (Number.isFinite(n)) updateOpportunity(opp.id, { value: Math.max(0, Math.round(n)) });
                                }}
                              >
                                {formatMoney(opp.value)}
                              </button>
                              {opp.note && <p className="mt-2 whitespace-pre-wrap text-[12px] text-slate-600">{opp.note}</p>}
                            </div>
                          </div>
                        </div>
                        <button type="button" className="mt-1 px-1 text-[13px] text-slate-500 hover:text-slate-800" onClick={() => openComposer("note", opp.id)}>
                          Add note
                        </button>
                      </div>
                    );
                  })}
                </div>
              </Section>
              <Section title="FIELDS">
                <div className="grid grid-cols-[132px_minmax(0,1fr)] gap-x-2 px-3 pb-3 text-[13px]">
                  <Field label="Source">
                    <EditableSelect value={lead.source} options={SOURCES.map((item) => ({ value: item, label: item }))} onSave={(source) => updateLead(lead.id, { source: source as typeof lead.source })} />
                  </Field>
                  <Field label="Campaign Name">
                    <EditableText value={lead.campaignName} placeholder="Add campaign" onSave={(campaignName) => updateLead(lead.id, { campaignName })} />
                  </Field>
                  <Field label="Ad Set Name">
                    <EditableText value={lead.adSetName} placeholder="Add ad set" onSave={(adSetName) => updateLead(lead.id, { adSetName })} />
                  </Field>
                  <Field label="Ad Name">
                    <EditableText value={lead.adName} placeholder="Add ad name" onSave={(adName) => updateLead(lead.id, { adName })} />
                  </Field>
                  <Field label="Service Interested">
                    <EditableSelect value={lead.serviceInterested} options={SERVICES.map((item) => ({ value: item, label: item }))} onSave={(serviceInterested) => updateLead(lead.id, { serviceInterested })} />
                  </Field>
                  <Field label="Lost Reason">
                    <EditableSelect
                      value={lead.lostReason}
                      placeholder="Add"
                      options={LOST_REASONS.map((item) => ({ value: item, label: item || "—" }))}
                      onSave={(lostReason) => updateLead(lead.id, { lostReason })}
                    />
                  </Field>
                  <Field label="Setter">
                    <EditableSelect value={lead.setter} options={SETTERS.map((item) => ({ value: item, label: item }))} onSave={(setter) => updateLead(lead.id, { setter })} />
                  </Field>
                  <Field label="Closer">
                    <EditableSelect value={lead.closer} options={CLOSERS.map((item) => ({ value: item, label: item }))} onSave={(closer) => updateLead(lead.id, { closer })} />
                  </Field>
                </div>
              </Section>
            </div>
          )}
        </section>
        <section className="flex min-h-0 flex-col">
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-2">
            <button type="button" onClick={() => setSummary((v) => !v)} className="rounded-full bg-blue-50 px-3 py-1 text-[13px] font-medium text-blue-700 hover:bg-blue-100">
              Summarize lead
            </button>
            <span className="text-[12px] text-slate-400">Get a snapshot of key details and activities</span>
          </div>
          {summary && <p className="border-b border-white/10 bg-[#1c1c1e] px-4 py-3 text-[13px] leading-6 text-white/80">{summaryText}</p>}
          <ActivityFeed leadId={lead.id} toolbar />
        </section>
      </div>
      {composer && <Composer lead={lead} mode={composer} noteOppId={noteOppId} onClose={() => setComposer(null)} />}
    </div>
  );
}

function Section({
  title,
  icon,
  count,
  onAdd,
  children,
}: {
  title: string;
  icon?: ReactNode;
  count?: number;
  onAdd?: () => void;
  children?: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-white/10 bg-[#1c1c1e]">
      <div className="flex items-center justify-between px-3 py-2">
        <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider text-slate-500">
          {icon}
          {title}
          {count != null && <span className="font-medium text-slate-400">{count}</span>}
        </div>
        {onAdd && (
          <button type="button" aria-label={`Add ${title.toLowerCase()}`} onClick={onAdd} className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
            <Plus size={16} />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

function AboutRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-slate-500">
      <span className="mt-0.5">{icon}</span>
      <div className="min-w-0 flex-1 text-slate-800">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <div className="py-1.5 text-slate-500">{label}</div>
      <div className="min-w-0 py-1.5">{children}</div>
    </>
  );
}

function OppStatusMenu({ status, onChange }: { status: OppStatus; onChange: (status: OppStatus) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Menu
      open={open}
      onClose={() => setOpen(false)}
      menu={OPP_STATUSES.map((item) => (
        <MenuItem
          key={item}
          onClick={() => {
            onChange(item);
            setOpen(false);
          }}
        >
          {item}
        </MenuItem>
      ))}
    >
      <button type="button" onClick={() => setOpen((v) => !v)}>
        <OppChip status={status} />
      </button>
    </Menu>
  );
}

function buildSummary(lead: NonNullable<ReturnType<typeof useCrm>["state"]["leads"][number]>, state: ReturnType<typeof useCrm>["state"]): string {
  const opps = state.opportunities.filter((opp) => opp.leadId === lead.id);
  const acts = state.activities.filter((activity) => activity.leadId === lead.id);
  const calls = acts.filter((activity) => activity.kind === "call");
  const connects = calls.filter((activity) => activity.outcome === "answered");
  const last = [...acts].sort((a, b) => +new Date(b.at) - +new Date(a.at)).find((activity) => new Date(activity.at).getTime() <= Date.now());
  const opp = opps[0];
  return [
    `${lead.name} is ${lead.status}.`,
    `${lead.source} lead${lead.serviceInterested ? `, interested in ${lead.serviceInterested}` : ""}.`,
    opp ? `Opportunity is ${opp.status} at ${opp.confidence}% confidence (${formatMoney(opp.value)}).` : "No opportunity yet.",
    `Setter ${lead.setter}, closer ${lead.closer}, owner ${lead.owner}.`,
    `${calls.length} calls (${connects.length} answered), ${acts.filter((a) => a.kind === "email").length} emails, ${acts.filter((a) => a.kind === "sms").length} SMS.`,
    last ? `Last activity: ${last.kind} ${formatRowWhen(last.at)} by ${last.user === lead.name ? firstName(lead.name) : last.user}.` : "",
    lead.description,
  ]
    .filter(Boolean)
    .join(" ");
}
