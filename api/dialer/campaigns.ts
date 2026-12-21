/**
 * GET /api/dialer/campaigns — the workspace's dialer campaigns (active and
 * paused), trimmed to what the Power Dialer's picker needs, with `canShift`:
 * whether an auto-dial shift can start on it right now.
 *
 * GoFunnel: GET /api/v1/dialer/campaigns → { data, has_more, next_after },
 * newest first, at most 100 a page. A shift needs a campaign that is active
 * and dials by itself (not MANUAL / INBOUND_MAN, the click-to-dial methods).
 * The sign-in link still has the last word (roster, license, …): it answers
 * 409 with the reason.
 */

import { requireUser } from "../../server/auth.js";
import { gofunnelRest } from "../../server/gofunnel.js";
import { fail, handle, json } from "../../server/http.js";

interface GofunnelCampaign {
  id: string;
  name: string;
  status: string;
  dial_method?: string | null;
}

interface CampaignPage {
  data?: GofunnelCampaign[];
  has_more?: boolean;
  next_after?: string | null;
  error?: { code: string; message: string; about?: string };
}

export interface ShiftCampaignRow {
  id: string;
  name: string;
  /** active | paused (archived ones are not listed). */
  status: string;
  /** GoFunnel's dial method (RATIO, ADAPT_TAPERED, MANUAL, …), as it sent it. */
  dialMethod: string | null;
  canShift: boolean;
  /** Why a shift can't start here, in plain words; null when it can. */
  why: string | null;
}

/** The dial methods that only dial when an agent clicks (GoFunnel's `isManualDialMethod`). */
const CLICK_TO_DIAL = new Set(["MANUAL", "INBOUND_MAN"]);

/** At most this many pages (100 each) — far more campaigns than a floor runs. */
const MAX_PAGES = 5;

export function shiftCampaignRow(c: GofunnelCampaign): ShiftCampaignRow {
  const method = c.dial_method ? c.dial_method.toUpperCase() : null;
  let why: string | null = null;
  if (c.status !== "active") {
    why = c.status === "paused" ? "Paused in the dialer. A dialer admin resumes it there." : `This campaign is ${c.status}.`;
  } else if (method && CLICK_TO_DIAL.has(method)) {
    why = "Click-to-dial campaign: it dials only when an agent clicks a number.";
  }
  return { id: c.id, name: c.name, status: c.status, dialMethod: c.dial_method ?? null, canShift: why === null, why };
}

export const GET = handle(async (request) => {
  await requireUser(request);
  const rows: ShiftCampaignRow[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query: string = `?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`;
    const { status, body }: { status: number; body: CampaignPage } = await gofunnelRest<CampaignPage>("GET", `/campaigns${query}`);
    if (body.error) return fail(status, body.error.code, body.error.message, body.error.about);
    if (status !== 200 || !Array.isArray(body.data)) {
      return fail(502, "dialer_error", "The dialer sent a campaign list we could not read.");
    }
    rows.push(...body.data.map(shiftCampaignRow));
    if (!body.has_more || !body.next_after) break;
    after = body.next_after;
  }
  return json({ campaigns: rows });
});
