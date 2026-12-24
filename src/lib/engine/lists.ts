/** The engine's lists (plan §2, `crm_engine_lists.list_id`). */

export const LIST_IDS = [
  "urgent",
  "stl",
  "direct",
  "optin",
  "organic7",
  "paid7",
  "organic730",
  "paid730",
  "web_optin",
  "web_direct",
  "nscars",
  "snc14",
  "rga",
  "frt7",
  "nurture",
] as const;
export type ListId = (typeof LIST_IDS)[number];

export type ListFamily = "chain" | "webinar" | "post" | "parallel" | "claim";
/** `flow` for chain and post-booking lists, `webinar` for webinar lists, null for the rest (§2 `group`). */
export type ListGroup = "flow" | "webinar" | null;

export interface ListDef {
  id: ListId;
  name: string;
  family: ListFamily;
  /** False only for Nurture, which the claimant works by hand (§8a.17). */
  dialed: boolean;
}

export const LISTS: Record<ListId, ListDef> = {
  urgent: { id: "urgent", name: "Urgent Dials", family: "chain", dialed: true },
  stl: { id: "stl", name: "Speed To Lead", family: "chain", dialed: true },
  direct: { id: "direct", name: "Direct Bookings (No Triage)", family: "chain", dialed: true },
  optin: { id: "optin", name: "Resource Opt-Ins", family: "chain", dialed: true },
  organic7: { id: "organic7", name: "Organic <7", family: "chain", dialed: true },
  paid7: { id: "paid7", name: "Paid <7", family: "chain", dialed: true },
  organic730: { id: "organic730", name: "Organic 7–30", family: "chain", dialed: true },
  paid730: { id: "paid730", name: "Paid 7–30", family: "chain", dialed: true },
  web_optin: { id: "web_optin", name: "Webinar Opt-In/NS", family: "webinar", dialed: true },
  web_direct: { id: "web_direct", name: "Webinar Direct", family: "webinar", dialed: true },
  nscars: { id: "nscars", name: "NS / CA / RS", family: "post", dialed: true },
  snc14: { id: "snc14", name: "Show No Close 14+", family: "post", dialed: true },
  rga: { id: "rga", name: "RGA Signed Clients", family: "post", dialed: true },
  frt7: { id: "frt7", name: "7FRT Lifetime", family: "parallel", dialed: true },
  nurture: { id: "nurture", name: "Nurture / Callback / WhatsApp", family: "claim", dialed: false },
};

export function groupOf(id: ListId): ListGroup {
  const family = LISTS[id].family;
  if (family === "chain" || family === "post") return "flow";
  if (family === "webinar") return "webinar";
  return null;
}
