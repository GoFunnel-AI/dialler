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

export const PROGRAMS = ["Launch & Land", "License & Scale", "BizOps Install", "7FRT Lifetime"] as const;
export type ProgramName = (typeof PROGRAMS)[number];

export const RGA_CALL_TYPES = ["Implementation", "Upsell", "Referral check-in"] as const;
export type RgaCallType = (typeof RGA_CALL_TYPES)[number];

export const SOURCES = ["facebook", "instagram", "organic", "youtube", "referral"] as const;
export type Source = (typeof SOURCES)[number];

export const FUNNEL_TYPES = ["offer", "resource", "webinar"] as const;
export type FunnelType = (typeof FUNNEL_TYPES)[number];

export type LeadChannel = "organic" | "paid";

export const SERVICES = [
  "BizOps Offer",
  "License Partnership",
  "Scale Accelerator",
  "Ops Install",
  "White Label License",
] as const;
export type ServiceName = (typeof SERVICES)[number];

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
  /** False for direct bookings that haven't been confirmed by the setter. */
  confirmed?: boolean;
  /** How the booking came in. `direct` are the ones that live on the Unbooked calendar until confirmed. */
  bookedVia?: "setter" | "direct" | "calendly" | "outbound";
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
  /** Flag for emails/texts sent through the synced external provider (mock in this build). */
  syncedFrom?: "gmail" | "twilio" | "helpscout";
  /** Lightweight signal flag for Revival/Opened filters (events we don't log as full activities). */
  signal?: "email-open" | "webinar-registered";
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

export interface Celebration {
  id: string;
  at: string;
  name: string;
  dialCount: number;
  mine: boolean;
}

export interface SummitState {
  /** Daily sets target each climber is racing toward. */
  dailyTarget: number;
  /** YYYY-MM-DD ET of the day the counts belong to. */
  anchor: string;
  /** Sets booked today per setter. */
  counts: Record<string, number>;
  /** Last booking ISO timestamp per setter, used for streak + animation triggers. */
  lastAt: Record<string, string>;
  /** Count of back-to-back bookings in the current rolling 60-min window. */
  streak: Record<string, number>;
  /** Monotonic bookings log for the ticker/overtake detection. */
  log: SummitBooking[];
  /** Seeded example dialer hours today per setter. Rate metrics = count ÷ this. */
  dialerHours: Record<string, number>;
}

export interface SummitBooking {
  id: string;
  setter: string;
  at: string;
  leadName?: string;
}

export interface SessionState {
  signedInAs: string | null;
  email: string | null;
  sessionStart: string | null;
  lastDialAt: string | null;
  cooldowns: Record<string, string>;
  claimQueue: string[];
}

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
  celebration: Celebration | null;
  summit: SummitState;
}

export const CRM_VERSION = 4;
