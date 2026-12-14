import { createSeed, SETTERS } from "../src/data/seed";
import { buildDashboard } from "../src/lib/metrics";
import { inboxLeads, SMART_VIEWS, leadsInView, unreadCount } from "../src/lib/views";
import { partsET, zonedETISO } from "../src/lib/format";

const now = new Date();
const state = createSeed(now);
const problems: string[] = [];

if (state.leads.length !== 60) problems.push(`leads ${state.leads.length}`);
const counts = state.leads.map((lead) => state.activities.filter((a) => a.leadId === lead.id).length);
const min = Math.min(...counts);
const max = Math.max(...counts);
console.log(`activities per lead ${min}-${max}`);
if (min < 5 || max > 15) problems.push(`activity range ${min}-${max}`);

for (const lead of state.leads) {
  const created = new Date(lead.createdAt).getTime();
  for (const activity of state.activities.filter((a) => a.leadId === lead.id)) {
    if (new Date(activity.at).getTime() + 2000 < created) {
      problems.push(`${lead.name} activity before create ${activity.kind}`);
      break;
    }
  }
}

const gaurav = state.leads.find((l) => l.name === "Gaurav Malhotra");
if (!gaurav) problems.push("missing Gaurav");
else {
  const fields = [
    gaurav.status === "Qualified",
    gaurav.source === "facebook",
    gaurav.campaignName === "DMC | Cold | US | direct VSL | image",
    gaurav.adSetName === "DMC | Cold | US | direct VSL | broad | image",
    gaurav.adName === "ad01_brand_red_built_for_you",
    gaurav.serviceInterested === "BizOps Offer",
    gaurav.setter === "David Pedzai",
    gaurav.closer === "Orlando Ncube",
  ];
  if (fields.some((ok) => !ok)) problems.push("gaurav fields");
  const opp = state.opportunities.find((o) => o.leadId === gaurav.id);
  if (!opp || opp.status !== "Demo Completed" || opp.confidence !== 50) problems.push("gaurav opp");
}

const inbox = inboxLeads(state, now);
console.log(`inbox ${inbox.length} first ${inbox[0]?.name}`);
if (inbox.length !== 31) problems.push(`inbox ${inbox.length}`);
if (inbox[0]?.name !== "Gaurav Malhotra") problems.push(`inbox first ${inbox[0]?.name}`);

for (const view of SMART_VIEWS) {
  const n = leadsInView(view, state, now).length;
  console.log(`${view.name}: ${n}`);
  if (n === 0) problems.push(`empty ${view.name}`);
}

const oppCounts: Record<string, number> = {};
for (const opp of state.opportunities) oppCounts[opp.status] = (oppCounts[opp.status] ?? 0) + 1;
console.log("opps", oppCounts);
for (const status of ["Demo Booked", "Demo Completed", "No Show", "Cancelled", "Won", "Lost"]) {
  if (!oppCounts[status]) problems.push(`missing opp ${status}`);
}

console.log("unread", unreadCount(state, now));
if (unreadCount(state, now) < 8) problems.push("unread low");

for (const key of ["today", "wtd", "mtd"] as const) {
  const dash = buildDashboard(state, key, now);
  console.log(
    key,
    dash.label,
    "scale",
    dash.scale.toFixed(2),
    "dials",
    dash.team.dials,
    "conn",
    dash.team.connects,
    "pickup",
    dash.team.pickupPct?.toFixed(0),
    "convos",
    dash.team.convos,
    "sets",
    dash.team.sets,
    "setRate",
    dash.team.setRatePct?.toFixed(0),
    "show",
    dash.team.showRatePct?.toFixed(0),
    "speed",
    dash.team.speedMin?.toFixed(0),
    "talk",
    Math.round(dash.team.talkSec / 60),
    "dph",
    dash.team.dialsPerHour?.toFixed(1),
    "funnel",
    dash.funnel,
  );
  for (const row of dash.setters) {
    console.log(
      " ",
      row.setter.padEnd(18),
      "d",
      row.dials,
      "c",
      row.connects,
      "v",
      row.convos,
      "sets",
      row.sets,
      "show",
      row.showRatePct?.toFixed(0) ?? "-",
      "spd",
      row.speedMin?.toFixed(0) ?? "-",
      "dph",
      row.dialsPerHour?.toFixed(1) ?? "-",
    );
  }
}

const probe = new Date(zonedETISO(2026, 12, 14, 10, 30));
const back = partsET(probe);
if (back.hour !== 10 || back.minute !== 30 || back.d !== 14) {
  problems.push(`tz roundtrip ${JSON.stringify(back)}`);
}

console.log("setter check", SETTERS.join(", "));
if (problems.length) {
  console.error("PROBLEMS");
  for (const p of problems) console.error(" -", p);
  process.exit(1);
}
console.log("ok");
