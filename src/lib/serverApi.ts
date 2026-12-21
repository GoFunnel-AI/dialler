/**
 * Calls this app's own server functions (`/api/...`) as the signed-in person.
 * Every error comes back as a `ServerApiError` whose `message` is fit to show.
 */

import { supabase } from "./supabase";

export class ServerApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly about?: string,
  ) {
    super(message);
  }
}

export async function serverApi<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ServerApiError(401, "unauthorized", "Sign in again to continue.");

  let res: Response;
  try {
    res = await fetch(path, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ServerApiError(0, "network", "No connection. Check your internet and try again.");
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: { code: string; message: string; about?: string } };
  if (!res.ok || body.error) {
    const err = body.error;
    throw new ServerApiError(res.status, err?.code ?? "error", err?.message ?? `Request failed (${res.status}).`, err?.about);
  }
  return body;
}
