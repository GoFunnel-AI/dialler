/**
 * POST /api/dialer/sign-in-link — a fresh embed URL that opens the caller's
 * GoFunnel dialer in a frame with no call in it (sign in / standby).
 * The URL works once, for 60 seconds: ask for a new one each time a page loads.
 */

import { requireDialerAgent, requireUser } from "../../server/auth.js";
import { gofunnelRest } from "../../server/gofunnel.js";
import { fail, handle, json } from "../../server/http.js";

interface SignInLinkAnswer {
  embed_url?: string | null;
  agent_id?: string;
  expires_in?: number;
  error?: { code: string; message: string; about?: string };
}

export const POST = handle(async (request) => {
  const user = await requireUser(request);
  const agent = requireDialerAgent(user);
  const { status, body } = await gofunnelRest<SignInLinkAnswer>("POST", "/sign-in-links", { agent });
  if (status >= 300 || body.error) {
    return fail(status >= 300 ? status : 502, body.error?.code ?? "dialer_error", body.error?.message ?? "The dialer had a problem.", body.error?.about);
  }
  if (!body.embed_url) {
    return fail(409, "site_not_listed", "This website is not on the dialer's allowed list yet (Settings → Developers → Websites).");
  }
  return json({ embedUrl: body.embed_url, agentId: body.agent_id ?? null, expiresIn: body.expires_in ?? 60 });
});
