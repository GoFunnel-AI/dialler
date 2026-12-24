export const LEAD_STATUSES = ["Potential", "Qualified", "Unqualified", "Bad Fit"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const OPP_STATUSES = [
  "Demo Booked",
  "Demo Completed",
  "No Show",
  "Cancelled",
  "Rescheduled",
  "Won",
  "Lost",
] as const;
export type OppStatus = (typeof OPP_STATUSES)[number];

/**
 * Booking types from Raff's Dec 2026 setter feedback. "Triage" is a booking
 * the setter dialed and confirmed first; "Direct" is a landing-page booking
 * with no setter; the two Outbound types are sets a phone setter booked on a
 * cold call, and sets a DM setter booked from DM conversations.
 */
export const BOOKING_TYPES = ["Direct", "Triage", "Outbound Phone Setter", "Outbound DM Setter"] as const;
export type BookingType = (typeof BOOKING_TYPES)[number];

/**
 * How a set was booked, as saved on the opportunity. `outbound` is only on
 * older sets: the form's one outbound option was "Outbound DM Setter" then, so
 * it reads as a DM setter set. New sets save `phoneSetter` or `dmSetter`.
 */
export type BookedVia = "setter" | "direct" | "calendly" | "outbound" | "phoneSetter" | "dmSetter";

export const SET_CONFIRMATION_STATUSES = [
  "Confirmed",
  "Unconfirmed",
  "Reschedule Requested",
] as const;
export type SetConfirmationStatus = (typeof SET_CONFIRMATION_STATUSES)[number];

export const PROGRAMS = ["Launch & Land", "License & Scale", "BizOps Install", "7FRT Lifetime"] as const;
export type ProgramName = (typeof PROGRAMS)[number];

export const RGA_CALL_TYPES = ["Implementation", "Upsell", "Referral check-in"] as const;
export type RgaCallType = (typeof RGA_CALL_TYPES)[number];

export const SOURCES = [
  "facebook",
  "instagram",
  "organic",
  "youtube",
  "referral",
  "linkedin",
  "twitter",
  "dmSetter",
] as const;
export type Source = (typeof SOURCES)[number];

export const FUNNEL_TYPES = ["offer", "resource", "webinar", "dmSetter"] as const;
export type FunnelType = (typeof FUNNEL_TYPES)[number];

/**
 * Source labels Raff signed off on in Dec 2026. Shown everywhere a lead's
 * source renders; call `sourceLabel(lead)` to resolve per-lead.
 */
export const SOURCE_LABELS = [
  "Organic (YouTube)",
  "Organic (Instagram)",
  "DM Setter Lead",
  "LI/X Lead",
  "Webinar Opt-In",
  "Resource Opt-In",
  "Referral",
  "FB Ads",
] as const;
export type SourceLabel = (typeof SOURCE_LABELS)[number];

export type LeadChannel = "organic" | "paid";

export const LOST_REASONS = [
  "",
  "No budget",
  "Timing",
  "Went quiet",
  "Chose another firm",
  "Not a fit",
  "Already hired in-house",
] as const;

export interface LeadFile {
  id: string;
  name: string;
  addedAt: string;
}

export interface Lead {
  id: string;
  name: string;
  status: LeadStatus;
  owner: string;
  setter: string;
  closer: string;
  source: Source;
  campaignName: string;
  adSetName: string;
  adName: string;
  serviceInterested: string;
  lostReason: string;
  address: string;
  url: string;
  description: string;
  createdAt: string;
  leadMagnet: boolean;
  lostFromHot: boolean;
  files: LeadFile[];
  /** ISO timestamp the setter tagged this lead as nurture/callback. Clears after 7 days to Shared Nurture. */
  nurtureTaggedAt?: string;
  /** Came in from a webinar opt-in. */
  isWebinar?: boolean;
  /** Program the signed client is in, for RGA lists. */
  program?: ProgramName;
  /** Recommended next call for signed clients. */
  rgaCallType?: RgaCallType;
  /** Which funnel this lead came in through. Drives notification titles + accent colour. */
  funnelType: FunnelType;
  /** Whether the traffic that produced the lead was paid or organic. */
  channel: LeadChannel;
  /** Human-readable traffic source (e.g. "Meta Ads", "YouTube", "Google Ads"). */
  sourceDetail?: string;
  /** Do-not-call flag — skipped by the power dialer. */
  dnc?: boolean;
  /** Name of the resource / offer / webinar they opted in for (e.g. "Agency Pricing Playbook"). */
  optInResource?: string;
  /** Extra form fields captured on opt-in (agency size, revenue band, etc.) — shown on the lead page sidebar under About. */
  optInFields?: { label: string; value: string }[];
  /** Self-reported monthly revenue in USD (surfaces on the lead page header, after phone/email/TZ). */
  monthlyRevenue?: number;
  /** Setter who first owned the fresh lead; keeps the 30-min exclusive dial window. */
  firstDialBy?: string;
  /** ISO timestamp when the 30-min first-dial exclusive window ends. */
  firstDialUntil?: string;
  /** ISO timestamp when the first-dial auto SMS was sent. */
  firstDialSmsAt?: string;
  /** Setter who claimed this lead (Nurture / Callback / WhatsApp; a 48-hr exclusive, no renewal while live). */
  nurtureClaimedBy?: string;
  /** ISO timestamp when the 48-hr claim ends. */
  nurtureClaimedUntil?: string;
  /** Yes/No tick: has the setter opened a WhatsApp group with this lead? Push 2
   *  (17 Dec) moved the UI for this flag OUT of the lead-page Fields panel
   *  and into the Book Them In drawer, directly under the Phone Number field.
   *  It MUST NOT be rendered anywhere else on any lead page, FIELDS card,
   *  detail drawer or Power Dialer lead pane — only the Book Them In form
   *  shows and toggles it. The field stays on the model only so the Book
   *  Them In drawer can read/persist it across sessions. */
  whatsappGroupCreated?: boolean;
  /** When this lead came in as a referral from a signed client, the id of
   *  the referring lead. Drives the RGA Signed Clients · Referrals list.
   *  See the Add Referral flow Raff described on 17 Dec. */
  referrerLeadId?: string;
  /** Latest Pre-Call Disposition id the setter tagged on this lead (see
   *  `src/lib/dispositions.ts` for the canonical list). Surfaces as a pill
   *  on the lead page and feeds the Lead Page Disposition dropdown's
   *  highlighted entry. */
  preCallDisposition?: string;
  /** ISO timestamp of the latest Pre-Call Disposition tag. */
  preCallDispositionAt?: string;
  /** Latest Post-Call Disposition id for leads with no booked opportunity
   *  (closed/historical). Normally this lives on the Opportunity record. */
  postCallDisposition?: string;
  /** ISO timestamp of the latest Post-Call Disposition tag at the lead level. */
  postCallDispositionAt?: string;
  /** Close's own values for this lead, copied on every Close read (server/closePlan.ts). Close owns them: the CRM never edits them. */
  close?: CloseCopy;
}

/** A Close value as Close gives it: one string, or a list for a multi-choice field. "" when empty. */
export type CloseValue = string | string[];

/**
 * The raw Close values the list engine reads (plan §5.3), from the Close lead
 * the CRM read most recently for this lead.
 */
export interface CloseCopy {
  /** The Close lead these came from. */
  id: string;
  source: CloseValue;
  campaignName: CloseValue;
  skCampaignName: CloseValue;
  funnelsEntered: CloseValue;
  currentFunnel: CloseValue;
  tags: CloseValue;
  /** "Webinar Evergreen Pipeline (Amplivert)", e.g. Registered / VIP Registered. */
  webinarPipeline: CloseValue;
  /** "Webinar Date (Amplivert)". */
  webinarDate: CloseValue;
  currentWebinar: CloseValue;
  /** The lead's Close status, one of Close's 12 (the CRM's `status` is the 4 they map to). */
  status: string;
  /** Each Close deal: its stage (`status`), the stage's kind (active / won / lost) and pipeline. */
  deals: { id: string; status: string; type: string; pipeline: string; updatedAt: string }[];
}

export interface Contact {
  id: string;
  leadId: string;
  name: string;
  email: string;
  phone: string;
  title: string;
}

export interface Opportunity {
  id: string;
  leadId: string;
  contactId: string;
  status: OppStatus;
  confidence: number;
  value: number;
  note: string;
  setAt: string;
  demoAt: string;
  /** Who takes this call, when Calendly said so. Without it, the lead's closer does. */
  closer?: string;
  /** False for direct bookings that haven't been confirmed by the setter. */
  confirmed?: boolean;
  /** How the booking came in. `direct` are the ones that live on the Unbooked calendar until confirmed. */
  bookedVia?: BookedVia;
  /** Rich confirmation status (replaces just-a-boolean): Confirmed, Unconfirmed, WhatsApp, Reschedule Requested. */
  confirmationStatus?: SetConfirmationStatus;
  /** Latest Post-Call Disposition id the closer tagged on this booked
   *  call (see `src/lib/dispositions.ts`). Drives the Sets table's
   *  Post-Call Disposition column + the lead-page pill. */
  postCallDisposition?: string;
  /** ISO timestamp of the latest Post-Call Disposition tag. */
  postCallDispositionAt?: string;
}

export interface Task {
  id: string;
  leadId: string;
  text: string;
  dueAt: string;
  completed: boolean;
  completedAt?: string;
  assignee: string;
}

export type ActivityKind = "sms" | "email" | "call" | "task" | "note" | "meeting" | "status";

export type CallMode = "outbound" | "triage";

export interface Activity {
  id: string;
  leadId: string;
  contactId: string;
  kind: ActivityKind;
  at: string;
  user: string;
  direction?: "inbound" | "outbound";
  body?: string;
  subject?: string;
  preview?: string;
  outcome?: "attempted" | "answered" | "voicemail";
  durationSec?: number;
  title?: string;
  /** Call activities split on mode. Triage = fresh inbound (<= 48h). Outbound = older. */
  mode?: CallMode;
  /** True when the dial was started by clicking a mole in the gamified dialer. */
  fromMole?: boolean;
  /** Flag for emails/texts that came from (or went out through) an outside service. */
  syncedFrom?: "gmail" | "twilio" | "helpscout";
  /** Lightweight signal flag for Revival/Opened filters (events we don't log as full activities). */
  signal?: "email-open" | "webinar-registered";
  /** Call activities only. Set to "pickup" when the setter pressed the Picked Up button. */
  dispositionTag?: "pickup";
  /** True for auto-sent first-dial SMS (shows a small "auto" badge on the timeline). */
  auto?: boolean;
  /**
   * Call activities only. True when the dial went to voicemail AND the setter
   * hit the `Voicemail Drop` button in the DialerBar (their pre-recorded
   * script was played into the call). Displayed as
   * `No Pickup (Voicemail Drop)` on prior-call rows and timeline items so a
   * drop reads differently from a plain no-answer attempt.
   */
  voicemailDrop?: boolean;
  /** What the dialer said about this call or text (see `DialerFacts`). */
  dialer?: DialerFacts;
}

/**
 * The dialer's side of a call or text: written by its webhooks
 * (`api/webhooks/gofunnel.ts`, records `gf-call-<callId>` / `gf-text-<textId>`),
 * and by click-to-call when the setter logs the call in the CRM.
 */
export interface DialerFacts {
  /** The dialer's call id (calls). */
  callId?: string;
  /** The dialer's text id (texts). */
  textId?: string;
  /** The setter logged this call in the CRM (click-to-call): their outcome and name win over the dialer's. */
  fromCrm?: boolean;
  /** The click-to-call request the setter's log came from. */
  requestId?: string;
  /** The dialer's result code, e.g. "SALE", "NA", "GFMISS". */
  statusCode?: string;
  /** The outcome the rep picked in the dialer ("Callback", "Booked"…). */
  outcomeLabel?: string;
  /** Notes the rep typed in the dialer. */
  notes?: string;
  /** The dialer campaign's name. */
  campaign?: string;
  /** Inbound call nobody answered. */
  missed?: boolean;
  /** The caller left a voicemail (missed inbound call). */
  voicemailLeft?: boolean;
  /** The dialer has a recording of this call. */
  recording?: boolean;
  /** The dialer's AI review, when it made one. */
  score?: number;
  grade?: string;
  summary?: string;
  /** The carrier's verdict on a sent text. */
  delivery?: "delivered" | "failed";
  /** The lead replied STOP (opted_out) or START (opted_in). */
  consent?: "opted_out" | "opted_in";
  /** When the newest dialer event applied here was sent (older ones arriving late don't undo it). */
  eventAt?: string;
}

export interface ChatMessage {
  id: string;
  at: string;
  user: string;
  body: string;
  /** Conversation this message belongs to. Older messages without one fall back to the first channel. */
  conversationId?: string;
}

export type ConversationKind = "channel" | "dm";

export interface Conversation {
  id: string;
  kind: ConversationKind;
  /** Display label. Channels include the # prefix (e.g. "#general"). DMs use the counterpart's full name. */
  name: string;
  /** For DMs: the two participant display names. Omitted for channels. */
  members?: string[];
  /** Optional short description (channels only). */
  description?: string;
}

export interface Notification {
  id: string;
  kind: "new-lead" | "new-opt-in" | "new-direct-booking" | "system";
  at: string;
  leadId?: string;
  title: string;
  body?: string;
  dismissed?: boolean;
  /** For "new-opt-in": the resource the lead downloaded. */
  resource?: string;
  /** For "new-direct-booking": the closer the lead booked with. */
  closerName?: string;
  /** For "new-direct-booking": ISO timestamp of the scheduled call. */
  callAt?: string;
}

export interface SessionState {
  signedInAs: string | null;
  email: string | null;
  sessionStart: string | null;
  lastDialAt: string | null;
  cooldowns: Record<string, string>;
  claimQueue: string[];
  /** Notifications this person closed ("Later"): hidden for them only. */
  dismissedNotifications?: string[];
}

export interface AppSettings {
  /** First-dial auto SMS template. {FirstName} and {Resource} get interpolated. Editable in Settings. */
  firstDialTemplate: string;
}

export const DEFAULT_FIRST_DIAL_TEMPLATE =
  "Hey {FirstName}, saw you just opted in for {Resource}. I'll give you a call within the next 30 minutes.";

/** Email & SMS templates. {FirstName} / {Resource} / {User} are replaced at send time. */
export const EMAIL_TEMPLATES: { id: string; label: string; subject: string; body: string }[] = [
  {
    id: "opt-in-followup",
    label: "Opt-in follow-up",
    subject: "Following your opt-in for {Resource}",
    body: "Hey {FirstName},\n\nThanks for grabbing {Resource}. I'll give you a call in the next 30 minutes to answer anything that came up while you read it.\n\n— {User}",
  },
  {
    id: "confirmation-reminder",
    label: "Confirmation reminder",
    subject: "Quick confirm — our call tomorrow",
    body: "Hey {FirstName},\n\nJust confirming our call on the calendar. Reply Y and I'll know you're locked in.\n\n— {User}",
  },
  {
    id: "missed-call",
    label: "Missed call",
    subject: "Just tried you",
    body: "Hey {FirstName}, I tried you a moment ago — line didn't connect on my end. I'll try again shortly or reply here with a better time.\n\n— {User}",
  },
  {
    id: "reschedule",
    label: "Reschedule",
    subject: "Need to move our call?",
    body: "Hey {FirstName},\n\nIf the current time no longer works, send a window that does and I'll move it for you.\n\n— {User}",
  },
  {
    id: "recap",
    label: "Post-call recap",
    subject: "Recap of our call",
    body: "Hey {FirstName},\n\nQuick recap of what we covered and the next step we agreed on. Let me know if I missed anything.\n\n— {User}",
  },
];

export const SMS_TEMPLATES: { id: string; label: string; body: string }[] = [
  {
    id: "opt-in-followup",
    label: "Opt-in follow-up",
    body: "Hey {FirstName}, {User} here — saw you grabbed {Resource}. Giving you a quick call in the next 30 min.",
  },
  {
    id: "confirmation-reminder",
    label: "Confirmation reminder",
    body: "Hey {FirstName}, {User} here — just confirming our call. Reply Y to lock it in.",
  },
  {
    id: "missed-call",
    label: "Missed call",
    body: "Hey {FirstName}, {User} — just tried you, didn't connect. I'll try once more this afternoon.",
  },
  {
    id: "reschedule",
    label: "Reschedule",
    body: "Hey {FirstName}, want to move our call? Send a time that works and I'll shift it.",
  },
  {
    id: "whisperflow",
    label: "Whisperflow (cooldown)",
    body:
      "Hey, it's just {User} here with Cameron England, just gave you a quick ring, but the line didn't seem to connect on my end, I saw you opted in for either the resource or booked a call about potentially starting, we can easily do that, I'll give you a call back within the next 30 minutes.",
  },
];

export interface CrmState {
  version: number;
  /** ET civil date (YYYY-MM-DD) the timestamps were aligned to. */
  anchor: string;
  leads: Lead[];
  contacts: Contact[];
  opportunities: Opportunity[];
  tasks: Task[];
  activities: Activity[];
  conversations: Conversation[];
  chat: ChatMessage[];
  notifications: Notification[];
  session: SessionState;
  settings: AppSettings;
}

export const CRM_VERSION = 5;

export type PillTone =
  | "amber"
  | "emerald"
  | "sky"
  | "rose"
  | "violet"
  | "slate"
  | "slateStrong"
  | "gold";
