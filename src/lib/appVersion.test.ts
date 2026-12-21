import { test } from "node:test";
import assert from "node:assert/strict";
import { bundleFromHtml } from "./appVersion";

test("bundleFromHtml finds the built main script", () => {
  const html = `<!doctype html><html><head>
    <script type="module" crossorigin src="/assets/index-CHtNXSsg.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/vendor-AbC123.js">
    <link rel="stylesheet" crossorigin href="/assets/index-Dx9.css">
  </head><body><div id="root"></div></body></html>`;
  assert.equal(bundleFromHtml(html), "/assets/index-CHtNXSsg.js");
});

test("bundleFromHtml gives null for the dev server page or an error page", () => {
  assert.equal(bundleFromHtml(`<script type="module" src="/src/main.tsx"></script>`), null);
  assert.equal(bundleFromHtml("<html><body>Not found</body></html>"), null);
});
