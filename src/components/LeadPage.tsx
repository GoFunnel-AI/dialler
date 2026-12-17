import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlignLeft,
  BookmarkPlus,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Ellipsis,
  Lock,
  Link2,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  StickyNote,
  TrendingUp,
  Video,
  PhoneOff,
} from "lucide-react";
// CLOSERS and SETTERS lists are no longer needed on the lead page — the
// Setter and Closer field dropdowns were removed on 17 Dec per Raff.
import { formatMoney, formatRowWhen, formatTime, firstName } from "../lib/format";
import { getList } from "../lib/views";
import { localTimeString, tzForPhone } from "../lib/leadTz";
import { sourceLabel } from "../lib/labels";
import { LEAD_STATUSES, SOURCES } from "../types";
import { useCrm } from "../state/CrmContext";
import { ActivityFeed } from "./Timeline";
import { Composer, type ComposerMode } from "./Composer";
import { BookPanel } from "./BookPanel";
import { AddReferralModal } from "./AddReferralModal";
import { DialerBar } from "./DialerBar";
import { isInSession, startSession } from "../lib/powerDialerStore";
import { callCadence } from "../lib/callCadence";
import { Avatar, EditableSelect, EditableText, Menu, MenuItem, PILL_BASE, actionBtn, leadStatusClass, pillToneClass } from "./ui";

export function LeadPage() {
  const { leadId = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const listKey = params.get("list") || "leads";
  const { state, setStatus, updateLead, completeTask, addFile, flash, markNurture } = useCrm();
  const lead = state.leads.find((item) => item.id === leadId);
  const [panel, setPanel] = useState<"details" | "files">("details");
  const [composer, setComposer] = useState<ComposerMode | null>(null);
  const [showBook, setShowBook] = useState(false);
  const [showReferral, setShowReferral] = useState(false);
  const [noteOppId, setNoteOppId] = useState<string | null>(null);
  const [summary, setSummary] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [fileName, setFileName] = useState("");
  // Refresh every 15s so the local-time line ticks forward.
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((v) => (v + 1) % 1000), 15_000);
    return () => window.clearInterval(t);
  }, []);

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
  const openTasks = state.tasks.filter((item) => item.leadId === lead.id && !item.completed);
  const listHref = listKey === "inbox" ? "/inbox" : listKey === "leads" ? "/leads" : listKey.startsWith("view:") ? `/views/${listKey.slice(5)}` : "/leads";

  function go(next: number) {
    const target = list.leads[next];
    if (!target) return;
    navigate(`/leads/${target.id}?list=${listKey}`);
  }

  function openComposer(mode: ComposerMode, oppId?: string) {
    setActivityOpen(false);
    setNoteOppId(oppId ?? null);
    setComposer(mode);
  }

  const summaryText = buildSummary(lead, state);

  return (
    <div className="flex h-full flex-col">
      <DialerBar leadIdInView={lead.id} />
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
      <LeadHeaderBlock
        lead={lead}
        primaryContact={contacts[0]}
        extraContacts={contacts.slice(1)}
        sourceBlock={lead.optInResource}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Menu
            open={statusOpen}
            onClose={() => setStatusOpen(false)}
            menu={LEAD_STATUSES.map((status) => (
              <MenuItem key={status} onClick={() => { setStatus(lead.id, status); setStatusOpen(false); }}>
                {status}
              </MenuItem>
            ))}
          >
            <button
              type="button"
              onClick={() => setStatusOpen((v) => !v)}
              className={`${PILL_BASE} ${leadStatusClass(lead.status)} inline-flex items-center gap-1.5 px-3 py-1`}
              title="Change lead status"
            >
              <span className="text-[12px] font-medium leading-none">{lead.status}</span>
              <ChevronDown size={13} strokeWidth={2.5} className="opacity-80" aria-hidden />
            </button>
          </Menu>
          {/* Post-Call Disposition — directly to the left of the Dial /
              Pickup controls, per the 17 Dec walkthrough. Was "Activity"; the
              menu still logs post-call outcomes (meeting, note, email, SMS,
              call, task) but the label now frames it as a disposition. */}
          <Menu
            open={activityOpen}
            onClose={() => setActivityOpen(false)}
            menu={
              <>
                <MenuItem onClick={() => openComposer("call")}>Log a call</MenuItem>
                <MenuItem onClick={() => openComposer("sms")}>Log an SMS</MenuItem>
                <MenuItem onClick={() => openComposer("email")}>Log an email</MenuItem>
                <MenuItem onClick={() => openComposer("meeting")}>Log a meeting</MenuItem>
                <MenuItem onClick={() => openComposer("note")}>Log a note</MenuItem>
                <MenuItem onClick={() => openComposer("task")}>Add a task</MenuItem>
              </>
            }
          >
            <button
              type="button"
              className={actionBtn}
              onClick={() => setActivityOpen((v) => !v)}
              title="Post-Call Disposition"
              aria-label="Post-Call Disposition"
            >
              <ClipboardList size={14} /> Disposition <ChevronDown size={14} />
            </button>
          </Menu>
          {/* Big primary Dial button — "more in your face", starts a
              single-lead dial session. Once it starts the DialerBar at the
              top of the page takes over and will block the setter from
              leaving until Pickup or No Pickup is marked. Cadence rules
              (17 Dec) grey the button out when the daily cap is hit or the
              30-min second-dial gap hasn't elapsed. */}
          <DialButton lead={lead} listKey={listKey} />
          {(() => {
            const cad = callCadence(lead.id, state.activities);
            if (cad.allowed) return null;
            return (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200">
                <Clock size={11} /> {cad.reason}
              </span>
            );
          })()}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={actionBtn}
            onClick={() => setShowBook(true)}
            title="Book Them In — Calendly-style closer scheduler"
          >
            <CalendarPlus size={14} /> Book Them In
          </button>
          {state.opportunities.some((o) => o.leadId === lead.id && o.status === "Won") && (
            <button
              type="button"
              onClick={() => setShowReferral(true)}
              title="Ask for a referral — $2,000 offer"
              className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-[12.5px] font-medium text-emerald-100 hover:bg-emerald-500/25"
            >
              <Plus size={13} /> Add Referral
            </button>
          )}
          <button
            type="button"
            className={actionBtn}
            onClick={() => markNurture(lead.id)}
            title="Tag as callback / nurture (24-hr lock to you)"
          >
            <BookmarkPlus size={14} /> Nurture / Callback
          </button>
          {/* 17 Dec correction: the stand-alone Meeting button is removed — the
              walkthrough calls it Book Them In now, which already lives above.
              Logging a past meeting still lives in the "Log a meeting" menu. */}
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
              {lead.optInFields && lead.optInFields.length > 0 && (
                <Section
                  title="OPT-IN ANSWERS"
                  count={lead.optInFields.length}
                  icon={<span className="text-slate-400">◉</span>}
                >
                  <dl className="grid grid-cols-[132px_minmax(0,1fr)] gap-x-3 gap-y-2 px-3 pb-3 text-[13px]">
                    {lead.optInFields.map((f) => (
                      <div key={f.label} className="contents">
                        <dt className="truncate text-[12px] text-slate-500">{f.label}</dt>
                        <dd className="text-slate-100">{f.value || "—"}</dd>
                      </div>
                    ))}
                  </dl>
                </Section>
              )}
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
              {/* OPPORTUNITIES section removed per Raff (Dec 2026) —
                  opportunities aren't used in the setter / closer flow.
                  Opp-related data (today's set, status chips on lists, calendar
                  bookings) still reads from state.opportunities. */}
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
                  {/* Yes / No WhatsApp Group Created tick per Raff (17 Dec):
                      part of the setter -> closer handoff signal. */}
                  <Field label="WhatsApp Group Created">
                    <WhatsAppGroupTick
                      value={lead.whatsappGroupCreated ?? false}
                      onSave={(whatsappGroupCreated) => updateLead(lead.id, { whatsappGroupCreated })}
                    />
                  </Field>
                  {/* Removed per the 17 Dec walkthrough: Service Interested,
                      Lost Reason, Setter, Closer. */}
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
          {/* Pinned prior calls, meetings & triage results — Raff asked for these
              to live above the timeline on 17 Dec so the closer can scan them
              instantly. */}
          <PriorCallsPinned leadId={lead.id} />
          <ActivityFeed leadId={lead.id} toolbar />
        </section>
      </div>
      {composer && <Composer lead={lead} mode={composer} noteOppId={noteOppId} onClose={() => setComposer(null)} />}
      {showBook && <BookPanel lead={lead} contact={contacts[0]} onClose={() => setShowBook(false)} />}
      {showReferral && (
        <AddReferralModal
          fromLeadId={lead.id}
          fromLeadName={lead.name}
          onClose={() => setShowReferral(false)}
          onCreated={(leadId) => navigate(`/leads/${leadId}?list=leads`)}
        />
      )}
    </div>
  );
}

function LeadHeaderBlock({
  lead,
  primaryContact,
  extraContacts,
}: {
  lead: NonNullable<ReturnType<typeof useCrm>["state"]["leads"][number]>;
  primaryContact?: NonNullable<ReturnType<typeof useCrm>["state"]["contacts"][number]>;
  extraContacts: ReturnType<typeof useCrm>["state"]["contacts"];
  sourceBlock?: string;
}) {
  const label = sourceLabel(lead);
  const tz = tzForPhone(primaryContact?.phone);
  const localTime = localTimeString(tz, new Date());
  const resource = lead.optInResource;
  const firstDialLock = lead.firstDialUntil ? Math.max(0, new Date(lead.firstDialUntil).getTime() - Date.now()) : 0;
  const nurtureLock = lead.nurtureClaimedUntil ? Math.max(0, new Date(lead.nurtureClaimedUntil).getTime() - Date.now()) : 0;
  const activeLock =
    firstDialLock > 0
      ? { kind: "first-dial" as const, by: lead.firstDialBy, msLeft: firstDialLock }
      : nurtureLock > 0
        ? { kind: "nurture" as const, by: lead.nurtureClaimedBy, msLeft: nurtureLock }
        : null;
  return (
    <div className="border-b border-white/10 bg-[#141416] px-4 pt-4 pb-3">
      <div className="flex items-start gap-3">
        <Avatar name={lead.name} size={48} rounded="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-[20px] font-semibold tracking-tight text-white">{lead.name}</h1>
            <span className={`${PILL_BASE} ${pillToneClass(label === "Resource Opt-In" || label === "DM Setter Lead" ? "emerald" : label === "Webinar Opt-In" || label === "Organic (Instagram)" ? "violet" : label === "Referral" ? "slateStrong" : label === "Organic (YouTube)" ? "rose" : "sky")}`}>
              {label}
            </span>
            {activeLock && (
              <span
                className={`${PILL_BASE} ${pillToneClass(activeLock.kind === "first-dial" ? "amber" : "emerald")} inline-flex items-center gap-1`}
                title={activeLock.kind === "first-dial" ? "30-min first-dial exclusive" : "24-hr nurture lock"}
              >
                <Lock size={11} />
                {activeLock.by ?? "Setter"} · {formatCountdown(activeLock.msLeft)} left
              </span>
            )}
          </div>
          <p className="mt-1 text-[13px] font-medium text-slate-200">
            <span className="text-slate-500">
              {label === "Resource Opt-In"
                ? "Resource Opt-In"
                : label === "Webinar Opt-In"
                  ? "Webinar Opt-In"
                  : label === "DM Setter Lead"
                    ? "DM Setter Lead"
                    : "Source"}
              {": "}
            </span>
            <span className="text-white">{resource ?? label}</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <Phone size={13} className="text-sky-300" />
              {primaryContact?.phone || "No phone on file"}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <Mail size={13} className="text-emerald-300" />
              {primaryContact?.email || "No email on file"}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <Clock size={13} className="text-amber-300" />
              Time Zone {tzFullLabel(tz)} · <span className="font-semibold tabular-nums">{localTime}</span>
            </span>
            {typeof lead.monthlyRevenue === "number" && lead.monthlyRevenue > 0 && (
              <span
                className="inline-flex items-center gap-1.5 text-slate-200"
                title="Reported monthly revenue"
              >
                <TrendingUp size={13} className="text-emerald-300" />
                Monthly Revenue <span className="font-semibold tabular-nums">{formatMoneyShort(lead.monthlyRevenue)}</span>
              </span>
            )}
            {extraContacts.length > 0 && (
              <span className="text-[12px] text-slate-400">
                +{extraContacts.length} contact{extraContacts.length === 1 ? "" : "s"}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function formatMoneyShort(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1000) return `$${Math.round(n / 1000)}k`;
  return `$${Math.round(n)}`;
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total >= 3600) {
    // 24-hr nurture window: 'Xh Ym' is readable, m:ss would be '1440:00'.
    const h = Math.floor(total / 3600);
    const m = Math.round((total - h * 3600) / 60);
    return `${h}h ${m}m`;
  }
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function tzFullLabel(tz: ReturnType<typeof tzForPhone>): string {
  switch (tz) {
    case "America/New_York":
      return "Eastern";
    case "America/Chicago":
      return "Central";
    case "America/Denver":
      return "Mountain";
    case "America/Los_Angeles":
      return "Pacific";
  }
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

/** Big primary Dial button on the lead page. Reads call-cadence state so
 *  the button is disabled (with the reason) when the daily cap is hit or
 *  the 30-min second-dial gap hasn't elapsed. */
function DialButton({ lead, listKey }: { lead: { id: string }; listKey: string }) {
  const { state } = useCrm();
  const inSession = isInSession(lead.id);
  const cad = callCadence(lead.id, state.activities);
  const blocked = inSession || !cad.allowed;
  const title = inSession
    ? "Dial in progress — see the bar at the top"
    : !cad.allowed
    ? `${cad.reason} — override from the dialer bar`
    : "Dial — mandatory Pickup or No Pickup";
  return (
    <button
      type="button"
      onClick={() => {
        if (blocked) return;
        startSession({
          listTitle: "Single Dial",
          listKey: `single:${listKey}`,
          leadIds: [lead.id],
        });
      }}
      disabled={blocked}
      title={title}
      className="inline-flex items-center gap-2 rounded-full bg-emerald-500 px-5 py-2 text-[14px] font-semibold text-white shadow-[0_8px_18px_-6px_rgba(16,185,129,0.65)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Phone size={16} strokeWidth={2.5} /> Dial
    </button>
  );
}

/** Pinned "Prior Calls & Meetings" strip above the timeline on the lead
 *  page — Raff (17 Dec): closers should see previous calls, meetings and
 *  triage results right at the top of the lead without scrolling. */
function PriorCallsPinned({ leadId }: { leadId: string }) {
  const { state } = useCrm();
  const rows = state.activities
    .filter((a) => a.leadId === leadId && (a.kind === "call" || a.kind === "meeting"))
    .sort((a, b) => +new Date(b.at) - +new Date(a.at))
    .slice(0, 4);
  if (rows.length === 0) return null;
  return (
    <div className="border-b border-white/5 bg-white/[0.03] px-4 py-2.5">
      <div className="mb-1.5 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/40">
        Prior Calls &amp; Meetings
      </div>
      <ul className="flex flex-col gap-1">
        {rows.map((act) => (
          <PriorRow key={act.id} activity={act} />
        ))}
      </ul>
    </div>
  );
}

function PriorRow({ activity }: { activity: ReturnType<typeof useCrm>["state"]["activities"][number] }) {
  const isMeeting = activity.kind === "meeting";
  const triage = activity.kind === "call" && activity.mode === "triage";
  const answered = activity.kind === "call" && activity.outcome === "answered";
  const noAnswer = activity.kind === "call" && (activity.outcome === "attempted" || activity.outcome === "voicemail");
  const icon = isMeeting ? (
    <Video size={13} className="text-sky-300" />
  ) : noAnswer ? (
    <PhoneOff size={13} className="text-rose-300" />
  ) : (
    <Phone size={13} className={answered ? "text-emerald-300" : "text-slate-300"} />
  );
  const label = isMeeting
    ? activity.title || "Meeting"
    : triage
    ? "Triage call"
    : activity.direction === "inbound"
    ? "Inbound call"
    : "Outbound call";
  const outcome = isMeeting
    ? ""
    : answered
    ? "Picked Up"
    : activity.outcome === "voicemail"
    ? "Voicemail"
    : noAnswer
    ? "No Pickup"
    : "";
  return (
    <li className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[12px] text-white/80">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.05]">
        {icon}
      </span>
      <span className="font-medium text-white/90">{label}</span>
      {outcome && (
        <span
          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
            outcome === "Picked Up"
              ? "bg-emerald-500/15 text-emerald-200"
              : outcome === "Voicemail"
              ? "bg-amber-500/15 text-amber-200"
              : "bg-rose-500/15 text-rose-200"
          }`}
        >
          {outcome}
        </span>
      )}
      {triage && (
        <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-sky-200">
          Triage
        </span>
      )}
      {activity.durationSec != null && activity.durationSec > 0 && (
        <span className="text-white/50">· {Math.round(activity.durationSec / 60)}m</span>
      )}
      <span className="ml-auto whitespace-nowrap text-[11px] text-white/50">
        {formatRowWhen(activity.at)}
      </span>
    </li>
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

/** Tiny Yes / No tick for lead-page booleans (currently just the WhatsApp
 *  group handoff flag). Shows a green check when on, a grey dot when off. */
function WhatsAppGroupTick({ value, onSave }: { value: boolean; onSave: (next: boolean) => void }) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={value}
        onClick={() => onSave(!value)}
        className={`relative inline-flex h-5 w-9 items-center rounded-full border transition ${
          value
            ? "border-emerald-400/60 bg-emerald-500/30"
            : "border-white/15 bg-white/[0.06]"
        }`}
        title={value ? "Yes — WhatsApp group created" : "No — no WhatsApp group yet"}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
            value ? "translate-x-5" : "translate-x-1"
          }`}
        />
      </button>
      <span className={`text-[12px] font-medium ${value ? "text-emerald-300" : "text-slate-400"}`}>
        {value ? "Yes" : "No"}
      </span>
    </div>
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
