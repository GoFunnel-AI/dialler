/**
 * One-off: every distinct Close "Source" value, how many leads have it (all
 * time and the last 30 days) and whether the list engine would count it paid
 * or organic under plan §8a.18. For Evan to send the unclear rows to Raff; the
 * answers go into the engine's Source map.
 *
 *   npx tsx scripts/closeSourceTable.ts --csv ~/Downloads/close_all_leads.csv   # from a Close lead export
 *   npx tsx --env-file=.env scripts/closeSourceTable.ts                         # from Close (GET only)
 *   add --now 2026-12-24T00:00:00Z to fix the 30-day window
 *
 * Prints Markdown: one table of Source values, then the blank-Source leads by
 * Campaign Name (the §8a.18 fallback). Writes nothing anywhere.
 */

import { readFileSync } from "node:fs";
import { CLOSE_COPY_FIELDS } from "../server/closePlan.js";
import { allCloseLeads, arg } from "./closeLeads.js";

type Label = { label: "paid" | "organic"; rule: string; ask: boolean };

// Values the CRM's import already reads as no Source (server/closePlan.ts `sourceOf`).
const PLACEHOLDER = new Set(["none", "unknown", "not provided", "utm-source"]);

/** Plan §8a.18: Source first; Campaign Name only when Source is blank; otherwise organic. */
export function sourceLabel(source: string, campaignName: string): Label {
  const s = PLACEHOLDER.has(source.trim().toLowerCase()) ? "" : source.trim().toLowerCase();
  if (s) {
    if (/\bpaid\b|bizop/.test(s)) return { label: "paid", rule: "Source says paid / bizop", ask: false };
    if (/organic|e-?mail|lead[ -]?magnet/.test(s)) return { label: "organic", rule: "Source says organic / email / lead magnet", ask: false };
    return { label: "organic", rule: "no §8a.18 word in Source: organic for now", ask: true };
  }
  const c = campaignName.trim().toUpperCase();
  if (c.startsWith("PAID //") || c.includes("BIZOP")) return { label: "paid", rule: "blank Source, Campaign Name PAID // or bizop", ask: false };
  if (c.startsWith("ORGANIC //") || c.startsWith("LEAD MAGNET //")) return { label: "organic", rule: "blank Source, Campaign Name ORGANIC // or LEAD MAGNET //", ask: false };
  return { label: "organic", rule: "blank Source, no Campaign Name prefix: organic", ask: false };
}

interface Row { source: string; campaign: string; created: number }

/** A CSV file (RFC 4180: quoted fields may hold commas, quotes and line breaks) as objects by header. */
function readCsv(path: string): Record<string, string>[] {
  const text = readFileSync(path, "utf8").replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(header!.map((h, i) => [h, r[i] ?? ""])));
}

async function load(): Promise<Row[]> {
  const csv = arg("csv");
  if (csv) {
    return readCsv(csv.replace(/^~(?=\/)/, process.env.HOME ?? "~")).map((r) => ({
      source: r[`CF: ${CLOSE_COPY_FIELDS.source}`] ?? "",
      campaign: r[`CF: ${CLOSE_COPY_FIELDS.campaignName}`] ?? "",
      created: Date.parse(r["Date Created (UTC)"] ?? ""),
    }));
  }
  const rows: Row[] = [];
  for await (const l of allCloseLeads<{ id: string; date_created: string; custom: Record<string, unknown> }>("id,date_created,custom")) {
    const text = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v));
    rows.push({ source: text(l.custom[CLOSE_COPY_FIELDS.source]), campaign: text(l.custom[CLOSE_COPY_FIELDS.campaignName]), created: Date.parse(l.date_created) });
  }
  return rows;
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

async function main() {
  const now = arg("now") ? Date.parse(arg("now")!) : Date.now();
  const since = now - 30 * 24 * 3600_000;
  const rows = await load();

  const tally = (key: (r: Row) => string) => {
    const m = new Map<string, { all: number; recent: number; sample: Row }>();
    for (const r of rows) {
      const k = key(r);
      const t = m.get(k) ?? { all: 0, recent: 0, sample: r };
      t.all++;
      if (r.created >= since && r.created <= now) t.recent++;
      m.set(k, t);
    }
    return [...m].sort((a, b) => b[1].all - a[1].all || a[0].localeCompare(b[0]));
  };
  const blank = (r: Row) => !r.source.trim() || PLACEHOLDER.has(r.source.trim().toLowerCase());

  console.log(`# Close Source values (${rows.length} leads; last 30 days = since ${new Date(since).toISOString().slice(0, 10)})\n`);
  console.log("| Source | Leads | Last 30 days | Counts as | Why | Ask Raff? |\n|---|---:|---:|---|---|---|");
  for (const [value, t] of tally((r) => r.source.trim())) {
    const l = sourceLabel(value, "");
    const why = value && blank(t.sample) ? "placeholder, read as blank: Campaign Name decides (next table)" : value ? l.rule : "blank: Campaign Name decides (next table)";
    console.log(`| ${value ? cell(value) : "(blank)"} | ${t.all} | ${t.recent} | ${value && !blank(t.sample) ? l.label : "see below"} | ${why} | ${l.ask && !blank(t.sample) ? "yes" : ""} |`);
  }

  console.log(`\n## Blank Source, by Campaign Name (§8a.18 fallback)\n`);
  console.log("| Campaign Name | Leads | Last 30 days | Counts as | Why |\n|---|---:|---:|---|---|");
  const blanks = rows.filter(blank);
  const byCampaign = new Map<string, { all: number; recent: number }>();
  for (const r of blanks) {
    const k = r.campaign.trim();
    const t = byCampaign.get(k) ?? { all: 0, recent: 0 };
    t.all++;
    if (r.created >= since && r.created <= now) t.recent++;
    byCampaign.set(k, t);
  }
  for (const [campaign, t] of [...byCampaign].sort((a, b) => b[1].all - a[1].all || a[0].localeCompare(b[0]))) {
    const l = sourceLabel("", campaign);
    console.log(`| ${campaign ? cell(campaign) : "(none)"} | ${t.all} | ${t.recent} | ${l.label} | ${l.rule} |`);
  }

  const labelled = rows.map((r) => sourceLabel(r.source, r.campaign));
  const recent = rows.map((r, i) => [r, labelled[i]!] as const).filter(([r]) => r.created >= since && r.created <= now);
  const count = (xs: readonly Label[], label: Label["label"]) => xs.filter((x) => x.label === label).length;
  console.log(`\n**Totals:** paid ${count(labelled, "paid")}, organic ${count(labelled, "organic")} (all time); ` +
    `paid ${count(recent.map(([, l]) => l), "paid")}, organic ${count(recent.map(([, l]) => l), "organic")} (last 30 days). ` +
    `Leads whose Source Raff should confirm: ${labelled.filter((l) => l.ask).length}.`);
}

main().catch((err) => {
  console.error((err as Error)?.message ?? err);
  process.exit(1);
});
