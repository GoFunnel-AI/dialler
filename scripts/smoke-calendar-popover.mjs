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

mkdirSync("/tmp/smoke/calpop", { recursive: true });

const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  args: ["--no-sandbox"],
});

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:4173/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const emailInput = await page.waitForSelector('input[type="email"]', { timeout: 10000 }).catch(() => null);
  if (emailInput) {
    await page.fill('input[type="email"]', SMOKE_EMAIL);
    await page.fill('input[type="password"]', SMOKE_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForTimeout(700);
  }
  await page.goto("http://127.0.0.1:4173/calendar");
  await page.waitForTimeout(1000);
  await page.screenshot({ path: "/tmp/smoke/calpop/calendar-initial.png", fullPage: false });

  // Event buttons are the clickable absolutely-positioned bars inside the grid.
  const evts = page.locator('main button[type="button"][style*="position: absolute"]');
  const n = await evts.count();
  console.log("event buttons:", n);
  if (n > 0) {
    // Click a Demo Booked event (lead-booking type) - find one with status text.
    const bookings = page.locator('button[type="button"]:has-text("Demo Booked")');
    const bn = await bookings.count();
    console.log("booking buttons:", bn);
    if (bn > 0) {
      await bookings.nth(0).scrollIntoViewIfNeeded();
      await bookings.nth(0).click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: "/tmp/smoke/calpop/popover-booking.png", fullPage: false });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);

      // Pick an edge-case one near the right side.
      const last = Math.min(bn - 1, bn - 1);
      await bookings.nth(last).scrollIntoViewIfNeeded();
      await bookings.nth(last).click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: "/tmp/smoke/calpop/popover-booking-edge.png", fullPage: false });
      await page.keyboard.press("Escape");
    }
    // Block event
    const blocks = page.locator('button[type="button"]:has-text("Block")');
    const kn = await blocks.count();
    console.log("block buttons:", kn);
    if (kn > 0) {
      await blocks.nth(0).scrollIntoViewIfNeeded();
      await blocks.nth(0).click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: "/tmp/smoke/calpop/popover-block.png", fullPage: false });
      await page.keyboard.press("Escape");
    }
    // Switch to Closer View
    await page.waitForTimeout(300);
    await page.locator("button", { hasText: "Closer View" }).first().click().catch(() => {});
    await page.waitForTimeout(500);
    await page.screenshot({ path: "/tmp/smoke/calpop/closer-view.png", fullPage: false });
  }
} finally {
  await browser.close();
}
