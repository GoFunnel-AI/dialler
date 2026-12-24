import { useEffect, useState, type ReactNode } from "react";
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
  PhoneOff,
} from "lucide-react";
// CLOSERS and SETTERS lists are no longer needed on the lead page — the
// Setter and Closer field dropdowns were removed on 17 Dec per Raff.
import { listPathWithSearch } from "../lib/paging";
import { formatCountdown, formatRowWhen } from "../lib/format";
import { getList } from "../lib/views";
import { localTimeString, tzForPhone } from "../lib/leadTz";
import {
  leadDetail,
  leadDetailPillTone,
  leadSource,
  leadSourcePillTone,
  sourceLabel,
} from "../lib/labels";
import { LEAD_STATUSES, SOURCES, type Lead } from "../types";
import { useCrm } from "../state/CrmContext";
import { ActivityFeed } from "./Timeline";
import { Composer, type ComposerMode } from "./Composer";
import { BookPanel } from "./BookPanel";
import { AddReferralModal } from "./AddReferralModal";
import { DialerBar } from "./DialerBar";
import { CallBookedPill } from "./CallBookedPill";
import { ClickToCallPanel } from "./ClickToCallPanel";
import { NotInDialerPill, UncallablePill } from "./UncallableWarning";
import { ClaimBadge } from "./ClaimBadge";
import { claimDialRefusal } from "../lib/claims";
import { isAdminName } from "../lib/team";
import { useNotInDialer } from "../lib/notInDialer";
import { useTeam } from "../state/TeamContext";
import { callableReason, uncallableText } from "../lib/callable";
import { useActiveSession } from "../hooks/useActiveSession";
import { isCallLive, isInSession, startSession } from "../lib/powerDialerStore";
import { canMark, markCall } from "../lib/clickToCall";
import { blockedByShift } from "../lib/shiftStore";
import {
  setNavigationLock,
  useLockAwareNavigate,
  useNavigationLock,
} from "../lib/navigationLock";
import { Avatar, EditableSelect, EditableText, Menu, MenuItem, PILL_BASE, actionBtnCompact, leadStatusClass, pillToneClass } from "./ui";
import {
  PRE_CALL_DISPOSITIONS,
  POST_CALL_DISPOSITIONS,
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
    flash,
    markNurture,
    applyPreCallDisposition,
    applyPostCallDisposition,
    syncStatus,
  } = useCrm();
  // Dec 2026 cleanup (Raff): Prior Calls & Meetings strip, Summarize-lead
  // button and the Activity wrapper header are all gone. The right pane
  // now renders the ActivityFeed directly with its own tab bar on top.
  const lead = state.leads.find((item) => item.id === leadId);
  const [composer, setComposer] = useState<ComposerMode | null>(null);
  const [showBook, setShowBook] = useState(false);
  const [showReferral, setShowReferral] = useState(false);
  const [noteOppId, setNoteOppId] = useState<string | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Refresh every 15s so the local-time line ticks forward.
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((v) => (v + 1) % 1000), 15_000);
    return () => window.clearInterval(t);
  }, []);

  // Navigation lock: keep the setter on this lead while its real call is
  // live (leaving the page would drop it), and after the call until Pickup /
  // No Pickup is marked. Any sidebar item, smart list, breadcrumb or search
  // result that fires a lock-aware navigate call is refused until then.
  const session = useActiveSession();
  const call = session?.call ?? null;
  const callLive = isCallLive(call);
  const awaitingMark = session?.phase === "ringing" && !!call && canMark(call) && (call.untracked || call.status === "ended");
  useEffect(() => {
    const onThisLead = !!session && session.leadIds[session.index] === leadId;
    const shouldLock = onThisLead && (callLive || awaitingMark);
    setNavigationLock(
      shouldLock,
      !shouldLock ? "" : callLive
        ? "Finish the call in the dialer before leaving this lead."
        : "Log Pickup or No Pickup before leaving this lead.",
    );
    return () => setNavigationLock(false, "");
  }, [session?.id, session?.index, callLive, awaitingMark, leadId, session?.leadIds]);

  if (!lead) {
    return (
      <div className="p-8">
        <p className="text-slate-600">
          {syncStatus === "loading" || syncStatus === "idle" ? "Loading this lead…" : "This lead doesn't exist or was deleted."}
        </p>
        <Link to="/leads" className="mt-2 inline-block text-blue-700">
          Back to leads
        </Link>
      </div>
    );
  }

  const list = getList(listKey, state, undefined, state.session.signedInAs ?? "");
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

  return (
    <div className="flex h-full flex-col">
      <DialerBar leadIdInView={lead.id} />
      <NavigationLockBanner />
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2 text-slate-500">
          <BreadcrumbLink to={listPathWithSearch(listHref)} label={list.title} />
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
        statusMenu={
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
              className={`${PILL_BASE} ${leadStatusClass(lead.status)} inline-flex items-center gap-1`}
              title="Change lead status"
            >
              <span className="leading-none">{lead.status}</span>
              <ChevronDown size={11} strokeWidth={2.5} className="opacity-80" aria-hidden />
            </button>
          </Menu>
        }
      />
      <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto border-b border-slate-200 px-4 py-2 thin-scroll">
        {/* Dec 2026 (Raff): everything on ONE compact horizontal line, no
            wrap. The Qualified status dropdown moved into the header block
            under the avatar. gap-1.5, text-xs, px-2.5 py-1.5, nowrap, with
            overflow-x-auto as the narrow-screen fallback. */}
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
                  className={actionBtnCompact}
                  onClick={() => setActivityOpen((v) => !v)}
                  title="Pre-Call / Post-Call Disposition"
                  aria-label="Disposition"
                >
                  <ClipboardList size={13} />
                  {currentPre || currentPost ? (
                    <span className="inline-flex items-center gap-1">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          currentPre
                            ? preCallDotClass(currentPre.tone)
                            : currentPost
                              ? postCallDotClass(currentPost.tone)
                              : "bg-slate-400"
                        }`}
                      />
                      <span className="max-w-[160px] truncate">
                        {(currentPre ?? currentPost)?.label}
                      </span>
                    </span>
                  ) : (
                    <span>Disposition</span>
                  )}
                  <ChevronDown size={12} />
                </button>
              </Menu>
            );
          })()}
          {/* Big primary Dial control. Dec 2026 (Raff): the 30-min
              second-dial gap was lifted — someone else manages that cadence
              externally, so Dial is always clickable here. Daily cap and
              the mandatory-pickup lock still live inside InlineDialControls. */}
          <InlineDialControls lead={lead} phone={contacts[0]?.phone} listKey={listKey} />
          <button
            type="button"
            className={actionBtnCompact}
            onClick={() => setShowBook(true)}
            title="Book Them In — Calendly-style closer scheduler"
          >
            <CalendarPlus size={13} /> Book Them In
          </button>
          {state.opportunities.some((o) => o.leadId === lead.id && o.status === "Won") && (
            <button
              type="button"
              onClick={() => setShowReferral(true)}
              title="Ask for a referral — $2,000 offer"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/25"
            >
              <Plus size={12} /> Add Referral
            </button>
          )}
          <button
            type="button"
            className={actionBtnCompact}
            onClick={() => markNurture(lead.id)}
            title="Claim this lead for 48 hours: it goes on your Nurture / Callback / WhatsApp list and nobody else can call it"
          >
            <BookmarkPlus size={13} /> Nurture / Callback / WhatsApp
          </button>
          <button type="button" className={actionBtnCompact} onClick={() => openComposer("note")}>
            <StickyNote size={13} /> Note
          </button>
          <button type="button" className={actionBtnCompact} onClick={() => openComposer("email")}>
            <Mail size={13} /> Email
          </button>
          <button type="button" className={actionBtnCompact} onClick={() => openComposer("sms")}>
            <MessageSquare size={13} /> SMS
          </button>
          <Menu
            open={moreOpen}
            onClose={() => setMoreOpen(false)}
            placement="bottom-end"
            menu={
              <MenuItem
                onClick={() => {
                  setMoreOpen(false);
                  if (!lead.url) {
                    flash("This lead has no URL yet");
                    return;
                  }
                  void navigator.clipboard?.writeText(lead.url).then(
                    () => flash("Copied lead URL"),
                    () => flash("Couldn't copy"),
                  );
                }}
              >
                Copy lead URL
              </MenuItem>
            }
          >
            <button type="button" aria-label="More" className="shrink-0 rounded-full border border-white/10 bg-[#2c2c2e] p-1.5 text-white/70 hover:bg-[#3a3a3c]" onClick={() => setMoreOpen((v) => !v)}>
              <Ellipsis size={14} />
            </button>
          </Menu>
          <CallBookedPill
            key={lead.id}
            leadId={lead.id}
            closer={lead.closer}
            phone={contacts[0]?.phone}
            opportunities={state.opportunities}
          />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[360px_1fr]">
        <section className="thin-scroll overflow-auto border-r border-slate-200">
          {/* The GoFunnel dialer's call card: real calls ring here. */}
          <ClickToCallPanel />
          {/* Dec 2026 (Raff): the Details / Files tab bar is gone — Files was
              never used, and with only one panel left the bar just stole
              vertical space. The left rail now opens straight to About /
              Opt-in Answers / Tasks / Fields. */}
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
        </section>
        <section className="flex min-h-0 flex-col">
          {/* Dec 2026 cleanup: Summarize lead, Prior Calls & Meetings and the
              Activity wrapper header are gone. ActivityFeed renders its own
              All | Calls | Emails | SMS | Lead Journey tab strip directly
              at the top of this right pane. */}
          <ActivityFeed leadId={lead.id} toolbar />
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
  statusMenu,
}: {
  lead: NonNullable<ReturnType<typeof useCrm>["state"]["leads"][number]>;
  primaryContact?: NonNullable<ReturnType<typeof useCrm>["state"]["contacts"][number]>;
  extraContacts: ReturnType<typeof useCrm>["state"]["contacts"];
  sourceBlock?: string;
  /** Lead status pill + dropdown. Dec 2026 (Raff): lives here under the
   *  avatar so the three right-column lines (name / source / contact) sit
   *  cleanly next to the full left stack. */
  statusMenu?: ReactNode;
}) {
  const label = sourceLabel(lead);
  const source = leadSource(lead);
  const detail = leadDetail(lead);
  const tz = tzForPhone(primaryContact?.phone);
  const uncallable = primaryContact?.phone ? callableReason(primaryContact.phone, lead) : null;
  const localTime = localTimeString(tz, new Date());
  const resource = lead.optInResource;
  const firstDialLock = lead.firstDialUntil ? Math.max(0, new Date(lead.firstDialUntil).getTime() - Date.now()) : 0;
  const activeLock = firstDialLock > 0 ? { by: lead.firstDialBy, msLeft: firstDialLock } : null;
  const { state } = useCrm();
  const me = state.session.signedInAs ?? "";
  const notInDialer = useNotInDialer(lead.id);
  return (
    <div className="border-b border-white/10 bg-[#141416] px-4 pt-4 pb-3">
      <div className="flex items-start gap-3.5">
        {/* Dec 2026 (Raff v2): keep the square initials avatar on its own
            on the left, flush with the single action row below. The lead
            status pill moved OUT from under the avatar and sits inline on
            the top name row next to the source pill. */}
        <Avatar name={lead.name} size={44} rounded="xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-[20px] font-semibold tracking-tight text-white">{lead.name}</h1>
            {/* Dec 2026 (Raff): header pills now mirror the Source + Detail
                pair rendered in every smart list, in the same clean Title
                Case. The old abbreviated `sourceLabel` is still shown in the
                sub-line below for continuity with existing notifications. */}
            <span className={`${PILL_BASE} ${pillToneClass(leadSourcePillTone(source))}`}>
              {source}
            </span>
            <span className={`${PILL_BASE} ${pillToneClass(leadDetailPillTone(detail))}`}>
              {detail}
            </span>
            {statusMenu}
            {activeLock && (
              <span
                className={`${PILL_BASE} ${pillToneClass("amber")} inline-flex items-center gap-1`}
                title="30-min first-dial exclusive"
              >
                <Lock size={11} />
                {activeLock.by ?? "Setter"} · {formatCountdown(activeLock.msLeft)} left
              </span>
            )}
            {firstDialLock <= 0 && <ClaimBadge lead={lead} me={me} />}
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
              {uncallable && <UncallablePill reason={uncallable} />}
              {!uncallable && notInDialer && <NotInDialerPill reason={notInDialer.reason} />}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <Mail size={13} className="text-emerald-300" />
              {primaryContact?.email || "No email on file"}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <Clock size={13} className="text-amber-300" />
              Time Zone {tzFullLabel(tz)} · <span className="font-semibold tabular-nums">{localTime}</span>
            </span>
            {/* Dec 2026 (Raff): Monthly Revenue removed from the header
                contact strip. The same value still lives in the Opt-in
                Answers card on the left rail. */}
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
 * - Not in a session: shows a single big green `Dial` button, which starts a
 *   one-lead session: the DialerBar places a real call through the GoFunnel
 *   dialer frame.
 * - On this lead's call, once there is a call to mark: transforms IN PLACE
 *   into `Pickup` (emerald) and `No Pickup` (rose) side by side. The mark is
 *   logged in the CRM when the call ends; No Pickup then starts the 3-second
 *   auto-advance and applies the first-dial SMS + 30-min lock on brand-new
 *   leads with no prior outbound.
 */
function InlineDialControls({
  lead,
  phone,
  listKey,
}: {
  lead: Pick<Lead, "id" | "name" | "optInResource" | "dnc" | "nurtureClaimedBy" | "nurtureClaimedUntil">;
  phone: string | undefined;
  listKey: string;
}) {
  const { state, touchDial, flash } = useCrm();
  const team = useTeam();
  const me = state.session.signedInAs ?? "";
  // Someone else's claim: no dial (an admin can, plan §8.13). The dial bar checks it again.
  const claimRefused = claimDialRefusal(lead, me, isAdminName(team.members, me));
  const session = useActiveSession();
  const call = session?.call ?? null;
  const isActiveHere =
    !!session &&
    session.leadIds[session.index] === lead.id &&
    session.phase === "ringing" &&
    !!call &&
    canMark(call);

  function onDial() {
    if (blockedByShift("call")) return;
    const id = startSession({
      listTitle: "Single Dial",
      listKey: `single:${listKey}`,
      leadIds: [lead.id],
    });
    if (!id) flash("Finish the call in the dialer first");
  }

  function onPickup() {
    markCall("answered");
    touchDial();
  }

  function onNoPickup() {
    markCall("attempted");
    touchDial();
  }

  if (isActiveHere) {
    return (
      <div className="inline-flex shrink-0 items-center gap-1.5" role="group" aria-label="Log call outcome">
        <button
          type="button"
          onClick={onPickup}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-white shadow-[0_6px_14px_-6px_rgba(16,185,129,0.65)] hover:bg-emerald-400"
          title="Caller picked up — logged as a Pickup when the call ends"
        >
          <Phone size={13} strokeWidth={2.5} /> Pickup
        </button>
        <button
          type="button"
          onClick={onNoPickup}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-rose-400/60 bg-rose-500/20 px-2.5 py-1.5 text-xs font-semibold text-rose-100 shadow-[0_6px_14px_-6px_rgba(244,63,94,0.55)] hover:bg-rose-500/30"
          title="No pickup — logged as Attempted Call · No Pickup when the call ends, then auto-advances in 3s"
        >
          <PhoneOff size={13} strokeWidth={2.5} /> No Pickup
        </button>
      </div>
    );
  }

  const inOtherSession = isInSession(lead.id) && !isActiveHere;
  // The dialer would refuse this number: say why instead of dialing.
  const uncallable = callableReason(phone, lead);
  const title = inOtherSession
    ? "Dial in progress — see the bar at the top"
    : claimRefused
      ? claimRefused
      : uncallable
      ? `${uncallableText(uncallable)}. ${uncallable.message}`
      : "Dial — calls this lead through the dialer";
  return (
    <button
      type="button"
      onClick={onDial}
      disabled={inOtherSession || !!uncallable || !!claimRefused}
      title={title}
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-[0_6px_14px_-6px_rgba(16,185,129,0.65)] transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Phone size={13} strokeWidth={2.5} /> Dial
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
