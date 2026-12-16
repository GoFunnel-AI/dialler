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

const widths = [1280, 1440, 1920];
const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  args: ["--no-sandbox"],
});

try {
  for (const w of widths) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 820 } });
    const page = await ctx.newPage();
    await page.goto("http://127.0.0.1:4173/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    // Sign in if asked.
    const emailInput = await page.waitForSelector('input[type="email"]', { timeout: 10000 }).catch(() => null);
    if (emailInput) {
      await page.fill('input[type="email"]', SMOKE_EMAIL);
      await page.fill('input[type="password"]', SMOKE_PASSWORD);
      await page.click('button[type="submit"]');
      await page.waitForTimeout(700);
    }
    // Land on leads (so the top bar is visible, not the dialer).
    await page.goto(`http://127.0.0.1:4173/leads`);
    await page.waitForTimeout(600);
    // Hide notification stack so it doesn't get in the way of the ticker screenshots.
    await page.addStyleTag({ content: `.fixed.right-4.top-\\[72px\\] { display: none !important; }` });
    const full = `/tmp/smoke/ticker/${w}-full.png`;
    await page.screenshot({ path: full });
    // Clip just the top bar for Raff.
    const header = await page.locator("header.glass-pane").first();
    const box = await header.boundingBox();
    if (box) {
      await page.screenshot({
        path: `/tmp/smoke/ticker/${w}-topbar.png`,
        clip: { x: 0, y: 0, width: w, height: Math.ceil(box.y + box.height + 20) },
      });
    }
    console.log(w, "ok");
    await ctx.close();
  }
} finally {
  await browser.close();
}
