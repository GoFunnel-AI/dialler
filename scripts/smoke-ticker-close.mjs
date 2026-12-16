import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

// Dev-only script. Credentials are not stored in the repo; set them in the
// shell before running, e.g. SMOKE_EMAIL=you@yourdomain SMOKE_PASSWORD=...
const SMOKE_EMAIL = process.env.SMOKE_EMAIL;
const SMOKE_PASSWORD = process.env.SMOKE_PASSWORD;
if (!SMOKE_EMAIL || !SMOKE_PASSWORD) {
  console.error("Set SMOKE_EMAIL and SMOKE_PASSWORD before running this script.");
  process.exit(2);
}

mkdirSync("/tmp/smoke/ticker", { recursive: true });

const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  args: ["--no-sandbox"],
});

async function cap(w, h, name) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:4173/");
  const emailInput = await page.waitForSelector('input[type="email"]', { timeout: 5000 }).catch(() => null);
  if (emailInput) {
    await page.fill('input[type="email"]', SMOKE_EMAIL);
    await page.fill('input[type="password"]', SMOKE_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(600);
  const ticker = await page.locator('[aria-label*="Team performance ticker"]').first();
  await ticker.screenshot({ path: `/tmp/smoke/ticker/${name}.png` });
  console.log(name, "ok");
  await ctx.close();
}

await cap(1440, 900, "1440-ticker-close");
await cap(1280, 800, "1280-ticker-close");
await cap(1920, 1080, "1920-ticker-close");

await browser.close();
