/**
 * Reads from Close, the team's other CRM. Reads only: nothing here can change
 * anything in Close, where a change can start a workflow that texts or emails
 * the lead. The key (CLOSE_API_KEY) stays on the server.
 */

import { HttpError, env } from "./http.js";

const API = "https://api.close.com/api/v1/";

export async function closeGet<T>(path: string, query: Record<string, string> = {}): Promise<T> {
  const key = env("CLOSE_API_KEY");
  if (!key) throw new HttpError(503, "close_not_connected", "Close isn't connected on this server yet.");
  const search = new URLSearchParams(query).toString();
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}${path}${search ? `?${search}` : ""}`, {
      headers: { authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) return (await res.json()) as T;
    if (res.status === 429 && attempt < 3) {
      const wait = Number(res.headers.get("retry-after") ?? "2");
      await new Promise((r) => setTimeout(r, Math.min(Number.isFinite(wait) ? wait : 2, 10) * 1000));
      continue;
    }
    console.error("[close]", path.split("/")[0], "answered", res.status);
    throw new HttpError(res.status === 404 ? 404 : 502, "close_failed", `Close answered ${res.status}.`);
  }
}
