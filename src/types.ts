export const LEAD_STATUSES = ["Potential", "Qualified", "Unqualified", "Bad Fit"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const OPP_STATUSES = [
  "Demo Booked",
  "Demo Completed",
  "No Show",
  "Cancelled",
  "Won",
  "Lost",
] as const;
export type OppStatus = (typeof OPP_STATUSES)[number];

export const SOURCES = ["facebook", "instagram", "organic", "youtube", "referral"] as const;
export type Source = (typeof SOURCES)[number];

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
}

export const CRM_VERSION = 1;
