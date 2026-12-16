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

mkdirSync("/tmp/smoke/dialer", { recursive: true });

const browser = await chromium.launch({
  executablePath: "/usr/local/bin/google-chrome",
  args: ["--no-sandbox"],
});

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") {
      console.log("BROWSER", m.type(), m.text());
    }
  });
  page.on("pageerror", (err) => {
    console.log("PAGE ERROR:", err.message);
  });

  await page.goto("http://127.0.0.1:4173/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const emailInput = await page.waitForSelector('input[type="email"]', { timeout: 10000 }).catch(() => null);
  if (emailInput) {
    await page.fill('input[type="email"]', SMOKE_EMAIL);
    await page.fill('input[type="password"]', SMOKE_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForTimeout(600);
  }

  // Click Power Dialer in sidebar → should show the picker.
  await page.click('a[href="/dialer"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: "/tmp/smoke/dialer/01-picker.png", fullPage: false });

  // Go to Leads to use Start Dialing from a smart list.
  await page.goto("http://127.0.0.1:4173/views/speed-to-lead-all");
  await page.waitForTimeout(600);
  await page.screenshot({ path: "/tmp/smoke/dialer/02-speed-to-lead.png", fullPage: false });

  // Start Dialling button
  const startBtn = await page.$('button:has-text("Start Dialling")');
  if (!startBtn) {
    console.log("ERROR: no Start Dialling button found");
  } else {
    await startBtn.click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: "/tmp/smoke/dialer/03-lead-page-with-bar.png", fullPage: false });
  }

  // Click Picked Up
  const picked = await page.$('button:has-text("Picked Up")');
  if (picked) {
    await picked.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: "/tmp/smoke/dialer/04-wrap.png", fullPage: false });
  } else {
    console.log("ERROR: no Picked Up button");
  }

  // Click Booked / Set
  const booked = await page.$('button:has-text("Booked / Set")');
  if (booked) {
    await booked.click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: "/tmp/smoke/dialer/05-countdown.png", fullPage: false });
  }

  // Wait for auto-advance to next lead
  await page.waitForTimeout(3600);
  await page.screenshot({ path: "/tmp/smoke/dialer/06-next-lead.png", fullPage: false });

  // Try No Answer on this one
  const noAnswer = await page.$('button:has-text("No Answer")');
  if (noAnswer) {
    await noAnswer.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: "/tmp/smoke/dialer/07-after-no-answer.png", fullPage: false });
  }

  // Wait advance
  await page.waitForTimeout(3600);
  await page.screenshot({ path: "/tmp/smoke/dialer/08-third-lead.png", fullPage: false });

  // Click Skip - should be blocked while ringing
  const skip = await page.$('button[title*="Picked Up"]');
  if (skip) {
    const disabled = await skip.isDisabled();
    console.log("Skip disabled while ringing:", disabled);
  }

  // Navigate away via SPA link so the module-level session survives.
  await page.locator('aside a[href="/leads"]').first().click({ force: true });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "/tmp/smoke/dialer/09-leads-page-sidebar-live.png", fullPage: false });

  // Sidebar Power Dialer should carry the badge + href that includes ?session=
  const sidebarDialerHref = await page.getAttribute('aside a[href*="/leads/"]', "href");
  console.log("Sidebar Power Dialer href:", sidebarDialerHref);

  // Click it (force past any toast overlay)
  if (sidebarDialerHref) {
    await page.locator('aside a[href*="/leads/"]').first().click({ force: true });
    await page.waitForTimeout(500);
    await page.screenshot({ path: "/tmp/smoke/dialer/10-back-to-call.png", fullPage: false });
  }

  // End session
  const endBtn = await page.$('button[title*="End session"]');
  if (endBtn) {
    await endBtn.click({ force: true });
    await page.waitForTimeout(500);
    await page.screenshot({ path: "/tmp/smoke/dialer/11-after-end.png", fullPage: false });
  }
} finally {
  await browser.close();
}
