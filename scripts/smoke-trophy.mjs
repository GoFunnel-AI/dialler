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

mkdirSync("/tmp/smoke/trophy", { recursive: true });

const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  args: ["--no-sandbox"],
});

async function cap(w, h, name, forceRank) {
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
  await page.waitForTimeout(400);
  if (forceRank != null) {
    // Mutate the trophy number for a visual test — we just rewrite the text node
    await page.evaluate((r) => {
      const svgs = document.querySelectorAll('[aria-label*="Rank"] svg text');
      svgs.forEach((n) => (n.textContent = String(r)));
    }, forceRank);
    await page.waitForTimeout(100);
  }
  const trophy = await page.locator('[aria-label*="Rank"]').first();
  await trophy.screenshot({ path: `/tmp/smoke/trophy/${name}.png` });
  console.log(name, "ok");
  await ctx.close();
}

// Capture the trophy at each color tier (we can only screenshot actual rank
// and not change the gradient tier here, but this shows the real rendering
// of the trophy at rank 2).
await cap(1440, 900, "trophy-rank2", null);

await browser.close();
