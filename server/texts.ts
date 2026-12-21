/**
 * Texts to a lead, sent through the dialer's texts API
 * (`POST /api/v1/dialer/texts`): they go out from the texting numbers of the
 * dialer workspace the GOFUNNEL_API_KEY belongs to, exactly as a rep's text would.
 *
 * Built switched OFF. Unless the server env CRM_TEXTS_ENABLED is exactly "1",
 * every send is refused before anything else is looked at: nothing is sent and
 * nothing is logged. Only the owner turns it on.
 *
 * A text that went out is logged as the activity `gf-text-<textId>` (the id the
 * dialer's text.* webhooks carry), so a delivery update lands on the same record.
 */

import type { Activity, Contact, Lead } from "../src/types.js";
import type { CrmUser } from "./auth.js";
import { readRecords, upsertRecords } from "./crmDb.js";
import { gofunnelRest, type GofunnelAnswer } from "./gofunnel.js";
import { HttpError } from "./http.js";
import { scopedKey, usPhone10, UUID } from "./inputs.js";

export const TEXTING_OFF_MESSAGE = "Texting isn't switched on yet. Ask an admin.";

/** The dialer's own limit for one text. */
export const MAX_TEXT_CHARS = 1600;

/** True only when the owner has set CRM_TEXTS_ENABLED to exactly "1". */
export function textingOn(): boolean {
  return process.env.CRM_TEXTS_ENABLED === "1";
}

/** A text as the dialer returns it (the `data.text` of its text.* webhooks). */
export interface DialerText {
  id: string;
  direction?: "inbound" | "outbound";
  body?: string | null;
  from?: string | null;
  to?: string | null;
  lead_id?: string | null;
  occurred_at?: string;
}

type DialerTextAnswer = { data?: DialerText; error?: { code: string; message: string; about?: string } };

/** Everything sending a text touches, so the tests can stand in for each one. */
export interface TextDeps {
  enabled: () => boolean;
  lead: (id: string) => Promise<Lead | undefined>;
  contact: (id: string) => Promise<Contact | undefined>;
  send: (text: { to: string; body: string }, idempotencyKey: string) => Promise<GofunnelAnswer<DialerTextAnswer>>;
  save: (activity: Activity) => Promise<void>;
}

export const liveTextDeps: TextDeps = {
  enabled: textingOn,
  lead: async (id) => (await readRecords<Lead>("crm_leads", [id]))[0],
  contact: async (id) => (await readRecords<Contact>("crm_contacts", [id]))[0],
  send: (text, idempotencyKey) => gofunnelRest<DialerTextAnswer>("POST", "/texts", text, { idempotencyKey }),
  save: (activity) => upsertRecords("crm_activities", [activity]),
};

export interface TextRequest {
  leadId: unknown;
  contactId: unknown;
  body: unknown;
  /** One per text, from the browser; the same when it retries the same words. */
  idempotencyKey: unknown;
  /** True for the automatic first-dial text (shows an "auto" badge on the timeline). */
  auto: unknown;
}

function recordId(value: unknown): string | null {
  return typeof value === "string" && value.trim() && value.length <= 128 ? value.trim() : null;
}

/**
 * Sends one text to a lead's contact as `user` and logs it on the lead's
 * timeline. Returns the logged activity. Every refusal is an HttpError whose
 * message is fit to show.
 */
export async function sendLeadText(user: CrmUser, input: Partial<TextRequest>, deps: TextDeps = liveTextDeps): Promise<Activity> {
  // First, before anything is read: while texting is off nothing is sent or logged.
  if (!deps.enabled()) throw new HttpError(403, "texting_off", TEXTING_OFF_MESSAGE);

  const leadId = recordId(input.leadId);
  const contactId = recordId(input.contactId);
  if (!leadId || !contactId) {
    throw new HttpError(400, "invalid_request", "This lead has no contact to text. Add a contact with a phone number first.");
  }
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body) throw new HttpError(400, "empty_text", "Write the text first.");
  if (body.length > MAX_TEXT_CHARS) {
    throw new HttpError(400, "text_too_long", `A text can be at most ${MAX_TEXT_CHARS} characters. This one is ${body.length}.`);
  }
  if (typeof input.idempotencyKey !== "string" || !UUID.test(input.idempotencyKey)) {
    throw new HttpError(400, "invalid_request", "The text request was malformed. Reload the page and try again.");
  }

  const lead = await deps.lead(leadId);
  if (!lead) throw new HttpError(404, "lead_not_found", "This lead isn't in the CRM any more.");
  if (lead.dnc) throw new HttpError(409, "do_not_call", "This lead is marked Do Not Call, so no text was sent.", "number");
  const contact = await deps.contact(contactId);
  if (!contact || contact.leadId !== lead.id) throw new HttpError(404, "contact_not_found", "This contact isn't on this lead.");
  const phone = usPhone10(contact.phone);
  if (!phone) {
    throw new HttpError(400, "invalid_phone", "Texts can only go to 10-digit US numbers, and this contact's number isn't one.", "number");
  }

  const { status, body: answer } = await deps.send({ to: `+1${phone}`, body }, scopedKey(user.userId, input.idempotencyKey));
  if (answer.error) {
    // 404 = the dialer API's actions are off for this workspace.
    if (status === 404) throw new HttpError(503, "texting_not_set_up", "Texting isn't set up in your dialer yet. Ask an admin.");
    throw new HttpError(status, answer.error.code, answer.error.message, answer.error.about);
  }
  const text = answer.data;
  if ((status !== 200 && status !== 201) || !text?.id) {
    console.error("[texts] unexpected answer", status);
    throw new HttpError(502, "dialer_error", "The dialer's answer was unreadable, so this text may have gone out. Check the dialer's inbox before sending it again.");
  }

  const activity: Activity = {
    id: `gf-text-${text.id}`,
    leadId: lead.id,
    contactId: contact.id,
    kind: "sms",
    at: text.occurred_at ?? new Date().toISOString(),
    user: user.displayName,
    direction: "outbound",
    body: text.body ?? body,
    ...(input.auto === true ? { auto: true } : {}),
  };
  try {
    await deps.save(activity);
  } catch (err) {
    console.error("[texts] sent but not logged", activity.id, (err as Error)?.message);
    // The same key and words replay the dialer's first answer, so a retry logs it without sending again.
    throw new HttpError(500, "text_sent_not_logged", "The text went out, but the CRM couldn't log it. Press Send again to log it: it won't be sent twice.");
  }
  return activity;
}
