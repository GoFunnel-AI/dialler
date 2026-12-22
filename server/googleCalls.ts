/**
 * Reads the calls the team types straight into the closers' Google Calendars,
 * so the CRM's calendar can show them (api/calendar/google.ts). Read-only on
 * both sides: nothing is written to Google, and no lead or set is created.
 *
 * Signs in as a Google service account (GOOGLE_CALENDAR_KEY, its JSON key)
 * that each closer has shared their calendar with. GOOGLE_CALENDARS says whose
 * calendar is whose: "Harry Mundi=harry@example.com, …".
 */

import { createSign } from "node:crypto";
import { crmNames } from "./calendly.js";
import { crmDb } from "./crmDb.js";
import { couldBeCall, isTeammate, leadInTitle, outsideGuests, parseCalendars, type GoogleEvent } from "./googleCallsPlan.js";
import { env } from "./http.js";

export interface GoogleCall {
  id: string;
  closer: string;
  leadName: string;
  leadId?: string;
  startISO: string;
  endISO: string;
}

export type GoogleCalls = { on: false } | { on: true; calls: GoogleCall[]; unreadable: string[] };

interface Match {
  key: string;
  lead_id: string;
  name: string;
}

const COMPANY_DOMAINS = ["licenseandscale.com", "pinpointscaling.com"];
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
const MAX_PAGES = 5;
/** Everyone with the calendar open asks every minute: Google is asked once. */
const CACHE_MS = 45_000;

let token: { value: string; until: number } | null = null;
const cache = new Map<string, { until: number; answer: Promise<GoogleCalls> }>();

async function accessToken(): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  const key = JSON.parse(env("GOOGLE_CALENDAR_KEY") ?? "{}") as { client_email?: string; private_key?: string };
  if (!key.client_email || !key.private_key) throw new Error("GOOGLE_CALENDAR_KEY is not a service account key");
  const now = Math.floor(Date.now() / 1000);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key).toString("base64url");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) throw new Error(`Google sign-in answered ${res.status} ${body.error ?? ""}`);
  token = { value: body.access_token, until: Date.now() + ((body.expires_in ?? 3600) - 300) * 1000 };
  return token.value;
}

async function readCalendar(calendarId: string, from: Date, to: Date): Promise<GoogleEvent[]> {
  const auth = await accessToken();
  const events: GoogleEvent[] = [];
  let pageToken = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: "true",
      maxResults: "250",
      fields:
        "nextPageToken,items(id,status,summary,description,eventType,visibility,recurringEventId,start,end,attendees(email,self,resource,responseStatus))",
      ...(pageToken ? { pageToken } : {}),
    });
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${query}`, {
      headers: { Authorization: `Bearer ${auth}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Google Calendar answered ${res.status}`);
    const body = (await res.json()) as { items?: GoogleEvent[]; nextPageToken?: string };
    events.push(...(body.items ?? []));
    if (!body.nextPageToken) break;
    pageToken = body.nextPageToken;
  }
  return events;
}

async function read(from: Date, to: Date, calendars: { closer: string; calendarId: string }[]): Promise<GoogleCalls> {
  const [names, ...answers] = await Promise.all([
    crmNames(),
    ...calendars.map(({ calendarId }) =>
      readCalendar(calendarId, from, to).catch((err: Error) => {
        console.error("[google-calls] a calendar could not be read:", err.message);
        return null;
      }),
    ),
  ]);
  const team = [...new Set([...names, ...calendars.map((c) => c.closer)])];
  const unreadable = calendars.filter((_, i) => !answers[i]).map((c) => c.closer);
  const found = calendars.flatMap(({ closer }, i) =>
    (answers[i] ?? []).filter(couldBeCall).map((event) => ({
      event,
      closer,
      guests: outsideGuests(event, COMPANY_DOMAINS),
      name: leadInTitle(event.summary ?? "", closer),
    })),
  );

  // The lead: a guest's email, else a full name only one lead has. A first name alone is never matched.
  const emails = [...new Set(found.flatMap((f) => f.guests))];
  const fullNames = [...new Set(found.map((f) => f.name.toLowerCase()).filter((n) => /\S\s+\S/.test(n)))];
  const db = crmDb();
  const [byEmail, byName]: [Match[], Match[]] = await Promise.all([
    emails.length
      ? db<Match[]>`
          select distinct lower(c.data ->> 'email') as key, l.id as lead_id, l.data ->> 'name' as name
          from crm_contacts c join crm_leads l on l.id = c.lead_id where lower(c.data ->> 'email') = any(${emails}::text[])`
      : [],
    fullNames.length
      ? db<Match[]>`
          select lower(data ->> 'name') as key, id as lead_id, data ->> 'name' as name
          from crm_leads where lower(data ->> 'name') = any(${fullNames}::text[])`
      : [],
  ]);
  const only = <T,>(rows: T[]) => (rows.length === 1 ? rows[0] : undefined);

  const calls = found.flatMap(({ event, closer, guests, name }): GoogleCall[] => {
    const known = byEmail.filter((r) => guests.includes(r.key));
    if (!known.length && (!name || isTeammate(name, event, guests, team))) return [];
    const lead = known.length ? only(known) : only(byName.filter((r) => r.key === name.toLowerCase()));
    return [
      {
        id: `${closer}:${event.id}`,
        closer,
        leadName: lead?.name || name || known[0]?.name || "Sales call",
        ...(lead ? { leadId: lead.lead_id } : {}),
        startISO: new Date(event.start!.dateTime!).toISOString(),
        endISO: new Date(event.end!.dateTime!).toISOString(),
      },
    ];
  });
  return { on: true, calls, unreadable };
}

export function googleCalls(from: Date, to: Date): Promise<GoogleCalls> {
  const calendars = parseCalendars(env("GOOGLE_CALENDARS") ?? "");
  if (!calendars.length || !env("GOOGLE_CALENDAR_KEY")) return Promise.resolve({ on: false });
  const id = `${from.getTime()}|${to.getTime()}`;
  const saved = cache.get(id);
  if (saved && saved.until > Date.now()) return saved.answer;
  for (const [k, v] of cache) if (v.until <= Date.now()) cache.delete(k);
  const answer = read(from, to, calendars);
  cache.set(id, { until: Date.now() + CACHE_MS, answer });
  answer.catch(() => cache.delete(id));
  return answer;
}
