---
name: smoke
description: Test your own change in the real app in a headless browser before shipping it. A test table first, then one screenshot per row, each marked passed, failed or not checked. Use before every PR and whenever the owner asks you to test something yourself.
---

# Smoke: test your own change in the browser

Prove each feature in your change works in the real app before `ship-change`. The owner should never be the first to find a
broken button.

## 1. Plan first

Write this table before you build anything:

| # | Feature | Screen | Action | What the owner should see |
|---|---|---|---|---|

- One row per thing a person can do. Include the mistakes people make: a typo, an empty field, changing their mind.
- Add the reverse action for every state change (pause/resume, archive/restore, connect/disconnect).
- Add a restart of the app when the change touches saved data: the data must still be there.
- A change with nothing visible (refactor, tests, docs): say so and stop. Don't start the app.

## 2. Start your own copy of the app

- From your own worktree, on your own port block (from your prompt, written in your `NEXT.md` row).
- Its own data folder or test database, filled with fake data that looks real. Never the live database or anyone's real
  data. Fake phone numbers only from 555-0100 to 555-0199.
- Outside services in test or sandbox mode only (a Twilio trial account that can only call the owner's own number, test
  payments, a test Slack workspace).
- Reuse your running copy between rounds. Never drive another chat's copy or the live app.

## 3. Drive it

- Headless browser (for example Playwright), desktop size 1440x900, the way the real user would: click, type, make a typo,
  undo.
- One screenshot per row, saved in your scratch folder (`<scratch>/smoke/<branch>/<row>.png`), never in the repo.
- **Open and look at every screenshot.** A page that loads but shows an error, an empty table or cut-off text is a fail.
- Watch the browser console and the server log while you go: an error there is a fail even if the screen looks fine.
- **Never** call, text, email or message anyone except the owner's own verified number on a Twilio trial account (or a
  sandbox), pay, or delete anything on a live account. On a live account, stop at the button.

## 4. Report

The same table with a result column: **passed**, **failed: what you saw**, or **not checked: why**.

- A failure goes back to the build; fix it and run the row again. The same failure twice means change the approach.
- Keep your copy running until `ship-change` is done, then stop only the processes you started.
- A class C change, or a new screen the owner asked to see: give the owner the link to your running copy and keep it up
  until they're done.
