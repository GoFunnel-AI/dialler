import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
mkdirSync("/tmp/smoke/top", { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/local/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1480, height: 950 } });
const page = await ctx.newPage();
try {
  await page.goto("http://127.0.0.1:5173/");
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload();
  const email = await page.waitForSelector('input[type="email"]', { timeout: 10000 }).catch(() => null);
  if (email) {
    await page.fill('input[type="email"]', "raff@licenseandscale.com");
    await page.fill('input[type="password"]', "demo");
    await page.click('button[type="submit"]');
    await page.waitForTimeout(800);
  }
  await page.waitForTimeout(2500);
  await page.screenshot({ path: "/tmp/smoke/top/01-full.png" });
  console.log("01-full");

  // Close-up of the notifications stack
  const stack = await page.locator('div.pointer-events-none.fixed.right-4.top-\\[72px\\]').first().boundingBox();
  if (stack) {
    await page.screenshot({
      path: "/tmp/smoke/top/02-notifications.png",
      clip: { x: Math.max(0, stack.x - 20), y: Math.max(0, stack.y - 10), width: Math.min(1480 - Math.max(0, stack.x - 20), stack.width + 40), height: stack.height + 20 },
    });
    console.log("02-notifications");
  }

  // Full header
  await page.screenshot({ path: "/tmp/smoke/top/03-header.png", clip: { x: 0, y: 0, width: 1480, height: 95 } });
  console.log("03-header");

  // Count notification kinds in state
  const summary = await page.evaluate(() => {
    const raw = localStorage.getItem("license-scale-crm-v1");
    if (!raw) return { kinds: [] };
    const parsed = JSON.parse(raw);
    return { kinds: (parsed.notifications || []).map((n) => n.kind) };
  });
  console.log("notification kinds:", JSON.stringify(summary.kinds));

  // Also, check that Summit popup element is not present
  const summitCount = await page.locator('text=Setter Summit').count();
  console.log(`setterSummitCount=${summitCount}`);
} finally { await browser.close(); }
