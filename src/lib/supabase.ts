/**
 * The browser's Supabase client: sign-in only (the session lives in this
 * browser's localStorage, as Supabase does by default). The publishable key
 * is safe in a browser; what a person may read is decided by row-level security.
 */

import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !key) {
  console.error("VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY are not set: sign-in will fail.");
}

export const supabase = createClient(url ?? "http://missing-supabase-url", key ?? "missing-key", {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "ls-crm-auth" },
});
