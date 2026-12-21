import { existsSync } from "node:fs";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Local stand-in for Vercel Functions: `/api/foo/bar` runs the `POST`/`GET`
 * export of `api/foo/bar.ts`, the same file Vercel deploys as a function.
 */
function devApi(): Plugin {
  return {
    name: "dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? "";
        if (!url.startsWith("/api/")) return next();
        const route = url.split("?")[0].replace(/\/+$/, "");
        const apiDir = path.join(server.config.root, "api") + path.sep;
        const file = path.resolve(server.config.root, `.${route}.ts`);
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(body));
        };
        if (!file.startsWith(apiDir) || !existsSync(file)) return send(404, { error: { code: "not_found", message: "No such endpoint." } });
        try {
          const mod = (await server.ssrLoadModule(file)) as Record<string, unknown>;
          const handler = mod[req.method ?? "GET"];
          if (typeof handler !== "function") {
            return send(405, { error: { code: "method_not_allowed", message: "Method not allowed." } });
          }
          const response = (await handler(await toRequest(req))) as Response;
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          server.config.logger.error(`[dev-api] ${route}: ${(err as Error).stack ?? err}`);
          send(500, { error: { code: "internal_error", message: "Dev server error." } });
        }
      });
    },
  };
}

async function toRequest(req: IncomingMessage): Promise<Request> {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
    else if (value !== undefined) headers.set(key, value);
  }
  const method = req.method ?? "GET";
  let body: Uint8Array | undefined;
  if (method !== "GET" && method !== "HEAD") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    body = new Uint8Array(Buffer.concat(chunks));
  }
  return new Request(`http://${req.headers.host ?? "127.0.0.1"}${req.url ?? "/"}`, { method, headers, body });
}

export default defineConfig(({ mode }) => {
  // Server-side code under api/ reads process.env, as it does on Vercel.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
    plugins: [react(), tailwindcss(), devApi()],
    server: { host: "127.0.0.1", port: 5173 },
    preview: { host: "127.0.0.1", port: 4173 },
  };
});
