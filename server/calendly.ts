/**
 * Calendly's API, and booking a call through it from Book Them In.
 *
 * Settings (server only):
 * - CALENDLY_API_TOKEN: an organization admin's personal access token;
 * - CALENDLY_EVENT_TYPE: id of the round robin event setters book on
 *   ("Agency Systems Call [OBND]");
 * - CALENDLY_BOOKING: only "1" lets the CRM book. A booking emails and texts
 *   the lead and takes a closer's slot. Off, only an admin's preview can read
 *   open times and nothing can be booked.
 *
 * Calendly can't be told which host to use on a shared event, so picking a
 * closer books that closer's own "DM Setter" event instead.
 */

import type { CrmUser } from "./auth.js";
import { calendlyId, crmPersonName, isCloserEvent, toE164, type CalendlyEvent, type CalendlyInvitee } from "./calendlyPlan.js";
import { crmDb, readRecords } from "./crmDb.js";
import { HttpError, env } from "./http.js";

const API = "https://api.calendly.com";

export function calendlyBookingOn(): boolean {
  return env("CALENDLY_BOOKING") === "1";
}

/** Calendly answered with an error. `status` 0: it didn't answer. */
export class CalendlyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function calendly<T>(path: string, body?: unknown): Promise<T> {
  const token = env("CALENDLY_API_TOKEN");
  if (!token) throw new HttpError(503, "calendly_not_connected", "Calendly isn't connected on this server yet.");
  let res: Response;
  try {
    res = await fetch(path.startsWith(API) ? path : API + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new CalendlyError(0, (err as Error)?.message ?? "no answer");
  }
  const answer = (await res.json().catch(() => null)) as
    | (T & { message?: string; details?: { parameter?: string; message?: string }[] })
    | null;
  if (!res.ok) {
    const details = (answer?.details ?? []).map((d) => [d.parameter, d.message].filter(Boolean).join(" ")).join("; ");
    throw new CalendlyError(res.status, [answer?.message, details].filter(Boolean).join(": ") || `status ${res.status}`);
  }
  if (!answer) throw new CalendlyError(0, "unreadable answer");
  return answer;
}

/** Every page of a Calendly list. */
export async function calendlyAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = path;
  while (next) {
    const page: { collection: T[]; pagination?: { next_page?: string | null } } = await calendly(next);
    out.push(...page.collection);
    next = page.pagination?.next_page ?? null;
  }
  return out;
}

interface EventType {
  uri: string;
  name: string;
  active: boolean;
  pooling_type: string | null;
  duration: number;
  custom_questions: { name: string; type: string; position: number; enabled: boolean; required: boolean }[];
}

interface Setup {
  roundRobin: EventType;
  /** Closers a setter can pick, by CRM name, with their own event. */
  closers: Map<string, EventType>;
}

let setupCache: { setup: Setup; until: number } | null = null;

export async function crmNames(): Promise<string[]> {
  const rows = await crmDb()<{ display_name: string }[]>`select display_name from public.profiles`;
  return rows.map((r) => r.display_name).filter(Boolean);
}

async function bookingSetup(): Promise<Setup> {
  if (setupCache && setupCache.until > Date.now()) return setupCache.setup;
  const id = env("CALENDLY_EVENT_TYPE");
  if (!id) throw new HttpError(503, "calendly_not_connected", "No Calendly event is set for setters' bookings.");
  const uri = `${API}/event_types/${id}`;
  const [type, hosts, names] = await Promise.all([
    calendly<{ resource: EventType }>(uri),
    calendlyAll<{ member: { uri: string; name: string } }>(`/event_type_memberships?event_type=${encodeURIComponent(uri)}`),
    crmNames(),
  ]);
  const own = await Promise.all(
    hosts.map(async ({ member }) => {
      const types = await calendlyAll<EventType>(`/event_types?user=${encodeURIComponent(member.uri)}&active=true&count=100`);
      return [crmPersonName(member.name, names), types.find(isCloserEvent)] as const;
    }),
  );
  const closers = new Map(own.filter((o): o is [string, EventType] => !!o[1]).sort((a, b) => a[0].localeCompare(b[0])));
  const setup = { roundRobin: type.resource, closers };
  setupCache = { setup, until: Date.now() + 10 * 60_000 };
  return setup;
}

function eventFor(setup: Setup, closer: string): EventType {
  if (!closer) return setup.roundRobin;
  const own = setup.closers.get(closer);
  if (!own) throw new HttpError(400, "unknown_closer", `${closer} has no Calendly event to book on. Pick someone else or Round Robin.`);
  return own;
}

async function openTimes(eventType: string, fromMs: number, toMs: number): Promise<string[]> {
  const from = Math.max(fromMs, Date.now() + 60_000);
  if (toMs <= from) return [];
  const query = new URLSearchParams({
    event_type: eventType,
    start_time: new Date(from).toISOString(),
    end_time: new Date(toMs).toISOString(),
  });
  const answer = await calendly<{ collection: { status: string; start_time: string }[] }>(`/event_type_available_times?${query}`);
  return answer.collection.filter((t) => t.status === "available").map((t) => new Date(t.start_time).toISOString());
}

/** Who can be picked and when they are open, for one week of the booking calendar. */
export async function bookingTimes(closer: string, fromMs: number, toMs: number) {
  try {
    const setup = await bookingSetup();
    const event = eventFor(setup, closer);
    return { closers: [...setup.closers.keys()], minutes: event.duration, times: await openTimes(event.uri, fromMs, toMs) };
  } catch (err) {
    if (!(err instanceof CalendlyError)) throw err;
    console.error("[calendly] reading open times failed", err.status, err.message);
    throw new HttpError(502, "calendly_unavailable", "Calendly's open times couldn't be read. Try again in a minute.");
  }
}

export interface BookingRequest {
  leadId: unknown;
  /** "" = Round Robin. */
  closer: unknown;
  startTime: unknown;
  email: unknown;
  phone: unknown;
  timezone: unknown;
  bookedVia: unknown;
}

const BOOKED_VIA = ["direct", "setter", "phoneSetter", "dmSetter"];

function validTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Books the call in Calendly. The CRM's set gets the returned `setId`, the same id the sync would give it. */
export async function bookCall(user: CrmUser, input: Partial<BookingRequest>) {
  if (!calendlyBookingOn()) throw new HttpError(403, "calendly_off", "Booking through Calendly is switched off.");

  const email = typeof input.email === "string" ? input.email.trim() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    throw new HttpError(400, "invalid_email", "Add the lead's email: Calendly sends the invite there.", "email");
  }
  const phone = typeof input.phone === "string" ? toE164(input.phone) : null;
  if (!phone) {
    throw new HttpError(400, "invalid_phone", "Check the phone number. Outside the US and Canada, start it with + and the country code.", "phone");
  }
  const start = typeof input.startTime === "string" ? Date.parse(input.startTime) : NaN;
  if (!Number.isFinite(start) || !validTimezone(input.timezone) || !BOOKED_VIA.includes(input.bookedVia as string)) {
    throw new HttpError(400, "invalid_request", "Pick a time first.");
  }
  const leadId = typeof input.leadId === "string" ? input.leadId : "";
  const [lead] = await readRecords<{ id: string; name: string }>("crm_leads", [leadId]);
  if (!lead) throw new HttpError(404, "unknown_lead", "This lead isn't saved yet. Try again in a moment.");

  let event: EventType;
  try {
    event = eventFor(await bookingSetup(), typeof input.closer === "string" ? input.closer : "");
    const open = await openTimes(event.uri, start, start + 60_000);
    if (!open.some((t) => Date.parse(t) === start)) {
      throw new HttpError(409, "time_taken", "That time was just taken. Pick another one.");
    }
  } catch (err) {
    if (!(err instanceof CalendlyError)) throw err;
    console.error("[calendly] check before booking failed", err.status, err.message);
    throw new HttpError(502, "calendly_unavailable", "Calendly didn't answer, so nothing was booked. Try again in a minute.");
  }
  const required = event.custom_questions.filter((q) => q.enabled && q.required);
  const unanswerable = required.find((q) => q.type !== "phone_number");
  if (unanswerable) {
    throw new HttpError(409, "calendly_question", `The Calendly event now asks "${unanswerable.name}", which the CRM can't answer. Tell an admin.`);
  }

  const db = crmDb();
  const startTime = new Date(start).toISOString();
  await db`
    update crm_calendly_requests set state = 'failed'
    where lead_id = ${lead.id} and state in ('sending', 'unknown') and created_at < now() - interval '10 minutes'
  `;
  const [claim] = await db<{ id: string }[]>`
    insert into crm_calendly_requests (lead_id, start_time, email, booked_via, booked_by)
    values (${lead.id}, ${startTime}, ${email}, ${input.bookedVia as string}, ${user.displayName})
    on conflict do nothing returning id
  `;
  if (!claim) throw new HttpError(409, "already_booked", "This lead is already booked for that time, or a booking is on its way. Check the calendar in a minute.");
  const finish = (state: string, inviteeId: string | null = null) =>
    db`update crm_calendly_requests set state = ${state}, invitee_id = ${inviteeId} where id = ${claim.id}`;

  const booking = {
    event_type: event.uri,
    start_time: startTime,
    invitee: { name: lead.name, email, timezone: input.timezone, text_reminder_number: phone },
    questions_and_answers: required.map((q) => ({ question: q.name, answer: phone, position: q.position })),
  };
  let invitee: CalendlyInvitee & { event: string };
  try {
    const send = (extra: object) => calendly<{ resource: CalendlyInvitee & { event: string } }>("/invitees", { ...booking, ...extra });
    // Calendly's rules differ on whether a shared event takes a location. A 400 means nothing was booked.
    invitee = await send({ location: { kind: "zoom_conference" } })
      .catch((err) => {
        if (err instanceof CalendlyError && err.status === 400 && /location/i.test(err.message)) return send({});
        throw err;
      })
      .then((r) => r.resource);
  } catch (err) {
    if (!(err instanceof CalendlyError)) throw err;
    console.error("[calendly] booking failed", err.status, err.message);
    if (err.status >= 400 && err.status < 500) {
      await finish("failed");
      throw new HttpError(409, "calendly_refused", `Calendly didn't take the booking: ${err.message}`);
    }
    await finish("unknown");
    throw new HttpError(502, "calendly_unknown", "Calendly didn't answer in time. It may still be booked: check the lead again in 2 minutes before you retry.");
  }
  const inviteeId = calendlyId(invitee.uri);

  // Booked. From here nothing may turn it into an error.
  await finish("booked", inviteeId).catch((err) => console.error("[calendly] saving the request failed", (err as Error).message));
  let closer = typeof input.closer === "string" ? input.closer : "";
  if (!closer) {
    try {
      const { resource } = await calendly<{ resource: CalendlyEvent }>(invitee.event);
      closer = crmPersonName(resource.event_memberships[0]?.user_name ?? "", await crmNames());
    } catch (err) {
      console.error("[calendly] reading the host failed", (err as Error).message);
    }
  }
  console.log("[calendly] booked", inviteeId, "by", user.displayName);
  return { setId: `cal-${inviteeId}`, closer, startTime };
}
