/**
 * Who is calling: every `api/` function starts with `requireUser(request)`.
 *
 * The browser sends the person's Supabase access token as
 * `Authorization: Bearer <token>`. We ask Supabase Auth whether the token is
 * good, then read that person's `profiles` row with the same token (row-level
 * security lets a person read only their own row). No secret key is needed.
 */

import { createClient } from "@supabase/supabase-js";
import { env, HttpError } from "./http.js";

/** Only accounts on this domain may use the CRM (checked here, not just in the browser). */
const COMPANY_DOMAIN = "licenseandscale.com";

export interface CrmUser {
  userId: string;
  email: string;
  /** The name the CRM shows (matches the setter/closer names on the screens). */
  displayName: string;
  role: "setter" | "closer" | "admin";
  /** The GoFunnel dialer agent (email or id) this person dials as; null = no dialer seat. */
  dialerAgent: string | null;
}

function supabaseConfig() {
  const url = env("SUPABASE_URL") ?? env("VITE_SUPABASE_URL");
  const key = env("SUPABASE_PUBLISHABLE_KEY") ?? env("VITE_SUPABASE_PUBLISHABLE_KEY");
  if (!url || !key) throw new HttpError(500, "not_configured", "Sign-in is not set up on this server.");
  return { url, key };
}

export async function requireUser(request: Request): Promise<CrmUser> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) throw new HttpError(401, "unauthorized", "Sign in again to continue.");

  const { url, key } = supabaseConfig();
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: auth, error: authError } = await supabase.auth.getUser(token);
  if (authError || !auth.user) throw new HttpError(401, "unauthorized", "Your session ended. Sign in again.");
  const email = (auth.user.email ?? "").toLowerCase();
  if (!email.endsWith(`@${COMPANY_DOMAIN}`)) {
    throw new HttpError(403, "wrong_domain", `Only @${COMPANY_DOMAIN} accounts can use this CRM.`);
  }
  if (!auth.user.email_confirmed_at) {
    throw new HttpError(403, "email_not_confirmed", "Confirm your email address before signing in.");
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("display_name, role, dialer_agent")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("[auth] profile read failed", profileError.message);
    throw new HttpError(500, "internal_error", "Could not read your profile. Try again.");
  }
  if (!profile) throw new HttpError(403, "no_profile", "This account has no CRM profile yet. Ask an admin.");

  return {
    userId: auth.user.id,
    email,
    displayName: profile.display_name,
    role: profile.role,
    dialerAgent: profile.dialer_agent,
  };
}

/** For dialer endpoints: the caller's dialer agent, or a clear 403. */
export function requireDialerAgent(user: CrmUser): string {
  if (!user.dialerAgent) {
    throw new HttpError(403, "no_dialer_seat", "Your account has no dialer seat yet. Ask an admin to link one.");
  }
  return user.dialerAgent;
}
