/**
 * Example CRM data for License & Scale.
 * This file is the only data source. A live CRM client can replace `createSeed()`
 * later; screens read the same types.
 */
import {
  anchorToday,
  atOffset,
  civilInET,
  diffCivil,
  firstName,
  partsET,
  slugify,
  weekdayIndex,
} from "../lib/format";
import {
  CRM_VERSION,
  DEFAULT_FIRST_DIAL_TEMPLATE,
  SERVICES,
  type Activity,
  type Contact,
  type CrmState,
  type FunnelType,
  type Lead,
  type LeadStatus,
  type Opportunity,
  type OppStatus,
  type ProgramName,
  type RgaCallType,
  type SessionState,
  type Source,
  type Task,
} from "../types";

export const CURRENT_USER = "Raff Talbot";

export const SETTERS = [
  "James Boon",
  "Natalie Borovska",
  "Junior Samuels",
  "David Pedzai",
  "Hamza",
] as const;

export type SetterName = (typeof SETTERS)[number];

export const CLOSERS = [
  "Harry Mundi",
  "Orlando Ncube",
  "Peter Bennett",
  "Daniel Graham",
  "Kur Arob",
] as const;

const PROFILE: Record<
  SetterName,
  { dials: number; connectRate: number; convoRate: number; speedMin: number; hours: number[] }
> = {
  "James Boon": { dials: 14, connectRate: 0.43, convoRate: 0.55, speedMin: 5, hours: [9, 10] },
  "Natalie Borovska": { dials: 11, connectRate: 0.36, convoRate: 0.5, speedMin: 12, hours: [9, 10] },
  "Junior Samuels": { dials: 8, connectRate: 0.28, convoRate: 0.45, speedMin: 26, hours: [8, 9, 11] },
  "David Pedzai": { dials: 5, connectRate: 0.2, convoRate: 0, speedMin: 52, hours: [8, 10, 11] },
  Hamza: { dials: 12, connectRate: 0.42, convoRate: 0.45, speedMin: 8, hours: [9, 10] },
};

/** Relative volume by day, shared with the dashboard targets. Offset 0 is today. */
export function dayWeight(offset: number, now: Date): number {
  if (offset < 0 || offset > 48) return 0;
  const c = civilInET(now, offset);
  const wd = weekdayIndex(c.y, c.m, c.d);
  if (offset === 0) return 1;
  if (wd === 6) return 0.08;
  if (wd === 0) return offset <= 7 ? 0.55 : 0.18;
  if (offset <= 7) return 0.4;
  if (offset <= 14) return 0.2;
  if (offset <= 31) return 0.1;
  return 0.04;
}

const NAMES = [
  "Gaurav Malhotra",
  "Priya Shah",
  "Marcus Hale",
  "Elena Vasquez",
  "Jordan Blake",
  "Amira Hassan",
  "Colin Wright",
  "Sofia Rossi",
  "Noah Patel",
  "Hannah Brooks",
  "Diego Alvarez",
  "Claire Nguyen",
  "Owen Carter",
  "Fatima Rahman",
  "Liam O'Connor",
  "Maya Chen",
  "Andre Williams",
  "Grace Kim",
  "Samuel Okonkwo",
  "Ruby Ellis",
  "Hassan Ali",
  "Chloe Martin",
  "Ethan Brooks",
  "Aisha Khan",
  "Benjamin Clarke",
  "Nora Lindstrom",
  "Caleb Foster",
  "Isabella Romero",
  "Malik Johnson",
  "Harper Quinn",
  "Yusuf Demir",
  "Olivia Grant",
  "Theo Moreau",
  "Sienna Walsh",
  "Aaron Goldberg",
  "Leila Haddad",
  "Patrick Byrne",
  "Naomi Adler",
  "Victor Lang",
  "Freya Olsen",
  "Jamal Wright",
  "Camille Dubois",
  "Henry Zhao",
  "Tara Singh",
  "Dominic Reyes",
  "Elise Berger",
  "Omar Farouk",
  "Paige Donovan",
  "Felix Kruger",
  "Ananya Iyer",
  "Connor Walsh",
  "Mei Lin",
  "Robert Hale",
  "Yasmin Costa",
  "Luke Brennan",
  "Ingrid Solberg",
  "Andrej Novak",
  "Keisha Brown",
  "Thomas Adler",
  "Bianca Ferreira",
];

const CREATED_OFFSET = [
  55, 0, 0, 0, 0, 0, 3, 4, 5, 6, 2, 1, 5, 7, 9, 10, 12, 4, 10, 16, 22, 30, 12, 18, 40, 9, 25, 14, 34,
  36, 40, 29, 45, 20, 22, 18, 26, 15, 21, 28, 19, 33, 24, 31, 17, 23, 27, 16, 19, 42, 11, 27, 35, 8, 22,
  14, 38, 18, 25, 13,
];

const PAID = [
  {
    campaign: "DMC | Cold | US | direct VSL | image",
    adSet: "DMC | Cold | US | direct VSL | broad | image",
    ads: ["ad01_brand_red_built_for_you", "ad04_operator_desk_static", "ad07_red_stamp_offer"],
  },
  {
    campaign: "DMC | Cold | US | direct VSL | video",
    adSet: "DMC | Cold | US | direct VSL | lookalike | video",
    ads: ["ad02_founder_cutdown_15s", "ad11_vsl_hook_whiteboard"],
  },
  {
    campaign: "LNS | Warm | US | webinar | image",
    adSet: "LNS | Warm | US | webinar | engagers",
    ads: ["ad03_webinar_seat_blue", "ad09_case_study_carousel"],
  },
  {
    campaign: "LNS | Retarget | US | testimonial | video",
    adSet: "LNS | Retarget | US | testimonial | 30d",
    ads: ["ad05_client_quote_cut", "ad12_before_after_ops"],
  },
];

const ORGANIC_C = {
  campaign: "Organic | SEO | blog",
  adSet: "Organic | SEO | blog | nonbrand",
  ads: ["seo_bizops_checklist", "seo_license_vs_agency"],
};
const REFERRAL_C = {
  campaign: "Referral | Partner | US | intro",
  adSet: "Referral | Partner | US | intro",
  ads: ["partner_intro_card"],
};
const YT_C = {
  campaign: "YT | Cold | US | pre-roll | video",
  adSet: "YT | Cold | US | pre-roll | in-market",
  ads: ["ad08_preroll_6s", "ad15_preroll_15s_offer"],
};

const ADDRESSES = [
  "Philadelphia, USA",
  "Los Angeles, USA",
  "New York, USA",
  "Chicago, USA",
  "Austin, USA",
  "Toronto, Canada",
  "San Francisco, USA",
  "Atlanta, USA",
  "Manchester, UK",
  "Denver, USA",
  "Sydney, Australia",
  "Dubai, UAE",
];

const BLURBS = [
  "Runs a 12-person agency and wants the offer installed, not rebuilt.",
  "Owner-operator. Asked about licensing BizOps after the VSL.",
  "Scaling a local services firm. Curious about the setter desk.",
  "Came in from a partner intro. Wants pricing before a demo.",
  "Already has closers. Looking at the license instead of hiring.",
  "Asked how fast a new lead gets a first dial.",
  "Comparing the install with an in-house ops hire.",
  "Wants the white-label version for two sister brands.",
  "Booked after the webinar. Bringing an ops lead.",
  "Quiet on price. Still opening the emails.",
];

const TITLES = ["Founder", "Owner", "Managing Director", "COO", "Operator", "Principal"];
const AREAS = ["215", "310", "415", "512", "617", "702", "312", "404", "206", "303", "646", "786"];

const EMAILS = [
  {
    subject: "Tomorrow at 2pm ET: the operator scorecard, live",
    preview: "Hey {first}, tomorrow, 2pm Eastern. We'll walk the scorecard we use in week one of an install.",
  },
  {
    subject: "The install that took a 9-person team off the tools",
    preview: "Hey {first}, quick note on the same offer structure, with the numbers from last quarter.",
  },
  {
    subject: "Re: your BizOps numbers",
    preview: "Hey {first}, sending the one-pager we mentioned. Two pages, no deck.",
  },
  {
    subject: "One hour. Last seat.",
    preview: "Hey {first}, I'm going live in three hours. One hour on the license model.",
  },
  {
    subject: "Following the demo",
    preview: "Hey {first}, notes from the call and the two decisions we parked.",
  },
  {
    subject: "Tomorrow at 4pm ET: the quiet license model, live",
    preview: "Hey {first}, tomorrow, 4pm Eastern. How the desk runs once the offer is installed.",
  },
];

const SMS_OUT = [
  "Hey {first}, it's {user} from License & Scale. Can you still do Thursday at 2pm ET?",
  "Sending the one-pager now. Two pages.",
  "Just tried you — I'll try once more this afternoon.",
  "If you want the install window this month, I can hold a seat until Friday.",
  "Quick one: are you the person who owns the offer, or should I loop someone else in?",
];

const NOTES = [
  "Asked for the license deck before looping in a partner.",
  "Keen on BizOps. Wants pricing after the demo.",
  "Gatekeeper said to try Thursday afternoon.",
  "Compared us with an in-house hire. Timing is this quarter.",
  "Wants the setter script before they commit to a date.",
  "Decision sits with the founder. Ops lead will join the demo.",
];

const TASKS = ["Follow up", "Send the one-pager", "Confirm the demo", "Chase the no-show", "Loop in the ops lead"];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rand: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rand() * arr.length)]!;
}

function emailFor(name: string, extra = ""): string {
  const parts = name.toLowerCase().replace(/'/g, "").split(/\s+/);
  const first = parts[0] ?? "lead";
  const last = parts.slice(1).join("") || "lead";
  return `${first}.${last}${extra}@example.com`;
}

/**
 * UK leads sprinkled across the seed so the DialerBar's auto-matched Caller
 * ID pill has real `+44` numbers to pick up on. Keyed by lead index so the
 * right seat in Today's Sets / Speed To Lead / Direct Bookings lights up
 * when Raff clicks in.
 */
const UK_LEAD_PHONES: Record<number, { phone: string; city: string }> = {
  // Amira Hassan — Raff-owned fresh lead (Speed To Lead + Today's Sets +
  // Unconfirmed). Clicking her from any smart list auto-matches UK caller
  // ID on dial.
  5: { phone: "+44 7700 900412", city: "London, UK" },
  // Jordan Blake — Raff-owned fresh lead (Speed To Lead + Today's Sets).
  4: { phone: "+44 20 7946 0519", city: "London, UK" },
  // Colin Wright — a few-day-old lead, covers the Nurture / regular lists.
  6: { phone: "+44 7700 900831", city: "Manchester, UK" },
};

function phoneFor(i: number): string {
  const uk = UK_LEAD_PHONES[i];
  if (uk) return uk.phone;
  const area = AREAS[i % AREAS.length];
  const line = String(1000 + ((i * 73) % 9000)).padStart(4, "0");
  return `(${area}) 555-${line}`;
}

function cityOverrideForLead(i: number): string | undefined {
  return UK_LEAD_PHONES[i]?.city;
}

function statusFor(i: number): LeadStatus {
  if (i === 0 || (i >= 9 && i <= 11) || (i >= 28 && i <= 32)) return "Qualified";
  if (i >= 18 && i <= 27) return i % 2 === 0 ? "Qualified" : "Potential";
  if (i >= 33 && i <= 37) return "Unqualified";
  if (i >= 38 && i <= 43) return "Bad Fit";
  if (i >= 44 && i <= 46) return "Unqualified";
  if (i >= 47) {
    const rest: LeadStatus[] = [
      "Qualified",
      "Qualified",
      "Qualified",
      "Qualified",
      "Qualified",
      "Qualified",
      "Qualified",
      "Potential",
      "Potential",
      "Potential",
      "Potential",
      "Potential",
      "Potential",
    ];
    return rest[i - 47] ?? "Potential";
  }
  return "Potential";
}

function sourceFor(i: number): Source {
  if (i === 0 || (i >= 18 && i <= 24)) return "facebook";
  if (i >= 6 && i <= 11) return "organic";
  if (i >= 25 && i <= 27) return "instagram";
  if (i % 11 === 0) return "youtube";
  if (i % 9 === 0) return "referral";
  if (i % 5 === 0) return "instagram";
  return "facebook";
}

const PAID_SOURCE_DETAIL: Record<Source, string> = {
  facebook: "Meta Ads",
  instagram: "Meta Ads",
  youtube: "YouTube Ads",
  organic: "Organic",
  referral: "Referral",
  linkedin: "LinkedIn Ads",
  twitter: "X Ads",
  dmSetter: "DM Setter",
};

const ORGANIC_SOURCE_DETAIL: Record<Source, string> = {
  facebook: "Organic Social",
  instagram: "Organic IG",
  organic: "Organic Search",
  youtube: "YouTube Organic",
  referral: "Partner Referral",
  linkedin: "LinkedIn Organic",
  twitter: "X Organic",
  dmSetter: "DM Setter",
};

function channelFor(source: Source, i: number): "organic" | "paid" {
  if (source === "organic" || source === "referral") return "organic";
  if (source === "youtube") return i % 3 === 0 ? "organic" : "paid";
  return "paid";
}

function sourceDetailFor(source: Source, channel: "organic" | "paid"): string {
  return channel === "paid" ? PAID_SOURCE_DETAIL[source] : ORGANIC_SOURCE_DETAIL[source];
}

function campaignFor(source: Source, i: number) {
  if (source === "organic") return ORGANIC_C;
  if (source === "referral") return REFERRAL_C;
  if (source === "youtube") return YT_C;
  return PAID[i % PAID.length]!;
}

function isSetter(name: string): name is SetterName {
  return (SETTERS as readonly string[]).includes(name);
}

function sameDayInET(iso: string, now: Date): boolean {
  const target = civilInET(new Date(iso));
  const today = civilInET(now);
  return target.y === today.y && target.m === today.m && target.d === today.d;
}

export function createSeed(now = new Date()): CrmState {
  if (NAMES.length !== 60 || CREATED_OFFSET.length !== 60) {
    throw new Error("Seed tables must contain 60 leads");
  }
  const clock = new Date(now);
  clock.setSeconds(0, 0);
  const rand = mulberry32(20261214);
  const nowParts = partsET(clock);

  const setterOf: string[] = new Array(60);
  const counts: Record<string, number> = Object.fromEntries(SETTERS.map((s) => [s, 0]));
  setterOf[0] = "David Pedzai";
  counts["David Pedzai"] = 1;
  SETTERS.forEach((s, idx) => {
    setterOf[1 + idx] = s;
    counts[s] = (counts[s] ?? 0) + 1;
  });
  let si = 0;
  for (let i = 6; i < 60; i++) {
    while ((counts[SETTERS[si % 5]!] ?? 0) >= 12) si += 1;
    const s = SETTERS[si % 5]!;
    setterOf[i] = s;
    counts[s] = (counts[s] ?? 0) + 1;
    si += 1;
  }
  for (const s of SETTERS) {
    if (counts[s] !== 12) throw new Error(`Expected 12 leads for ${s}, got ${counts[s]}`);
  }

  const leads: Lead[] = [];
  const contacts: Contact[] = [];
  const opportunities: Opportunity[] = [];
  const tasks: Task[] = [];
  const activities: Activity[] = [];
  const tally = new Map<string, number>();
  const neglected = new Set<number>([28, 29, 30, 31, 32]);
  const speedIdx = new Set<number>([1, 2, 3, 4, 5]);

  let nLead = 0;
  let nContact = 0;
  let nOpp = 0;
  let nTask = 0;
  let nAct = 0;
  const id = (n: number, p: string) => `${p}_${String(n).padStart(4, "0")}`;

  for (let i = 0; i < 60; i++) {
    const name = NAMES[i]!;
    const source = sourceFor(i);
    const camp = campaignFor(source, i);
    const noPhone = i >= 12 && i <= 17;
    const channel = channelFor(source, i);
    const lead: Lead = {
      id: id(++nLead, "lead"),
      name,
      status: statusFor(i),
      owner: setterOf[i]!,
      setter: setterOf[i]!,
      closer: i === 0 ? "Orlando Ncube" : CLOSERS[i % CLOSERS.length]!,
      source,
      campaignName: camp.campaign,
      adSetName: camp.adSet,
      adName: camp.ads[i % camp.ads.length]!,
      serviceInterested: SERVICES[i % SERVICES.length]!,
      lostReason:
        i >= 33 && i <= 37
          ? ["Chose another firm", "Timing", "No budget", "Went quiet", "Already hired in-house"][i - 33]!
          : i >= 38 && i <= 43
            ? "Not a fit"
            : i >= 44 && i <= 46
              ? "Went quiet"
              : "",
      address:
        cityOverrideForLead(i) ??
        (i !== 0 && (i % 11 === 0 || i % 13 === 0) ? "" : ADDRESSES[i % ADDRESSES.length]!),
      url: `https://app.licenseandscale.com/lead/${slugify(name)}`,
      description: i !== 0 && i % 8 === 0 ? "" : BLURBS[i % BLURBS.length]!,
      createdAt: atOffset(clock, CREATED_OFFSET[i]!, 8, 5 + (i % 20)),
      leadMagnet: i >= 18 && i <= 27,
      lostFromHot: i >= 33 && i <= 37,
      files: [],
      funnelType: i >= 18 && i <= 27 ? "resource" : "offer",
      channel,
      sourceDetail: sourceDetailFor(source, channel),
      dnc: i === 37 || i === 44,
    };
    leads.push(lead);
    contacts.push({
      id: id(++nContact, "con"),
      leadId: lead.id,
      name,
      email: emailFor(name),
      phone: noPhone ? "" : phoneFor(i),
      title: TITLES[i % TITLES.length]!,
    });
    if (i % 7 === 0 && i !== 0 && (i < 12 || i > 17)) {
      const last = name.split(/\s+/).slice(-1)[0] ?? "Partner";
      contacts.push({
        id: id(++nContact, "con"),
        leadId: lead.id,
        name: `Alex ${last}`,
        email: emailFor(`Alex ${last}`, ".team"),
        phone: phoneFor(i + 80),
        title: "Operations",
      });
    }
  }

  const gaurav = leads[0]!;
  gaurav.status = "Qualified";
  gaurav.setter = "David Pedzai";
  gaurav.closer = "Orlando Ncube";
  gaurav.owner = "Orlando Ncube";
  gaurav.source = "facebook";
  gaurav.campaignName = "DMC | Cold | US | direct VSL | image";
  gaurav.adSetName = "DMC | Cold | US | direct VSL | broad | image";
  gaurav.adName = "ad01_brand_red_built_for_you";
  gaurav.serviceInterested = "BizOps Offer";
  gaurav.lostReason = "";
  gaurav.address = "Philadelphia, USA";
  gaurav.description = "Runs a 14-person agency. Asked about licensing the BizOps offer after the VSL.";
  gaurav.leadMagnet = false;
  gaurav.lostFromHot = false;
  gaurav.url = "https://app.licenseandscale.com/lead/gaurav-malhotra";
  gaurav.optInResource = "Operator Scorecard Call";
  gaurav.monthlyRevenue = 180_000;
  gaurav.optInFields = [
    { label: "Agency size", value: "14 people" },
    { label: "Monthly revenue", value: "$140k–$220k" },
    { label: "Primary offer", value: "Done-for-you ops install" },
    { label: "Timeline to start", value: "This quarter" },
  ];

  // Post-processing: assign the owner-signed-off opt-in resources to the
  // Opt-In pools, reclassify a handful of leads as DM Setter / LI/X / YouTube
  // Organic / IG Organic so Raff sees the full source mix Dec 2026 signed off on.
  // Dec 2026 (Raff): resource names shown in the Resource Opt-Ins smart
  // list's Detail column (he removed the old "Resource Opted-In" column
  // because the Detail pill already names the resource the lead came in
  // through). The two new entries — 7 Figure Roadmap and Licensing
  // Blueprint — were the examples Raff called out when signing off.
  const resourceCatalog = [
    "7 Figure Roadmap",
    "Licensing Blueprint",
    "Agency Pricing Playbook",
    "Operator Scorecard",
    "Owner Operator Checklist",
    "7-Figure Offer Template",
    "Discovery Call Deck",
  ];
  const OPT_IN_EXTRA_FIELDS = [
    { label: "Agency size", value: "6 people" },
    { label: "Monthly revenue", value: "$50k–$90k" },
    { label: "Primary offer", value: "Retainer" },
  ];
  leads.forEach((lead, i) => {
    if (lead.leadMagnet || lead.funnelType === "resource" || lead.funnelType === "offer") {
      if (!lead.optInResource) {
        lead.optInResource = resourceCatalog[i % resourceCatalog.length]!;
      }
      if (!lead.optInFields) {
        lead.optInFields = OPT_IN_EXTRA_FIELDS;
      }
    }
    if (lead.funnelType === "webinar" && !lead.optInResource) {
      lead.optInResource = "License Model, Live";
    }
  });
  // Hand six leads to new sources Raff asked for.
  const dmSetterIdx = [48, 49];
  dmSetterIdx.forEach((i) => {
    const lead = leads[i];
    if (!lead) return;
    lead.source = "dmSetter";
    lead.funnelType = "dmSetter";
    lead.channel = "organic";
    lead.sourceDetail = "DM Setter";
    lead.optInResource = "DM reply · booking intent";
  });
  const liXIdx = [50, 51];
  liXIdx.forEach((i, k) => {
    const lead = leads[i];
    if (!lead) return;
    lead.source = k === 0 ? "linkedin" : "twitter";
    lead.channel = "organic";
    lead.sourceDetail = k === 0 ? "LinkedIn Organic" : "X Organic";
    lead.optInResource = k === 0 ? "LinkedIn DM thread" : "X DM thread";
  });
  const ytOrganicIdx = [52, 53];
  ytOrganicIdx.forEach((i) => {
    const lead = leads[i];
    if (!lead) return;
    lead.source = "youtube";
    lead.channel = "organic";
    lead.sourceDetail = "YouTube Organic";
  });
  const igOrganicIdx = [54, 55];
  igOrganicIdx.forEach((i) => {
    const lead = leads[i];
    if (!lead) return;
    lead.source = "instagram";
    lead.channel = "organic";
    lead.sourceDetail = "Instagram Organic";
  });

  // Dec 2026 (Raff): force a curated set of leads to show the canonical
  // Source + Detail pairs Raff called out so every smart list prominently
  // features his flagship examples (FB Ads · 7 FRT Funnel, FB Ads · Typeform
  // Drop-Off, YouTube Organic · Typeform Drop-Off, Webinar Funnel, etc.).
  // The rest of the seed falls through to the deterministic variation in
  // `leadDetail()` so the distribution stays realistic.
  const CANONICAL_DETAIL_OVERRIDES: Record<number, string> = {
    0: "7 FRT Funnel",            // Colin Wright (Qualified hero) · FB Ads · 7 FRT Funnel
    1: "Typeform Drop-Off",       // Speed To Lead · FB Ads · Typeform Drop-Off
    2: "Typeform",                // Speed To Lead · FB Ads · Typeform
    3: "7 FRT Funnel",            // Speed To Lead · FB Ads · 7 FRT Funnel
    4: "VSL Funnel",              // Speed To Lead · FB Ads · VSL Funnel
    5: "Typeform",                // Speed To Lead · FB Ads · Typeform
    11: "Typeform Drop-Off",      // YouTube Organic · Typeform Drop-Off
    22: "Offer Opt-In",           // YouTube Organic · Offer Opt-In
    52: "Typeform Drop-Off",      // YouTube Organic · Typeform Drop-Off (Raff flagship)
    53: "Offer Opt-In",           // YouTube Organic · Offer Opt-In
    54: "Offer Opt-In",           // Instagram Organic · Offer Opt-In
    55: "Resource Opt-In",        // Instagram Organic · Resource Opt-In
    48: "DM Outreach",            // Outbound DM · DM Outreach
    49: "DM Outreach",            // Outbound DM · DM Outreach
    50: "DM Outreach",            // Cold Outbound · DM Outreach (LinkedIn)
    51: "DM Outreach",            // Cold Outbound · DM Outreach (X)
    9: "Client Referral",         // Referral · Client Referral
    36: "Client Referral",        // Referral · Client Referral
    45: "Client Referral",        // Referral · Client Referral
  };
  Object.entries(CANONICAL_DETAIL_OVERRIDES).forEach(([idxStr, detail]) => {
    const lead = leads[Number(idxStr)];
    if (lead) lead.sourceDetail = detail;
  });
  // Seed every lead with a plausible monthly revenue ($5k-$250k), with a
  // deterministic spread driven by the lead's index so the demo values
  // don't shuffle between sessions.
  const REVENUE_BUCKETS = [5_000, 8_000, 12_000, 18_000, 24_000, 32_000, 42_000, 55_000, 70_000, 90_000, 120_000, 150_000, 180_000, 220_000, 250_000];
  leads.forEach((lead, i) => {
    if (typeof lead.monthlyRevenue === "number" && lead.monthlyRevenue > 0) return;
    lead.monthlyRevenue = REVENUE_BUCKETS[(i * 7) % REVENUE_BUCKETS.length]!;
  });

  const leadById = new Map(leads.map((l) => [l.id, l]));
  const primaryContact = (leadId: string) => contacts.find((c) => c.leadId === leadId)!;

  function placed(leadId: string) {
    return tally.get(leadId) ?? 0;
  }

  function pushAct(partial: Omit<Activity, "id">, force = false): boolean {
    const lead = leadById.get(partial.leadId);
    if (!lead) return false;
    if (!force) {
      if (placed(partial.leadId) >= 15) return false;
      if (new Date(partial.at).getTime() + 1500 < new Date(lead.createdAt).getTime()) return false;
      const idx = leads.indexOf(lead);
      if (neglected.has(idx) && clock.getTime() - new Date(partial.at).getTime() < 6 * 86400000) return false;
    }
    activities.push({ ...partial, id: id(++nAct, "act") });
    tally.set(partial.leadId, placed(partial.leadId) + 1);
    return true;
  }

  const used = new Set<string>();

  function addOpp(
    lead: Lead,
    spec: {
      status: OppStatus;
      confidence: number;
      value: number;
      setOffset: number;
      setHour: number;
      setMinute?: number;
      demoOffset: number;
      demoHour: number;
      demoMinute?: number;
      note?: string;
    },
  ) {
    const contact = primaryContact(lead.id);
    const setAt = stamp(spec.setOffset, spec.setHour, spec.setMinute ?? 10);
    const demoAt = stamp(spec.demoOffset, spec.demoHour, spec.demoMinute ?? 0);
    opportunities.push({
      id: id(++nOpp, "opp"),
      leadId: lead.id,
      contactId: contact.id,
      status: spec.status,
      confidence: spec.confidence,
      value: spec.value,
      note: spec.note ?? "",
      setAt,
      demoAt,
    });
    used.add(lead.id);
    if ((spec.status === "Demo Booked" || spec.status === "Demo Completed" || spec.status === "Won") && lead.status === "Potential") {
      lead.status = "Qualified";
    }
  }

  function stamp(offset: number, hour: number, minute: number): string {
    if (offset > 0 || offset < 0) return atOffset(clock, offset, hour, minute);
    if (hour < nowParts.hour || (hour === nowParts.hour && minute < nowParts.minute)) {
      return atOffset(clock, 0, hour, minute);
    }
    return new Date(clock.getTime() - 30 * 60_000).toISOString();
  }

  function take(pred: (lead: Lead, index: number) => boolean): Lead | undefined {
    const index = leads.findIndex((lead, i) => !used.has(lead.id) && pred(lead, i));
    if (index < 0) return undefined;
    const lead = leads[index]!;
    used.add(lead.id);
    return lead;
  }

  function takePool(setter: string): Lead | undefined {
    return take((lead, i) => {
      if (lead.setter !== setter) return false;
      if (i >= 1 && i <= 5) return false;
      if (i >= 12 && i <= 17) return false;
      if (neglected.has(i) || (i >= 33 && i <= 37)) return false;
      if (lead.status === "Bad Fit") return false;
      return true;
    });
  }

  addOpp(gaurav, {
    status: "Demo Completed",
    confidence: 50,
    value: 18000,
    setOffset: 16,
    setHour: 10,
    demoOffset: 12,
    demoHour: 11,
    note: "",
  });

  [28, 29, 30, 31, 32].forEach((idx, n) => {
    addOpp(leads[idx]!, {
      status: n < 3 ? "Demo Booked" : "Demo Completed",
      confidence: 40 + n * 5,
      value: 18000,
      setOffset: 22,
      setHour: 10,
      demoOffset: 14,
      demoHour: 11,
      note: n === 4 ? "Demo ran. No one has touched it since." : "",
    });
  });

  [33, 34, 35, 36, 37].forEach((idx, n) => {
    addOpp(leads[idx]!, {
      status: "Lost",
      confidence: 15,
      value: 12000,
      setOffset: 24,
      setHour: 11,
      demoOffset: 18,
      demoHour: 15,
      note: "",
    });
    void n;
  });

  const jamesShow = takePool("James Boon");
  if (jamesShow) {
    addOpp(jamesShow, {
      status: "Demo Completed",
      confidence: 65,
      value: 24000,
      setOffset: 0,
      setHour: 8,
      setMinute: 20,
      demoOffset: 0,
      demoHour: 9,
      demoMinute: 0,
    });
  }
  const jamesBooked = takePool("James Boon");
  if (jamesBooked) {
    addOpp(jamesBooked, {
      status: "Demo Booked",
      confidence: 45,
      value: 24000,
      setOffset: 0,
      setHour: 10,
      setMinute: 15,
      demoOffset: -2,
      demoHour: 15,
    });
  }
  const natalieShow = takePool("Natalie Borovska");
  if (natalieShow) {
    addOpp(natalieShow, {
      status: "Demo Completed",
      confidence: 60,
      value: 18000,
      setOffset: 5,
      setHour: 11,
      demoOffset: 0,
      demoHour: 9,
      demoMinute: 30,
    });
  }
  const natalieBooked = takePool("Natalie Borovska");
  if (natalieBooked) {
    addOpp(natalieBooked, {
      status: "Demo Booked",
      confidence: 50,
      value: 24000,
      setOffset: 0,
      setHour: 9,
      setMinute: 40,
      demoOffset: -1,
      demoHour: 14,
    });
  }
  const hamzaShow = takePool("Hamza");
  if (hamzaShow) {
    addOpp(hamzaShow, {
      status: "Demo Completed",
      confidence: 70,
      value: 36000,
      setOffset: 0,
      setHour: 8,
      setMinute: 40,
      demoOffset: 0,
      demoHour: 9,
      demoMinute: 10,
    });
  }
  const juniorMiss = takePool("Junior Samuels");
  if (juniorMiss) {
    addOpp(juniorMiss, {
      status: "No Show",
      confidence: 30,
      value: 18000,
      setOffset: 6,
      setHour: 10,
      demoOffset: 0,
      demoHour: 9,
    });
  }

  const extras: { setter: string; status: OppStatus; setOffset: number; demoOffset: number; confidence: number; value: number }[] = [
    { setter: "James Boon", status: "No Show", setOffset: 9, demoOffset: 3, confidence: 25, value: 12000 },
    { setter: "Natalie Borovska", status: "No Show", setOffset: 12, demoOffset: 8, confidence: 20, value: 18000 },
    { setter: "Hamza", status: "No Show", setOffset: 16, demoOffset: 11, confidence: 30, value: 24000 },
    { setter: "David Pedzai", status: "Cancelled", setOffset: 8, demoOffset: 4, confidence: 20, value: 12000 },
    { setter: "Junior Samuels", status: "Cancelled", setOffset: 14, demoOffset: 9, confidence: 15, value: 18000 },
    { setter: "James Boon", status: "Won", setOffset: 20, demoOffset: 10, confidence: 90, value: 48000 },
    { setter: "Natalie Borovska", status: "Won", setOffset: 28, demoOffset: 20, confidence: 85, value: 36000 },
    { setter: "Hamza", status: "Won", setOffset: 11, demoOffset: 6, confidence: 90, value: 42000 },
    { setter: "David Pedzai", status: "Demo Booked", setOffset: 3, demoOffset: -3, confidence: 35, value: 18000 },
    { setter: "Junior Samuels", status: "Demo Booked", setOffset: 2, demoOffset: -4, confidence: 40, value: 24000 },
    { setter: "David Pedzai", status: "Demo Completed", setOffset: 13, demoOffset: 7, confidence: 55, value: 18000 },
    { setter: "Junior Samuels", status: "Demo Completed", setOffset: 19, demoOffset: 15, confidence: 60, value: 24000 },
    { setter: "Hamza", status: "Demo Completed", setOffset: 1, demoOffset: 1, confidence: 50, value: 18000 },
    { setter: "James Boon", status: "No Show", setOffset: 1, demoOffset: 1, confidence: 20, value: 12000 },
  ];
  for (const extra of extras) {
    const lead = takePool(extra.setter);
    if (!lead) continue;
    addOpp(lead, {
      status: extra.status,
      confidence: extra.confidence,
      value: extra.value,
      setOffset: extra.setOffset,
      setHour: 11,
      demoOffset: extra.demoOffset,
      demoHour: extra.demoOffset < 0 ? 15 : 10,
    });
  }

  const pools = new Map<string, Lead[]>();
  for (const setter of SETTERS) pools.set(setter, []);
  leads.forEach((lead, i) => {
    if (i === 0 || neglected.has(i)) return;
    if (!primaryContact(lead.id).phone) return;
    pools.get(lead.setter)?.push(lead);
  });
  const cursor: Record<string, number> = {};

  function hoursFor(setter: SetterName, offset: number): number[] {
    const plan = PROFILE[setter].hours;
    if (offset !== 0) return plan;
    const past = plan.filter((h) => h < nowParts.hour);
    if (past.length) return past;
    if (nowParts.hour > 0) return [nowParts.hour - 1];
    return [0];
  }

  function nextLead(setter: string, at: string): Lead | undefined {
    const pool = pools.get(setter) ?? [];
    if (!pool.length) return undefined;
    const start = cursor[setter] ?? 0;
    for (let k = 0; k < pool.length; k++) {
      const lead = pool[(start + k) % pool.length]!;
      if (placed(lead.id) >= 15) continue;
      if (new Date(at).getTime() + 1500 < new Date(lead.createdAt).getTime()) continue;
      cursor[setter] = (start + k + 1) % pool.length;
      return lead;
    }
    return undefined;
  }

  function dialMinute(hour: number): number | null {
    let max = 49;
    if (hour > nowParts.hour) return null;
    if (hour === nowParts.hour) max = Math.min(49, nowParts.minute - 1);
    if (max < 10) return max >= 0 ? max : null;
    return 10 + Math.floor(rand() * (max - 10 + 1));
  }

  const speedLanded = new Set<string>();
  for (const lead of leads) {
    const idx = leads.indexOf(lead);
    if (!speedIdx.has(idx) || !isSetter(lead.setter)) continue;
    const profile = PROFILE[lead.setter];
    lead.createdAt = atOffset(clock, 0, 6, 0);
    const hour = hoursFor(lead.setter, 0)[0] ?? 9;
    const at = stamp(0, hour, 2);
    const ok = pushAct({
      leadId: lead.id,
      contactId: primaryContact(lead.id).id,
      kind: "call",
      at,
      user: lead.setter,
      direction: "outbound",
      outcome: "attempted",
      durationSec: 0,
    });
    if (ok) {
      lead.createdAt = new Date(new Date(at).getTime() - profile.speedMin * 60_000).toISOString();
      speedLanded.add(lead.setter);
    }
  }

  for (let offset = 0; offset <= 48; offset++) {
    const weight = dayWeight(offset, clock);
    if (!weight) continue;
    for (const setter of SETTERS) {
      const profile = PROFILE[setter];
      let n = Math.round(profile.dials * weight);
      if (offset === 0 && speedLanded.has(setter)) n = Math.max(0, n - 1);
      const hours = hoursFor(setter, offset);
      for (let k = 0; k < n; k++) {
        const hour = hours[k % hours.length] ?? hours[0] ?? 9;
        const minute = offset === 0 ? dialMinute(hour) : 5 + Math.floor(rand() * 45);
        if (minute == null) continue;
        const at = atOffset(clock, offset, hour, minute);
        if (new Date(at).getTime() > clock.getTime()) continue;
        const lead = nextLead(setter, at);
        if (!lead) continue;
        const roll = rand();
        let outcome: Activity["outcome"] = "attempted";
        let durationSec = 0;
        if (roll < profile.connectRate) {
          outcome = "answered";
          if (rand() < profile.convoRate) {
            durationSec = pick(rand, [150, 210, 300, 420, 540, 720]);
          } else {
            durationSec = 3 + Math.floor(rand() * 50);
          }
        } else if (rand() < 0.22) {
          outcome = "voicemail";
          durationSec = 12 + Math.floor(rand() * 20);
        }
        pushAct({
          leadId: lead.id,
          contactId: primaryContact(lead.id).id,
          kind: "call",
          at,
          user: setter,
          direction: "outbound",
          outcome,
          durationSec,
        });
      }
    }
  }

  function fillerWhen(lead: Lead, isNeglected: boolean): string | null {
    const created = partsET(new Date(lead.createdAt));
    const createdKey = `${created.y}-${String(created.m).padStart(2, "0")}-${String(created.d).padStart(2, "0")}`;
    const age = Math.max(0, diffCivil(createdKey, anchorToday(clock)));
    const minOff = isNeglected ? 8 : 0;
    if (age < minOff) return null;
    const offset = minOff + Math.floor(rand() * (age - minOff + 1));
    let hour = 9 + Math.floor(rand() * 6);
    let minute = 5 + Math.floor(rand() * 40);
    if (offset === 0) {
      hour = Math.min(hour, Math.max(0, nowParts.hour - 1));
      if (nowParts.hour === 0) return null;
      minute = Math.min(minute, 40);
    }
    const at = atOffset(clock, offset, hour, minute);
    if (new Date(at).getTime() < new Date(lead.createdAt).getTime()) return null;
    if (new Date(at).getTime() > clock.getTime()) return null;
    return at;
  }

  for (const lead of leads) {
    if (lead.id === gaurav.id) continue;
    const idx = leads.indexOf(lead);
    const isNeglected = neglected.has(idx);
    const target = 5 + Math.floor(rand() * 8);
    let guard = 0;
    while (placed(lead.id) < Math.min(14, target) && guard < 30) {
      guard += 1;
      const at = fillerWhen(lead, isNeglected);
      if (!at) break;
      const contact = primaryContact(lead.id);
      const roll = rand();
      const user = rand() < 0.65 ? lead.setter : lead.closer;
      if (!contact.phone || roll < 0.46) {
        const mail = pick(rand, EMAILS);
        const inbound = rand() < 0.14;
        pushAct({
          leadId: lead.id,
          contactId: contact.id,
          kind: "email",
          at,
          user: inbound ? lead.name : user,
          direction: inbound ? "inbound" : "outbound",
          subject: mail.subject,
          preview: mail.preview.replaceAll("{first}", firstName(lead.name)),
          body: mail.preview.replaceAll("{first}", firstName(lead.name)),
        });
      } else if (roll < 0.75) {
        const inbound = rand() < 0.18;
        const text = pick(rand, SMS_OUT)
          .replaceAll("{first}", firstName(lead.name))
          .replaceAll("{user}", firstName(user));
        pushAct({
          leadId: lead.id,
          contactId: contact.id,
          kind: "sms",
          at,
          user: inbound ? lead.name : user,
          direction: inbound ? "inbound" : "outbound",
          body: inbound ? `Got it — I'll look this afternoon. — ${firstName(lead.name)}` : text,
        });
      } else {
        pushAct({
          leadId: lead.id,
          contactId: contact.id,
          kind: "note",
          at,
          user: lead.setter,
          body: pick(rand, NOTES),
        });
      }
    }
    let fallback = 0;
    while (placed(lead.id) < 5 && fallback < 8) {
      fallback += 1;
      const base = new Date(lead.createdAt).getTime();
      let atMs = base + fallback * 6 * 3600_000;
      if (isNeglected) atMs = Math.min(base + (fallback + 1) * 86400000, clock.getTime() - 8 * 86400000);
      if (atMs < base) atMs = base + 3600_000;
      if (atMs > clock.getTime()) atMs = clock.getTime() - 5 * 60_000;
      pushAct(
        {
          leadId: lead.id,
          contactId: primaryContact(lead.id).id,
          kind: "note",
          at: new Date(atMs).toISOString(),
          user: lead.setter,
          body: pick(rand, NOTES),
        },
        true,
      );
    }
  }

  const gauravContact = primaryContact(gaurav.id);
  const curated: Omit<Activity, "id">[] = [
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "sms",
      at: new Date(clock.getTime() - 60_000).toISOString(),
      user: "Orlando Ncube",
      direction: "outbound",
      body: "Hey Gaurav, it's Orlando from License & Scale. Really glad we got to talk. We've got an install window open this month while you're keen. Happy to help you get started.",
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "email",
      at: atOffset(clock, 4, 9, 12),
      user: "Orlando Ncube",
      direction: "outbound",
      subject: "Tomorrow at 2pm ET: the operator scorecard, live",
      preview: "Hey Gaurav, tomorrow, 2pm Eastern. We'll walk the scorecard we use in the first week of an install.",
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "email",
      at: atOffset(clock, 6, 15, 4),
      user: "Orlando Ncube",
      direction: "outbound",
      subject: "The install that took 47 teams off custom chaos",
      preview: "Hey Gaurav, quick note. The same offer structure, walked through with the numbers.",
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "call",
      at: atOffset(clock, 9, 11, 18),
      user: "David Pedzai",
      direction: "outbound",
      outcome: "attempted",
      durationSec: 0,
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "note",
      at: atOffset(clock, 11, 16, 5),
      user: "David Pedzai",
      body: "Wants the BizOps offer on a license, not a custom build. He'll decide with his ops lead after the demo.",
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "meeting",
      at: atOffset(clock, 13, 14, 0),
      user: "Orlando Ncube",
      title: "Demo recap",
      durationSec: 2700,
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "call",
      at: atOffset(clock, 15, 10, 6),
      user: "David Pedzai",
      direction: "outbound",
      outcome: "answered",
      durationSec: 3,
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "email",
      at: atOffset(clock, 20, 8, 40),
      user: "Orlando Ncube",
      direction: "outbound",
      subject: "One hour. Last call.",
      preview: "Hey Gaurav, in three hours I'm going live. One hour on the license model.",
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "email",
      at: atOffset(clock, 26, 13, 10),
      user: "Orlando Ncube",
      direction: "outbound",
      subject: "Tomorrow at 4pm ET: the quiet license model, live",
      preview: "Hey Gaurav, tomorrow, 4pm Eastern. How the desk runs once the offer is installed.",
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "email",
      at: atOffset(clock, 32, 9, 22),
      user: "Orlando Ncube",
      direction: "outbound",
      subject: "The license desk that did $1M in a quarter",
      preview: "Hey Gaurav, quick question. How long have you been stitching this together by hand?",
    },
    {
      leadId: gaurav.id,
      contactId: gauravContact.id,
      kind: "task",
      at: atOffset(clock, 38, 17, 0),
      user: "Orlando Ncube",
      title: "Follow Up",
    },
  ];
  for (const item of curated) pushAct(item, true);

  let unread = 0;
  for (const lead of leads) {
    if (unread >= 14) break;
    if (lead.id === gaurav.id) continue;
    const idx = leads.indexOf(lead);
    if (neglected.has(idx) || speedIdx.has(idx)) continue;
    if (!primaryContact(lead.id).phone) continue;
    if (placed(lead.id) >= 15) continue;
    const ageHours = (clock.getTime() - new Date(lead.createdAt).getTime()) / 3600_000;
    if (ageHours < 72) continue;
    const at = new Date(clock.getTime() - (25 + unread * 18) * 60_000).toISOString();
    const ok = pushAct({
      leadId: lead.id,
      contactId: primaryContact(lead.id).id,
      kind: "sms",
      at,
      user: lead.name,
      direction: "inbound",
      body: `Yes, send times that work on my side. — ${firstName(lead.name)}`,
    });
    if (ok) unread += 1;
  }

  const meetingTitles = ["Install consult", "Demo", "Pricing review", "Partner intro"];
  let meetings = 0;
  for (const lead of leads) {
    if (meetings >= 4) break;
    const idx = leads.indexOf(lead);
    if (neglected.has(idx) || lead.id === gaurav.id) continue;
    if (placed(lead.id) >= 15) continue;
    const ageHours = (clock.getTime() - new Date(lead.createdAt).getTime()) / 3600_000;
    if (ageHours < 48) continue;
    const ok = pushAct({
      leadId: lead.id,
      contactId: primaryContact(lead.id).id,
      kind: "meeting",
      at: atOffset(clock, -(meetings + 1), 14, 0),
      user: lead.closer,
      title: meetingTitles[meetings]!,
      durationSec: 1800,
    });
    if (ok) meetings += 1;
  }

  let openTasks = 0;
  for (const lead of leads) {
    if (openTasks >= 8) break;
    const idx = leads.indexOf(lead);
    if (neglected.has(idx) || !primaryContact(lead.id).phone) continue;
    if (lead.status !== "Potential" && lead.status !== "Qualified") continue;
    tasks.push({
      id: id(++nTask, "task"),
      leadId: lead.id,
      text: TASKS[openTasks % TASKS.length]!,
      dueAt: atOffset(clock, openTasks < 5 ? 0 : -1, 17, 0),
      completed: false,
      assignee: openTasks % 4 === 0 ? CURRENT_USER : lead.setter,
    });
    openTasks += 1;
  }

  let closed = 0;
  for (const lead of leads) {
    if (closed >= 6) break;
    if (lead.id === gaurav.id || placed(lead.id) >= 15) continue;
    const idx = leads.indexOf(lead);
    if (neglected.has(idx)) continue;
    const ok = pushAct({
      leadId: lead.id,
      contactId: primaryContact(lead.id).id,
      kind: "task",
      at: atOffset(clock, 3 + closed, 16, 10),
      user: lead.owner === CURRENT_USER ? CURRENT_USER : lead.setter,
      title: "Follow up",
    });
    if (ok) closed += 1;
  }

  let raff = 0;
  for (const lead of leads) {
    if (lead.id === gaurav.id) {
      lead.owner = "Orlando Ncube";
      continue;
    }
    lead.owner = lead.status === "Potential" ? lead.setter : lead.closer;
  }
  for (const lead of leads) {
    if (raff >= 4) break;
    if (lead.id === gaurav.id) continue;
    if (lead.status !== "Qualified") continue;
    lead.owner = CURRENT_USER;
    raff += 1;
  }

  // Tag every call activity with outbound vs triage based on how fresh the lead was at dial time.
  const leadCreatedAt = new Map(leads.map((l) => [l.id, new Date(l.createdAt).getTime()]));
  for (const activity of activities) {
    if (activity.kind !== "call") continue;
    const createdMs = leadCreatedAt.get(activity.leadId) ?? 0;
    const ageHours = (new Date(activity.at).getTime() - createdMs) / 3600_000;
    activity.mode = ageHours <= 48 ? "triage" : "outbound";
  }

  // --- Setter planning doc seed ---
  const nowMs = clock.getTime();

  // Nurture / Callback tags for My Callback/Nurture (fresh) and Shared Nurture (older than 7 days).
  const freshRaff = leads.filter((l) => l.owner === CURRENT_USER).slice(0, 3);
  freshRaff.forEach((l, i) => {
    l.nurtureTaggedAt = new Date(nowMs - (2 + i * 2) * 24 * 3600_000).toISOString();
  });
  const sharedOld = leads.filter((l) => !freshRaff.includes(l) && l.status !== "Bad Fit" && l.status !== "Unqualified").slice(0, 4);
  sharedOld.forEach((l, i) => {
    l.nurtureTaggedAt = new Date(nowMs - (10 + i * 4) * 24 * 3600_000).toISOString();
  });

  // Webinar leads: direct bookings, no bookings, opt-in/no-show mix.
  const webinarPool = leads.filter(
    (l) => !freshRaff.includes(l) && !sharedOld.includes(l) && !used.has(l.id) && l.status !== "Bad Fit",
  );
  const webinarDirect = webinarPool.slice(0, 3);
  const webinarNB = webinarPool.slice(3, 8);
  const webinarOptNS = webinarPool.slice(8, 12);
  [...webinarDirect, ...webinarNB, ...webinarOptNS].forEach((l) => {
    l.isWebinar = true;
    l.funnelType = "webinar";
    // Dec 2026 (Raff): stamp webinar leads as Facebook Ads so the Webinar
    // smart lists prominently show `Facebook Ads · Webinar Funnel`, Raff's
    // flagship pairing. (A few in the seed were previously `organic`.)
    if (l.source === "organic") {
      l.source = "facebook";
      l.channel = "paid";
    }
  });
  webinarDirect.forEach((lead, i) => {
    const contact = primaryContact(lead.id);
    opportunities.push({
      id: id(++nOpp, "opp"),
      leadId: lead.id,
      contactId: contact.id,
      status: "Demo Booked",
      confidence: 40,
      value: 24000,
      note: "Direct booking from the webinar replay page.",
      setAt: new Date(nowMs - (3 + i) * 3600_000).toISOString(),
      demoAt: atOffset(clock, -(i + 1), 11 + i, 0),
      confirmed: true,
      bookedVia: "direct",
    });
  });
  webinarOptNS.forEach((lead, i) => {
    if (i % 2 === 0) {
      const contact = primaryContact(lead.id);
      opportunities.push({
        id: id(++nOpp, "opp"),
        leadId: lead.id,
        contactId: contact.id,
        status: "No Show",
        confidence: 15,
        value: 18000,
        note: "Opted in via webinar; no-showed the demo.",
        setAt: new Date(nowMs - (24 + i) * 3600_000).toISOString(),
        demoAt: new Date(nowMs - 6 * 3600_000).toISOString(),
        confirmed: true,
        bookedVia: "setter",
      });
    }
  });

  // Rescheduled opps so NS/CA/RS has rows for every letter.
  const rescheduleTargets = leads.filter((l) => leadOpps(l.id).length === 0).slice(0, 2);
  rescheduleTargets.forEach((lead, i) => {
    const contact = primaryContact(lead.id);
    opportunities.push({
      id: id(++nOpp, "opp"),
      leadId: lead.id,
      contactId: contact.id,
      status: "Rescheduled",
      confidence: 25,
      value: 18000,
      note: "Prospect asked to move the call.",
      setAt: new Date(nowMs - (5 + i) * 3600_000).toISOString(),
      demoAt: atOffset(clock, -(i + 1), 13, 0),
      confirmed: true,
      bookedVia: "setter",
    });
  });

  // Direct Bookings (No Triage): find leads with NO call activity, strip any existing opps,
  // then add a direct booking so these show up on this list.
  const noCallLeads = leads.filter(
    (l) => !activities.some((a) => a.leadId === l.id && a.kind === "call") && !freshRaff.includes(l) && !sharedOld.includes(l),
  );
  const directNoTriageCandidates = noCallLeads.slice(0, 3);
  directNoTriageCandidates.forEach((lead, i) => {
    // Clear any existing opps so the match stays clean and it's unambiguously direct-no-triage.
    for (let idx = opportunities.length - 1; idx >= 0; idx--) {
      if (opportunities[idx]!.leadId === lead.id) opportunities.splice(idx, 1);
    }
    const contact = primaryContact(lead.id);
    opportunities.push({
      id: id(++nOpp, "opp"),
      leadId: lead.id,
      contactId: contact.id,
      status: "Demo Booked",
      confidence: 30,
      value: 18000,
      note: "Direct booking — no setter triage yet.",
      setAt: new Date(nowMs - (6 + i) * 3600_000).toISOString(),
      demoAt: atOffset(clock, -(i + 1), 10, 0),
      confirmed: true,
      bookedVia: "direct",
    });
  });

  // Make Raff own a handful of leads as setter so Today's Sets / My Future Sets have rows.
  const raffLeads = leads.filter((l) => !directNoTriageCandidates.includes(l) && !freshRaff.includes(l)).slice(0, 6);

  // Today's Sets demo mix: spread across confirmed/unconfirmed, direct/triage,
  // multiple sources (Facebook Ads, Instagram Organic, YouTube, Webinar,
  // Referral, Google Ads). Order mirrors the "Time (EST)" column (asc).
  const todaysSetsMix: Array<{
    hour: number;
    minute: number;
    confirmed: boolean;
    bookedVia: Opportunity["bookedVia"];
    source: Source;
    channel: "paid" | "organic";
    sourceDetail?: string;
    funnelType?: FunnelType;
    closer: string;
  }> = [
    { hour: 10, minute: 0, confirmed: false, bookedVia: "direct", source: "facebook", channel: "paid", sourceDetail: "Facebook Ads", closer: CLOSERS[0]! },
    { hour: 11, minute: 30, confirmed: true, bookedVia: "direct", source: "referral", channel: "organic", sourceDetail: "Referral", closer: CLOSERS[1] ?? CLOSERS[0]! },
    { hour: 13, minute: 30, confirmed: true, bookedVia: "setter", source: "instagram", channel: "organic", sourceDetail: "Instagram Organic", closer: CLOSERS[2] ?? CLOSERS[0]! },
    { hour: 15, minute: 0, confirmed: false, bookedVia: "direct", source: "organic", channel: "organic", sourceDetail: "Webinar", funnelType: "webinar", closer: CLOSERS[0]! },
    { hour: 16, minute: 30, confirmed: true, bookedVia: "setter", source: "youtube", channel: "paid", sourceDetail: "YouTube", closer: CLOSERS[1] ?? CLOSERS[0]! },
    { hour: 17, minute: 0, confirmed: false, bookedVia: "setter", source: "organic", channel: "paid", sourceDetail: "Google Ads", closer: CLOSERS[2] ?? CLOSERS[0]! },
  ];

  raffLeads.forEach((lead, i) => {
    lead.setter = CURRENT_USER;
    if (lead.status === "Potential") lead.owner = CURRENT_USER;
    const mix = todaysSetsMix[i];
    if (mix) {
      lead.source = mix.source;
      lead.channel = mix.channel;
      lead.sourceDetail = mix.sourceDetail;
      if (mix.funnelType) lead.funnelType = mix.funnelType;
      lead.closer = mix.closer;
    }
    const contact = primaryContact(lead.id);
    // Set today → Today's Sets. Future demo → My Future Sets.
    const demoAtISO = mix
      ? atOffset(clock, 0, mix.hour, mix.minute)
      : atOffset(clock, -(i + 1), 15, 30);
    opportunities.push({
      id: id(++nOpp, "opp"),
      leadId: lead.id,
      contactId: contact.id,
      status: "Demo Booked",
      confidence: 40,
      value: 22000,
      note: "Set by Raff today, demo scheduled.",
      // Set very recently (seconds ago) so this opp wins primary/today's-set
      // selection over any legacy opp for the same lead.
      setAt: new Date(nowMs - i * 1000).toISOString(),
      demoAt: demoAtISO,
      confirmed: mix ? mix.confirmed : true,
      bookedVia: mix ? mix.bookedVia : "setter",
    });
    // Add a non-dispositioned triage call so My Non-Dispositioned populates for Raff.
    if (i < 3) {
      activities.push({
        id: id(++nAct, "act"),
        leadId: lead.id,
        contactId: contact.id,
        kind: "call",
        at: new Date(nowMs - (10 + i * 20) * 60_000).toISOString(),
        user: CURRENT_USER,
        direction: "outbound",
        outcome: "attempted",
        durationSec: 0,
        mode: "triage",
      });
    }
  });

  // 17 Dec Push 1: guarantee the first two Raff-owned leads (Priya Shah is
  // one of them) each carry a live mix of opened + unopened email AND SMS,
  // plus Close-style notes on an answered triage call and a recent meeting
  // so the Activity rollup has something real to show.
  freshRaff.slice(0, 2).forEach((lead, k) => {
    const contact = primaryContact(lead.id);
    // Push the enrichment back a couple of days so Priya & friends can still
    // be dialled today without hitting the 3-per-day cap.
    const base = nowMs - (2 + k) * 24 * 3600_000;
    const setters = ["Natalie Borovska", "James Boon", "Junior Samuels", "David Pedzai"];
    const realCaller = setters[k] ?? CURRENT_USER;
    const first = firstName(lead.name);
    activities.push(
      {
        id: id(++nAct, "act"),
        leadId: lead.id,
        contactId: contact.id,
        kind: "email",
        at: new Date(base - 4 * 3600_000).toISOString(),
        user: CURRENT_USER,
        direction: "outbound",
        subject: "Operator scorecard · what to prep",
        preview: `Hey ${first}, three things to glance at before the triage call so we can cut to the real numbers.`,
        body: `Hey ${first}, three things to glance at before the triage call so we can cut to the real numbers.`,
        signal: "email-open",
        syncedFrom: "gmail",
      },
      {
        id: id(++nAct, "act"),
        leadId: lead.id,
        contactId: contact.id,
        kind: "email",
        at: new Date(base - 90 * 60_000).toISOString(),
        user: CURRENT_USER,
        direction: "outbound",
        subject: "Follow-up · pricing walkthrough",
        preview: `Hey ${first}, sent over the pricing breakdown we talked about — let me know if the bands look right.`,
        body: `Hey ${first}, sent over the pricing breakdown we talked about — let me know if the bands look right.`,
        syncedFrom: "gmail",
      },
      {
        id: id(++nAct, "act"),
        leadId: lead.id,
        contactId: contact.id,
        kind: "sms",
        at: new Date(base - 55 * 60_000).toISOString(),
        user: CURRENT_USER,
        direction: "outbound",
        body: `Hey ${first}, confirming our triage call. Text back 1 if that still works.`,
        signal: "email-open",
      },
      {
        id: id(++nAct, "act"),
        leadId: lead.id,
        contactId: contact.id,
        kind: "sms",
        at: new Date(base - 45 * 60_000).toISOString(),
        user: CURRENT_USER,
        direction: "outbound",
        body: `Also: looping ${realCaller} in — he'll walk the operator scorecard with you.`,
      },
      {
        id: id(++nAct, "act"),
        leadId: lead.id,
        contactId: contact.id,
        kind: "sms",
        at: new Date(base - 32 * 60_000).toISOString(),
        user: lead.name,
        direction: "inbound",
        body: "Yes 11am works. Already pulled last month's numbers.",
      },
      {
        id: id(++nAct, "act"),
        leadId: lead.id,
        contactId: contact.id,
        kind: "call",
        at: new Date(base - 25 * 60_000).toISOString(),
        user: realCaller,
        direction: "outbound",
        outcome: "answered",
        durationSec: 540,
        mode: "triage",
        body: `Walked ${first} through the operator scorecard end to end. Pain: two VAs juggling pipeline manually, no single source of truth, revenue stuck at $45k/mo for four months. Agreed to send pricing + schedule the demo with the closer on Thursday. Next step: ${realCaller} to drop pricing in-thread, Raff to open the Book Them In panel.`,
      },
      {
        id: id(++nAct, "act"),
        leadId: lead.id,
        contactId: contact.id,
        kind: "meeting",
        at: new Date(base + 2 * 24 * 3600_000).toISOString(),
        user: realCaller,
        title: "Operator scorecard · live",
        durationSec: 2700,
        body: `${first} confirmed the Thursday demo. Bringing their ops lead. Focus on how the install removes the VA juggling + pricing commitment.`,
      },
    );
  });

  // 7FRT Lifetime program leads (working list + RGA cross-ref).
  const sevenFrtLeads = leads
    .filter((l) => !freshRaff.includes(l) && !sharedOld.includes(l) && !webinarPool.slice(0, 12).includes(l))
    .slice(0, 4);
  sevenFrtLeads.forEach((l) => {
    l.program = "7FRT Lifetime";
  });

  // Signed Clients per closer: 2 per CLOSER, Won opp, program, rgaCallType.
  const signedPool = leads.filter(
    (l) =>
      !sevenFrtLeads.includes(l) &&
      !freshRaff.includes(l) &&
      !sharedOld.includes(l) &&
      !directNoTriageCandidates.includes(l) &&
      !webinarDirect.includes(l) &&
      !webinarNB.includes(l) &&
      !webinarOptNS.includes(l) &&
      !rescheduleTargets.includes(l),
  );
  const programCycle: ProgramName[] = ["Launch & Land", "License & Scale", "BizOps Install"];
  const rgaCycle: RgaCallType[] = ["Implementation", "Upsell", "Referral check-in"];
  let signedIdx = 0;
  CLOSERS.forEach((closerName, cIdx) => {
    for (let k = 0; k < 2; k++) {
      const lead = signedPool[signedIdx++];
      if (!lead) return;
      lead.closer = closerName;
      lead.owner = closerName;
      lead.status = "Qualified";
      lead.program = programCycle[(cIdx * 2 + k) % programCycle.length]!;
      lead.rgaCallType = rgaCycle[(cIdx + k) % rgaCycle.length]!;
      const contact = primaryContact(lead.id);
      opportunities.push({
        id: id(++nOpp, "opp"),
        leadId: lead.id,
        contactId: contact.id,
        status: "Won",
        confidence: 100,
        value: 36000,
        note: `${lead.program} · signed ${k === 0 ? "last month" : "this quarter"}`,
        setAt: new Date(nowMs - (30 + signedIdx * 2) * 24 * 3600_000).toISOString(),
        demoAt: new Date(nowMs - (28 + signedIdx * 2) * 24 * 3600_000).toISOString(),
        confirmed: true,
        bookedVia: "setter",
      });
    }
  });

  // Email-open signals for Text/Email Opened (lightweight activity entries with signal="email-open").
  const openedPool = leads.filter((l) => !sevenFrtLeads.includes(l)).slice(14, 22);
  openedPool.forEach((lead, i) => {
    const contact = primaryContact(lead.id);
    activities.push({
      id: id(++nAct, "act"),
      leadId: lead.id,
      contactId: contact.id,
      kind: "email",
      at: new Date(nowMs - (1 + i) * 3600_000).toISOString(),
      user: lead.owner || CURRENT_USER,
      direction: "outbound",
      subject: "Checking in · 3-step install plan",
      preview: "Just sharing the two-pager we talked about on the demo…",
      signal: "email-open",
      syncedFrom: "gmail",
    });
  });

  // Webinar-registered signals for Revival on >30-day-old leads.
  const revivalPool = leads
    .filter((l) => (nowMs - new Date(l.createdAt).getTime()) / (24 * 3600_000) > 30)
    .slice(0, 6);
  revivalPool.forEach((lead, i) => {
    const contact = primaryContact(lead.id);
    activities.push({
      id: id(++nAct, "act"),
      leadId: lead.id,
      contactId: contact.id,
      kind: i % 2 === 0 ? "email" : "sms",
      at: new Date(nowMs - (i + 1) * 12 * 3600_000).toISOString(),
      user: lead.owner || CURRENT_USER,
      direction: i < 4 ? "inbound" : "outbound",
      body: i < 4 ? "Yes, let's pick this up — ping me tomorrow?" : "Thanks for registering for Thursday's webinar.",
      subject: i < 4 ? "Re: catching up" : "Webinar registration confirmed",
      signal: i < 4 ? undefined : "webinar-registered",
      syncedFrom: i % 2 === 0 ? "gmail" : "twilio",
    });
  });

  function leadOpps(leadId: string): Opportunity[] {
    return opportunities.filter((o) => o.leadId === leadId);
  }

  // --- Setter Summit race: seed TODAY'S bookings per setter so each column mirrors the climbing race. ---
  // Counts match CrmState.summit.counts seeded below. 70% confirmed, 30% unconfirmed per setter.
  const setterPlan: { setter: string; count: number }[] = [
    { setter: "James Boon", count: 6 },
    { setter: "Natalie Borovska", count: 5 },
    { setter: "Junior Samuels", count: 3 },
    { setter: "David Pedzai", count: 4 },
    { setter: "Hamza", count: 7 },
  ];
  // Pool: leads untouched by setter planning / signed / webinar seeding above, to keep columns clean.
  const touched = new Set<string>([
    ...freshRaff.map((l) => l.id),
    ...sharedOld.map((l) => l.id),
    ...directNoTriageCandidates.map((l) => l.id),
    ...raffLeads.map((l) => l.id),
    ...webinarDirect.map((l) => l.id),
    ...webinarNB.map((l) => l.id),
    ...webinarOptNS.map((l) => l.id),
    ...rescheduleTargets.map((l) => l.id),
    ...sevenFrtLeads.map((l) => l.id),
  ]);
  const summitPool = leads.filter((l) => !touched.has(l.id) && l.status !== "Bad Fit" && l.status !== "Unqualified");
  // Spread demo slots across the day so bookings don't collide on one time.
  const hourSlots = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
  let poolCursor = 0;
  setterPlan.forEach((plan, sIdx) => {
    for (let i = 0; i < plan.count; i++) {
      if (poolCursor >= summitPool.length) break;
      const lead = summitPool[poolCursor++]!;
      lead.setter = plan.setter;
      // Rotate closer deterministically so Closer View also has setter-attributed bookings.
      lead.closer = CLOSERS[(sIdx + i) % CLOSERS.length]!;
      const slotIdx = (sIdx * 2 + i) % hourSlots.length;
      const hr = hourSlots[slotIdx]!;
      const min = i % 2 === 0 ? 0 : 30;
      const confirmed = (sIdx + i) % 3 !== 0; // ~2/3 confirmed, 1/3 unconfirmed for a realistic mix
      // Mix booking TYPE across setter × index — every setter gets triaged, outbound and direct bookings today.
      const typeIdx = (sIdx * 2 + i) % 3;
      const via: "setter" | "outbound" | "direct" = typeIdx === 0 ? "setter" : typeIdx === 1 ? "outbound" : "direct";
      const demoAt = atOffset(clock, 0, hr, min);
      const contact = primaryContact(lead.id);
      opportunities.push({
        id: id(++nOpp, "opp"),
        leadId: lead.id,
        contactId: contact.id,
        status: "Demo Booked",
        confidence: confirmed ? 50 : 25,
        value: 18000,
        note: `Set by ${plan.setter.split(" ")[0]} with ${lead.closer!.split(" ")[0]} (${via}).`,
        setAt: new Date(nowMs - (i + 1) * 30 * 60_000).toISOString(),
        demoAt,
        confirmed,
        bookedVia: via,
      });
    }
  });

  // Also spread a handful of extra bookings across THIS WEEK so Week view shows multiple days.
  setterPlan.forEach((plan, sIdx) => {
    for (let d = 1; d <= 4; d++) {
      if (poolCursor >= summitPool.length) break;
      const lead = summitPool[poolCursor++]!;
      lead.setter = plan.setter;
      lead.closer = CLOSERS[(sIdx + d) % CLOSERS.length]!;
      const hr = 9 + ((sIdx + d) % 8);
      const min = d % 2 === 0 ? 0 : 30;
      const confirmed = (sIdx + d) % 2 === 0;
      const typeIdx = (sIdx + d) % 3;
      const via: "setter" | "outbound" | "direct" = typeIdx === 0 ? "setter" : typeIdx === 1 ? "outbound" : "direct";
      const demoAt = atOffset(clock, d, hr, min);
      const contact = primaryContact(lead.id);
      opportunities.push({
        id: id(++nOpp, "opp"),
        leadId: lead.id,
        contactId: contact.id,
        status: "Demo Booked",
        confidence: confirmed ? 45 : 25,
        value: 18000,
        note: `Set by ${plan.setter.split(" ")[0]} with ${lead.closer!.split(" ")[0]} (${via}).`,
        setAt: new Date(nowMs - d * 24 * 3600_000).toISOString(),
        demoAt,
        confirmed,
        bookedVia: via,
      });
    }
  });

  // Default every existing opportunity to "confirmed via setter" so only new direct bookings are unbooked.
  // Preserve explicit confirmed / bookedVia values that the setter-planning seed already set.
  for (const opp of opportunities) {
    if (opp.confirmed === undefined) opp.confirmed = true;
    if (opp.bookedVia === undefined) opp.bookedVia = "setter";
    if (opp.confirmationStatus === undefined) opp.confirmationStatus = opp.confirmed ? "Confirmed" : "Unconfirmed";
  }

  // Seed a richer confirmation-status mix on a handful of today's Demo Booked
  // opps so the Unconfirmed list has Confirmed / Unconfirmed / Reschedule
  // Requested rows visible on first load. (WhatsApp was removed from the
  // allowed confirmation statuses in the Dec 2026 cleanup — the emerald
  // wa.me icon and the WhatsApp Group Created toggle in Book Them In still
  // live on the lead page; they're a separate concern.)
  const confirmationMix: Array<{ status: Opportunity["confirmationStatus"]; via: Opportunity["bookedVia"] }> = [
    { status: "Unconfirmed", via: "direct" },
    { status: "Confirmed", via: "setter" },
    { status: "Reschedule Requested", via: "setter" },
    { status: "Unconfirmed", via: "outbound" },
    { status: "Unconfirmed", via: "dmSetter" },
  ];
  const todaysDemoOpps = opportunities.filter(
    (o) => o.status === "Demo Booked" && sameDayInET(o.demoAt, clock) && o.leadId !== gaurav.id,
  );
  todaysDemoOpps.slice(0, confirmationMix.length).forEach((opp, i) => {
    const { status, via } = confirmationMix[i]!;
    opp.confirmationStatus = status;
    opp.confirmed = status === "Confirmed";
    if (via) opp.bookedVia = via;
  });
  // Seed a handful of unconfirmed direct bookings: one is on the morning of today (fire glow),
  // the others sit further out so the Unbooked calendar isn't empty.
  const directCandidates = leads.filter((l) => !used.has(l.id) && l.status !== "Bad Fit" && l.status !== "Unqualified").slice(0, 4);
  const directSpecs: { offset: number; hour: number; minute: number }[] = [
    { offset: 0, hour: 15, minute: 0 },
    { offset: 0, hour: 16, minute: 30 },
    { offset: -1, hour: 10, minute: 0 },
    { offset: -3, hour: 14, minute: 0 },
  ];
  directCandidates.forEach((lead, idx) => {
    const spec = directSpecs[idx] ?? directSpecs[0]!;
    const contact = primaryContact(lead.id);
    const setAt = new Date(clock.getTime() - (2 + idx) * 3600_000).toISOString();
    const demoAt = atOffset(clock, spec.offset, spec.hour, spec.minute);
    opportunities.push({
      id: id(++nOpp, "opp"),
      leadId: lead.id,
      contactId: contact.id,
      status: "Demo Booked",
      confidence: 35,
      value: 18000,
      note: "Booked directly from the landing page; needs setter confirmation.",
      setAt,
      demoAt,
      confirmed: false,
      bookedVia: "direct",
    });
  });

  // Urgent Dials 3m demo pool: a handful of leads with no call activity whose
  // createdAt sits inside the 3-min window so the list has visible entries on
  // first load. The refresher in Notifications.tsx rotates fresh ones in so it
  // stays populated during the demo.
  const urgentOffsetsSec = [15, 55, 95, 140, 170];
  const urgentPool = leads
    .filter((l) => !activities.some((a) => a.leadId === l.id && a.kind === "call"))
    .slice(-urgentOffsetsSec.length);
  urgentPool.forEach((lead, i) => {
    const offset = urgentOffsetsSec[i] ?? 60;
    lead.createdAt = new Date(clock.getTime() - offset * 1000).toISOString();
  });

  // Force a visible mix of Type pills across the urgent pool: Opt-In Resource,
  // Opt-In Offer, Webinar Direct Booking, FB Ads 7FRT, Organic Lead, + Callback.
  if (urgentPool[0]) {
    urgentPool[0].leadMagnet = true;
    urgentPool[0].funnelType = "resource";
    urgentPool[0].channel = "organic";
    urgentPool[0].source = "organic";
    urgentPool[0].sourceDetail = "Organic Search";
  }
  if (urgentPool[1]) {
    urgentPool[1].leadMagnet = true;
    urgentPool[1].funnelType = "offer";
    urgentPool[1].channel = "paid";
    urgentPool[1].source = "facebook";
    urgentPool[1].sourceDetail = "Meta Ads";
  }
  if (urgentPool[2]) {
    urgentPool[2].isWebinar = true;
    urgentPool[2].funnelType = "webinar";
    urgentPool[2].leadMagnet = false;
    const contact = contacts.find((c) => c.leadId === urgentPool[2]!.id);
    opportunities.push({
      id: id(++nOpp, "opp"),
      leadId: urgentPool[2]!.id,
      contactId: contact?.id ?? "",
      status: "Demo Booked",
      confidence: 40,
      value: 24000,
      note: "Booked through the webinar replay. Needs setter confirmation.",
      setAt: new Date(clock.getTime() - 4 * 60_000).toISOString(),
      demoAt: new Date(clock.getTime() + 90 * 60_000).toISOString(),
      confirmed: false,
      bookedVia: "direct",
    });
  }
  if (urgentPool[3]) {
    urgentPool[3].funnelType = "offer";
    urgentPool[3].channel = "paid";
    urgentPool[3].source = "facebook";
    urgentPool[3].program = "7FRT Lifetime";
    urgentPool[3].leadMagnet = false;
    urgentPool[3].sourceDetail = "Meta Ads";
  }
  if (urgentPool[4]) {
    urgentPool[4].funnelType = "offer";
    urgentPool[4].channel = "organic";
    urgentPool[4].source = "organic";
    urgentPool[4].leadMagnet = false;
    urgentPool[4].sourceDetail = "Organic Search";
  }

  // Seed one callback task due within the 3-min window so the list also shows
  // the callback branch of the match.
  const callbackCandidate = leads.find(
    (l) => !activities.some((a) => a.leadId === l.id && a.kind === "call") && !urgentPool.includes(l),
  );
  if (callbackCandidate) {
    tasks.push({
      id: id(++nTask, "task"),
      leadId: callbackCandidate.id,
      text: `Callback: ${callbackCandidate.name.split(" ")[0]}`,
      dueAt: new Date(clock.getTime() + 110 * 1000).toISOString(),
      completed: false,
      assignee: CURRENT_USER,
    });
  }

  // A short seed of claim notifications so the top-right queue is populated on first load.
  const freshClaimLeads = [...leads]
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    .slice(0, 3);
  const notifications = freshClaimLeads.map<import("../types").Notification>((lead, i) => ({
    id: id(++nAct, "ntf"),
    kind: "new-lead",
    at: new Date(clock.getTime() - (i + 1) * 60_000).toISOString(),
    leadId: lead.id,
    title: `New Lead: ${lead.name}`,
  }));

  // Team Chat was removed from the UI; keep empty placeholders so persisted state still deserialises.
  const conversations: import("../types").Conversation[] = [];
  const chat: import("../types").ChatMessage[] = [];

  const session: SessionState = {
    signedInAs: null,
    email: null,
    sessionStart: null,
    lastDialAt: null,
    cooldowns: {},
    claimQueue: freshClaimLeads.map((l) => l.id),
  };

  return {
    version: CRM_VERSION,
    anchor: anchorToday(clock),
    settings: { firstDialTemplate: DEFAULT_FIRST_DIAL_TEMPLATE },
    leads,
    contacts,
    opportunities,
    tasks,
    activities,
    conversations,
    chat,
    notifications,
    session,
    summit: {
      dailyTarget: 10,
      anchor: anchorToday(clock),
      // Starting mid-race so the climbers are visibly spread across the mountain.
      counts: { "James Boon": 6, "Natalie Borovska": 5, "Junior Samuels": 3, "David Pedzai": 4, Hamza: 7 },
      lastAt: {},
      streak: {},
      log: [],
      // Example dialer hours today per setter (active power-dialing time, in hours).
      // Realistic 15–40 min bursts. Rate = count ÷ this.
      dialerHours: {
        "James Boon": 0.4,
        "Natalie Borovska": 0.3,
        "Junior Samuels": 0.25,
        "David Pedzai": 0.2,
        Hamza: 0.35,
      },
    },
  };
}
