/**
 * POST /api/dialer/shift { campaignId } — a fresh embed URL that opens the
 * caller's GoFunnel dialer as an auto-dial shift on that campaign.
 *
 * GoFunnel: POST /api/v1/dialer/sign-in-links { agent, campaign_id }
 * → { agent_id, campaign_id, embed_url, expires_in }. The URL works once, for
 * 60 seconds: the page loads it straight away and asks again next time.
 * GoFunnel's 409 (paused, click-to-dial, agent not on the campaign, …) and
 * 404 (not in this workspace) come through as `{ error: { code, message, about } }`.
 */

import { requireDialerAgent, requireUser } from "../../server/auth.js";
import { gofunnelRest } from "../../server/gofunnel.js";
import { fail, handle, json, readJson } from "../../server/http.js";

interface ShiftLinkAnswer {
  embed_url?: string | null;
  campaign_id?: string;
  expires_in?: number;
  error?: { code: string; message: string; about?: string };
}

export const POST = handle(async (request) => {
  const user = await requireUser(request);
  const agent = requireDialerAgent(user);
  const { campaignId } = await readJson<{ campaignId: unknown }>(request);
  if (typeof campaignId !== "string" || !campaignId.trim() || campaignId.length > 100) {
    return fail(400, "invalid_request", "Pick a campaign first.");
  }

  const { status, body } = await gofunnelRest<ShiftLinkAnswer>("POST", "/sign-in-links", {
    agent,
    campaign_id: campaignId.trim(),
  });
  if (body.error) return fail(status, body.error.code, body.error.message, body.error.about);
  if (!body.embed_url) {
    return fail(
      409,
      "site_not_listed",
      "This website is not on the dialer's allowed list yet. A dialer admin adds it under Settings → Developers → Websites.",
    );
  }
  return json({
    embedUrl: body.embed_url,
    campaignId: body.campaign_id ?? campaignId.trim(),
    expiresIn: body.expires_in ?? 60,
  });
});
