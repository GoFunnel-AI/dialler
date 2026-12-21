/**
 * Small helpers shared by every function under `api/`.
 *
 * Every error the browser sees has one shape: `{ error: { code, message, about? } }`,
 * the same shape GoFunnel's own API uses, so the screens can show `message`
 * as-is and branch on `code` / `about`.
 */

export interface ApiErrorBody {
  error: { code: string; message: string; about?: string };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

export function fail(status: number, code: string, message: string, about?: string): Response {
  const body: ApiErrorBody = { error: { code, message, ...(about ? { about } : {}) } };
  return json(body, status);
}

/** Thrown inside a handler to answer with an error; `handle` turns it into a Response. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly about?: string,
  ) {
    super(message);
  }
}

/** Wraps a handler so a thrown HttpError becomes its JSON answer and anything else a 500. */
export function handle(fn: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    try {
      return await fn(request);
    } catch (err) {
      if (err instanceof HttpError) return fail(err.status, err.code, err.message, err.about);
      console.error("[api] unexpected error", err);
      return fail(500, "internal_error", "Something went wrong on our side. Try again.");
    }
  };
}

/** Reads a JSON body, or `{}` when there is none. */
export async function readJson<T extends object>(request: Request): Promise<Partial<T>> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Partial<T>) : {};
  } catch {
    throw new HttpError(400, "invalid_request", "The request body is not valid JSON.");
  }
}

export function env(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : undefined;
}
