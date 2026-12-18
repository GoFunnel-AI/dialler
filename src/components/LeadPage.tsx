import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  AlignLeft,
  BookmarkPlus,
  CalendarPlus,
  Check,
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
import { LEAD_STATUSES, SOURCES, type Activity } from "../types";
import { useCrm } from "../state/CrmContext";
import { ActivityFeed } from "./Timeline";
import { Composer, type ComposerMode } from "./Composer";
import { BookPanel } from "./BookPanel";
import { AddReferralModal } from "./AddReferralModal";
import { DialerBar } from "./DialerBar";
import { useActiveSession } from "../hooks/useActiveSession";
import {
  isInSession,
  markPickupLocal,
  setAutoSmsNotice,
  setPhase,
  startSession,
} from "../lib/powerDialerStore";
import { callCadence } from "../lib/callCadence";
import {
  setNavigationLock,
  useLockAwareNavigate,
  useNavigationLock,
} from "../lib/navigationLock";
import { Avatar, EditableSelect, EditableText, Menu, MenuItem, PILL_BASE, actionBtn, leadStatusClass, pillToneClass } from "./ui";
import {
  PRE_CALL_DISPOSITIONS,
  POST_CALL_DISPOSITIONS,
  findAnyDisposition,
  findPostCallDisposition,
  findPreCallDisposition,
  postCallDotClass,
  preCallDotClass,
} from "../lib/dispositions";
import { primaryOpp } from "../lib/views";

export function LeadPage() {
  const { leadId = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useLockAwareNavigate();
  const listKey = params.get("list") || "leads";
  const {
    state,
    setStatus,
    updateLead,
    completeTask,
    addFile,
    flash,
    markNurture,
    applyPreCallDisposition,
    applyPostCallDisposition,
  } = useCrm();
  // Prior Calls & Meetings and the Activity Feed each collapse independently
  // per Raff's 17 Dec request — "Close-style" controls at the top of each
  // block. Default both expanded, like Close CRM does.
  const [priorOpen, setPriorOpen] = useState(true);
  const [feedOpen, setFeedOpen] = useState(true);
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

  // Navigation lock: keep the setter on this lead while a call is live and
  // Pickup / No Pickup hasn't been logged yet. Any sidebar item, smart list,
  // breadcrumb or search result that fires a lock-aware navigate call will
  // be refused until one of the two buttons is pressed.
  const session = useActiveSession();
  useEffect(() => {
    const onThisLead = !!session && session.leadIds[session.index] === leadId;
    const inCallPhase = session?.phase === "ringing" || session?.phase === "connected";
    const shouldLock = !!(onThisLead && inCallPhase && !session?.pickupMarked);
    setNavigationLock(
      shouldLock,
      shouldLock ? "Log Pickup or No Pickup before leaving this lead." : "",
    );
    return () => setNavigationLock(false, "");
  }, [session?.id, session?.index, session?.phase, session?.pickupMarked, leadId, session?.leadIds]);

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
      <NavigationLockBanner />
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2 text-slate-500">
          <BreadcrumbLink to={listHref} label={list.title} />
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
          {/*
            Disposition dropdown — Push 7 (17 Dec): the menu is now a
            centralized Pre-Call + Post-Call picker backed by
            `src/lib/dispositions.ts`. Picking a Pre-Call entry tags the
            lead; picking a Post-Call entry tags the primary opportunity if
            one exists, otherwise the lead. Dot colours match Close's
            Custom Activities screenshot (blue/amber/rose/yellow for
            Pre-Call, emerald/orange for Post-Call).
          */}
          {(() => {
            const activeOpp = primaryOpp(lead.id, state.opportunities);
            const currentPre = findPreCallDisposition(lead.preCallDisposition);
            const currentPost = findPostCallDisposition(
              activeOpp?.postCallDisposition ?? lead.postCallDisposition,
            );
            return (
              <Menu
                open={activityOpen}
                onClose={() => setActivityOpen(false)}
                menu={
                  <div className="w-72 py-1">
                    <DispositionMenuHeader label="Pre-Call Dispositions" />
                    {PRE_CALL_DISPOSITIONS.map((disp) => (
                      <DispositionMenuItem
                        key={disp.id}
                        label={disp.label}
                        dotClass={preCallDotClass(disp.tone)}
                        active={currentPre?.id === disp.id}
                        onClick={() => {
                          applyPreCallDisposition(lead.id, disp.id);
                          setActivityOpen(false);
                        }}
                      />
                    ))}
                    <div className="my-1 border-t border-white/10" />
                    <DispositionMenuHeader label="Post-Call Dispositions" />
                    {POST_CALL_DISPOSITIONS.map((disp) => (
                      <DispositionMenuItem
                        key={disp.id}
                        label={disp.label}
                        dotClass={postCallDotClass(disp.tone)}
                        active={currentPost?.id === disp.id}
                        onClick={() => {
                          applyPostCallDisposition(
                            { leadId: lead.id, oppId: activeOpp?.id ?? null },
                            disp.id,
                          );
                          setActivityOpen(false);
                        }}
                      />
                    ))}
                    {(currentPre || currentPost) && (
                      <>
                        <div className="my-1 border-t border-white/10" />
                        <button
                          type="button"
                          onClick={() => {
                            if (currentPre) applyPreCallDisposition(lead.id, null);
                            if (currentPost) {
                              applyPostCallDisposition(
                                { leadId: lead.id, oppId: activeOpp?.id ?? null },
                                null,
                              );
                            }
                            setActivityOpen(false);
                          }}
                          className="block w-full px-3 py-1.5 text-left text-[12px] text-slate-400 hover:bg-white/5 hover:text-slate-200"
                        >
                          Clear disposition
                        </button>
                      </>
                    )}
                  </div>
                }
              >
                <button
                  type="button"
                  className={actionBtn}
                  onClick={() => setActivityOpen((v) => !v)}
                  title="Pre-Call / Post-Call Disposition"
                  aria-label="Disposition"
                >
                  <ClipboardList size={14} />
                  {currentPre || currentPost ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          currentPre
                            ? preCallDotClass(currentPre.tone)
                            : currentPost
                              ? postCallDotClass(currentPost.tone)
                              : "bg-slate-400"
                        }`}
                      />
                      <span className="max-w-[200px] truncate text-[12px]">
                        {(currentPre ?? currentPost)?.label}
                      </span>
                    </span>
                  ) : (
                    <span>Disposition</span>
                  )}
                  <ChevronDown size={14} />
                </button>
              </Menu>
            );
          })()}
          {/* Big primary Dial control — "more in your face". When the setter
              clicks Dial it transforms IN PLACE into side-by-side Pickup /
              No Pickup buttons until they log one, and navigation is locked
              to this lead meanwhile. Cadence rules (17 Dec) grey the Dial
              button out when the daily cap is hit or the 30-min second-dial
              gap hasn't elapsed. */}
          <InlineDialControls lead={lead} listKey={listKey} />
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
            title="Tag as nurture / callback / WhatsApp (24-hr lock to you)"
          >
            <BookmarkPlus size={14} /> Nurture / Callback / WhatsApp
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
                  {/* Push 2 (17 Dec): WhatsApp Group Created is NOT rendered
                      here — the only place that UI lives is inside the Book
                      Them In drawer (BookPanel.tsx), directly under the
                      Phone Number field. Do NOT re-add it to this Fields
                      panel, to any detail drawer, or to the Power Dialer
                      lead pane. The lead-page WhatsApp affordance in the
                      header row is the quick-message wa.me icon only
                      (WhatsAppLinkButton above). Also removed per the 17
                      Dec walkthrough: Service Interested, Lost Reason,
                      Setter, Closer. */}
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
          {/* Pinned prior calls, meetings & triage results — Raff asked for
              these to live above the timeline on 17 Dec so the closer can
              scan them instantly. Full caller names + Close-style click-to-
              expand notes land inline per the 17 Dec Push 1 brief. */}
          <PriorCallsPinned leadId={lead.id} open={priorOpen} onToggle={() => setPriorOpen((v) => !v)} />
          <ActivityFeedSection
            leadId={lead.id}
            open={feedOpen}
            onToggle={() => setFeedOpen((v) => !v)}
          />
        </section>
      </div>
      {composer && <Composer lead={lead} mode={composer} noteOppId={noteOppId} onClose={() => setComposer(null)} />}
      {/* Helper components for the Disposition menu live below the main
          export. Keep them in-file so the colour-dot styling stays close
          to the picker that uses them. */}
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
              {primaryContact?.phone && <WhatsAppLinkButton phone={primaryContact.phone} />}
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
    case "Europe/London":
      return "UK";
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

/**
 * Inline Dial control on the lead page's action row.
 *
 * - Not in a session: shows a single big green `Dial` button.
 * - In this lead's session with phase `ringing`/`connected` and Pickup not
 *   yet marked: transforms IN PLACE into `Pickup` (emerald) and `No Pickup`
 *   (rose) side by side. Clicking either logs the outcome and releases the
 *   navigation lock. No Pickup starts the 3-second auto-advance in power
 *   dialer mode and applies the first-dial SMS + 30-min lock on brand-new
 *   leads with no prior outbound.
 *
 * Cadence rules (17 Dec) grey the Dial button out when the daily cap is hit
 * or the 30-min second-dial gap hasn't elapsed.
 */
function InlineDialControls({ lead, listKey }: { lead: { id: string; name: string; optInResource?: string }; listKey: string }) {
  const { state, logDial, markPickup, sendFirstDialSms, touchDial } = useCrm();
  const session = useActiveSession();
  const cad = callCadence(lead.id, state.activities);
  const isActiveHere =
    !!session &&
    session.leadIds[session.index] === lead.id &&
    !session.pickupMarked &&
    (session.phase === "ringing" || session.phase === "connected");

  function onDial() {
    if (!cad.allowed) return;
    startSession({
      listTitle: "Single Dial",
      listKey: `single:${listKey}`,
      leadIds: [lead.id],
    });
  }

  function onPickup() {
    markPickup(lead.id);
    markPickupLocal();
    touchDial();
  }

  function onNoPickup() {
    logDial({ leadId: lead.id, outcome: "attempted", durationSec: 0, mode: "outbound" });
    // First-dial auto SMS + 30-min lock on brand-new leads with no prior outbound.
    const priorOutbound = state.activities.some(
      (a) => a.leadId === lead.id && (a.kind === "sms" || (a.kind === "call" && a.direction === "outbound")),
    );
    if (!priorOutbound) {
      sendFirstDialSms(lead.id);
      const first = lead.name.split(/\s+/)[0] ?? lead.name;
      const resource = lead.optInResource || "the resource";
      setAutoSmsNotice(`Hey ${first}, saw you just opted in for ${resource}. I'll give you a call within the next 30 minutes.`);
    }
    setPhase("countdown");
    touchDial();
  }

  if (isActiveHere) {
    return (
      <div className="inline-flex items-center gap-1.5" role="group" aria-label="Log call outcome">
        <button
          type="button"
          onClick={onPickup}
          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-[13.5px] font-semibold text-white shadow-[0_8px_18px_-6px_rgba(16,185,129,0.65)] hover:bg-emerald-400"
          title="Caller picked up — log a Pickup"
        >
          <Phone size={14} strokeWidth={2.5} /> Pickup
        </button>
        <button
          type="button"
          onClick={onNoPickup}
          className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/60 bg-rose-500/20 px-4 py-2 text-[13.5px] font-semibold text-rose-100 shadow-[0_8px_18px_-6px_rgba(244,63,94,0.55)] hover:bg-rose-500/30"
          title="No pickup — logs Attempted Call · No Pickup and auto-advances in 3s"
        >
          <PhoneOff size={14} strokeWidth={2.5} /> No Pickup
        </button>
      </div>
    );
  }

  const inOtherSession = isInSession(lead.id) && !isActiveHere;
  const title = inOtherSession
    ? "Dial in progress — see the bar at the top"
    : !cad.allowed
    ? `${cad.reason} — override from the dialer bar`
    : "Dial — mandatory Pickup or No Pickup";
  return (
    <button
      type="button"
      onClick={onDial}
      disabled={!cad.allowed || inOtherSession}
      title={title}
      className="inline-flex items-center gap-2 rounded-full bg-emerald-500 px-5 py-2 text-[14px] font-semibold text-white shadow-[0_8px_18px_-6px_rgba(16,185,129,0.65)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Phone size={16} strokeWidth={2.5} /> Dial
    </button>
  );
}

/**
 * Sticky amber warning banner that appears ABOVE the breadcrumbs whenever
 * the dialer navigation lock is active. Shakes each time the user attempts
 * a blocked navigation so the attention cue is unmistakable.
 */
function NavigationLockBanner() {
  const { locked, reason, blockedAt } = useNavigationLock();
  const [shake, setShake] = useState(0);
  useEffect(() => {
    if (!locked) return;
    setShake((s) => s + 1);
    const t = window.setTimeout(() => setShake(0), 520);
    return () => window.clearTimeout(t);
  }, [blockedAt, locked]);
  if (!locked) return null;
  return (
    <div
      className={`sticky top-0 z-20 flex items-center gap-2 border-b border-amber-400/40 bg-amber-500/15 px-4 py-2 text-[12.5px] font-medium text-amber-100 backdrop-blur-md ${
        shake ? "lock-shake" : ""
      }`}
      role="status"
    >
      <AlertTriangle size={14} className="text-amber-200" />
      <span>{reason || "Log Pickup or No Pickup before leaving this lead."}</span>
    </div>
  );
}

/** Lock-aware breadcrumb link — refuses navigation while the dialer lock is
 *  active and lets `useLockAwareNavigate` shake the banner instead. */
function BreadcrumbLink({ to, label }: { to: string; label: string }) {
  const navigate = useLockAwareNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate(to)}
      className="truncate text-left hover:text-slate-800"
    >
      {label}
    </button>
  );
}

/** Pinned "Prior Calls & Meetings" strip above the timeline on the lead
 *  page — closers should see previous calls, meetings and triage results
 *  right at the top of the lead without scrolling. Each row is click-to-
 *  expand (Close-style) so the caller's notes inline below the header. */
function PriorCallsPinned({
  leadId,
  open,
  onToggle,
}: {
  leadId: string;
  open: boolean;
  onToggle: () => void;
}) {
  const { state } = useCrm();
  const rows = useMemo(
    () =>
      state.activities
        .filter((a) => a.leadId === leadId && (a.kind === "call" || a.kind === "meeting"))
        .sort((a, b) => +new Date(b.at) - +new Date(a.at))
        .slice(0, 6),
    [leadId, state.activities],
  );
  if (rows.length === 0) return null;
  return (
    <div className="border-b border-white/5 bg-white/[0.03] px-4 py-3">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="mb-2 flex w-full items-center gap-2 text-left text-[12.5px] font-semibold text-white/80 hover:text-white"
      >
        {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        Prior Calls &amp; Meetings
        <span className="ml-1 rounded-full bg-white/[0.08] px-1.5 py-[1px] text-[10px] font-semibold text-white/70">
          {rows.length}
        </span>
      </button>
      {open && (
        <ul className="flex flex-col gap-1.5">
          {rows.map((act) => (
            <PriorRow key={act.id} activity={act} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Build the display label for a prior-calls row. Crucially: a no-pickup is
 *  NEVER labelled "Triage call" — the outcome pill next to the title carries
 *  the "No Pickup" / "Voicemail" wording, so the title itself stays as just
 *  "Attempted Call" (no duplication). */
function priorRowLabel(activity: Activity): string {
  if (activity.kind === "meeting") return activity.title || "Meeting";
  if (activity.outcome === "voicemail") return "Attempted Call";
  if (activity.outcome === "attempted") return "Attempted Call";
  if (activity.mode === "triage") return "Triage Call";
  if (activity.direction === "inbound") return "Inbound Call";
  return "Outbound Call";
}

function PriorRow({ activity }: { activity: Activity }) {
  const [open, setOpen] = useState(false);
  const isMeeting = activity.kind === "meeting";
  const answered = activity.kind === "call" && activity.outcome === "answered";
  const noAnswer = activity.kind === "call" && (activity.outcome === "attempted" || activity.outcome === "voicemail");
  const icon = isMeeting ? (
    <Video size={13} className="text-sky-300" />
  ) : noAnswer ? (
    <PhoneOff size={13} className="text-rose-300" />
  ) : (
    <Phone size={13} className={answered ? "text-emerald-300" : "text-slate-300"} />
  );
  const label = priorRowLabel(activity);
  const outcome = isMeeting
    ? ""
    : answered
      ? "Picked Up"
      : activity.voicemailDrop
        ? "No Pickup (Voicemail Drop)"
        : activity.outcome === "voicemail"
          ? "Voicemail"
          : noAnswer
            ? "No Pickup"
            : "";
  const caller = activity.user ?? "";
  const notes = (activity.body || activity.preview || "").trim();
  const hasNotes = notes.length > 0 || (activity.kind === "call" && (answered || isMeeting));
  return (
    <li className="rounded-lg bg-white/[0.02] px-3 py-2.5 text-[12.5px] text-white/85">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 text-left"
        aria-expanded={open}
        title={hasNotes ? "Click to expand call notes" : "No additional notes"}
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.05]">
          {icon}
        </span>
        <span className="font-semibold text-white">{label}</span>
        {outcome && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              outcome === "Picked Up"
                ? "bg-emerald-500/20 text-emerald-200"
                : outcome === "Voicemail"
                  ? "bg-amber-500/20 text-amber-200"
                  : outcome === "No Pickup (Voicemail Drop)"
                    ? "bg-indigo-500/20 text-indigo-200"
                    : "bg-rose-500/20 text-rose-200"
            }`}
          >
            {outcome}
          </span>
        )}
        {caller && (
          <span className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-white/90">
            <Avatar name={caller} size={16} rounded="lg" />
            {caller}
          </span>
        )}
        {activity.kind === "call" && activity.mode === "triage" && answered && (
          <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200">
            Triage
          </span>
        )}
        {activity.durationSec != null && activity.durationSec > 0 && (
          <span className="text-white/50">· {Math.round(activity.durationSec / 60)}m</span>
        )}
        <span className="ml-auto whitespace-nowrap text-[11.5px] text-white/50">
          {formatRowWhen(activity.at)}
        </span>
        {hasNotes && (
          <ChevronDown
            size={13}
            className={`shrink-0 text-white/50 transition ${open ? "rotate-180" : ""}`}
          />
        )}
      </button>
      {open && (
        <div className="mt-1.5 ml-7 rounded-lg border border-white/5 bg-white/[0.03] px-3 py-2 text-[12.5px] leading-5 text-white/85">
          {notes ? (
            <p className="whitespace-pre-wrap">{notes}</p>
          ) : noAnswer ? (
            <p className="text-white/55">
              No notes logged. {caller || "The rep"} dialled and marked {outcome.toLowerCase()}.
            </p>
          ) : (
            <p className="text-white/55">
              No written notes yet{caller ? ` — ${caller} didn't leave a summary.` : "."}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/** Collapsible shell around the full ActivityFeed, so the user can hide the
 *  whole All / Calls / Emails / SMS / Lead Journey block the same way they
 *  can hide Prior Calls above. */
function ActivityFeedSection({
  leadId,
  open,
  onToggle,
}: {
  leadId: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mt-1.5 flex items-center justify-between border-b border-white/5 bg-white/[0.02] px-4 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex items-center gap-2 text-[12.5px] font-semibold text-white/80 hover:text-white"
        >
          {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          Activity
        </button>
        <span className="text-[11px] text-white/40">All · Calls · Emails · SMS · Lead Journey</span>
      </div>
      {open && <ActivityFeed leadId={leadId} toolbar />}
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

/**
 * Small WhatsApp speech-bubble icon button that sits next to the lead's
 * phone number in the header. Clicking it opens wa.me with the number
 * normalized to E.164 digits. Soft emerald glass pill on hover; the fill
 * stays at WhatsApp's signature #25D366.
 */
function WhatsAppLinkButton({ phone }: { phone: string }) {
  const digits = normalizePhoneForWhatsApp(phone);
  if (!digits) return null;
  return (
    <a
      href={`https://wa.me/${digits}`}
      target="_blank"
      rel="noopener noreferrer"
      title="Send WhatsApp"
      aria-label={`Send WhatsApp to ${phone}`}
      className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-[#25D366] transition hover:bg-emerald-500/15 hover:text-[#2cf078]"
    >
      <WhatsAppIcon size={13} />
    </a>
  );
}

function WhatsAppIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden
    >
      <path d="M16.004 3C9.38 3 4 8.38 4 15c0 2.28.63 4.42 1.73 6.26L4 29l7.93-1.69A12.88 12.88 0 0 0 16 27c6.62 0 12-5.38 12-12S22.63 3 16.004 3Zm0 21.8c-1.98 0-3.9-.53-5.58-1.54l-.4-.24-4.71 1 1-4.6-.26-.42A9.78 9.78 0 0 1 6.2 15c0-5.4 4.4-9.8 9.8-9.8s9.8 4.4 9.8 9.8-4.4 9.8-9.8 9.8Zm5.4-7.33c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.14-.14.3-.35.44-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.6-.92-2.2-.24-.58-.49-.5-.67-.51-.17-.01-.37-.01-.57-.01-.2 0-.52.07-.8.37-.27.3-1.05 1.03-1.05 2.5s1.08 2.9 1.23 3.1c.15.2 2.13 3.26 5.17 4.57.72.31 1.28.5 1.72.64.72.23 1.37.2 1.89.12.58-.09 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.12-.27-.2-.57-.35Z" />
    </svg>
  );
}

function normalizePhoneForWhatsApp(input: string): string {
  // wa.me expects E.164 digits with no leading `+` (e.g. 13105551073 for
  // "(310) 555-1073" or "+1 310 555 1073"). Strip every non-digit, then
  // drop a single leading `1` -> keep as-is. Default to US (1) when the
  // input has exactly 10 digits and no country code.
  const digits = input.replace(/\D+/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `1${digits}`;
  return digits;
}

function buildSummary(lead: NonNullable<ReturnType<typeof useCrm>["state"]["leads"][number]>, state: ReturnType<typeof useCrm>["state"]): string {
  const opps = state.opportunities.filter((opp) => opp.leadId === lead.id);
  const acts = state.activities.filter((activity) => activity.leadId === lead.id);
  const calls = acts.filter((activity) => activity.kind === "call");
  const connects = calls.filter((activity) => activity.outcome === "answered");
  const last = [...acts].sort((a, b) => +new Date(b.at) - +new Date(a.at)).find((activity) => new Date(activity.at).getTime() <= Date.now());
  const opp = opps[0];
  const dispositionId = lead.preCallDisposition ?? opp?.postCallDisposition ?? lead.postCallDisposition;
  const dispLabel = findAnyDisposition(dispositionId)?.label;
  return [
    `${lead.name} is ${lead.status}.`,
    `${lead.source} lead${lead.serviceInterested ? `, interested in ${lead.serviceInterested}` : ""}.`,
    opp ? `Opportunity is ${opp.status} at ${opp.confidence}% confidence (${formatMoney(opp.value)}).` : "No opportunity yet.",
    `Setter ${lead.setter}, closer ${lead.closer}, owner ${lead.owner}.`,
    `${calls.length} calls (${connects.length} answered), ${acts.filter((a) => a.kind === "email").length} emails, ${acts.filter((a) => a.kind === "sms").length} SMS.`,
    last ? `Last activity: ${last.kind} ${formatRowWhen(last.at)} by ${last.user === lead.name ? firstName(lead.name) : last.user}.` : "",
    dispLabel ? `Latest disposition: ${dispLabel}.` : "",
    lead.description,
  ]
    .filter(Boolean)
    .join(" ");
}

/* Header row inside the Disposition menu — reads as "Pre-Call Dispositions"
   / "Post-Call Dispositions" in small-caps slate on the dark glass menu. */
function DispositionMenuHeader({ label }: { label: string }) {
  return (
    <div className="px-3 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
      {label}
    </div>
  );
}

/* One row inside the Disposition menu. `dotClass` is the pre-built tailwind
   class for the coloured leading dot (see preCallDotClass / postCallDotClass
   in `src/lib/dispositions.ts`). */
function DispositionMenuItem({
  label,
  dotClass,
  active,
  onClick,
}: {
  label: string;
  dotClass: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] ${
        active ? "bg-sky-500/15 text-sky-100" : "text-slate-200 hover:bg-white/5"
      }`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
      <span className="flex-1 truncate">{label}</span>
      {active && <Check size={12} className="text-sky-300" />}
    </button>
  );
}
