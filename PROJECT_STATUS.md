# FORM project status

## Release

- FORM 1.2 release branch is `feature/form-v1.2`. Production Pages publishes the root of `main`.
- iPhone foreground test delivery passed on Worker 0.1.1. The owner confirmed the real “Your notifications are working.” banner and push service HTTP 201. That version fixed HTTP 500 by using Workers `fetch` with manual redirects for requests encrypted and signed by `web-push`. Its deployed version was `1e2c797d-c531-4dfb-9f24-213747874480`.
- FORM 1.2 was published to GitHub Pages from `948d264`. The production browser smoke test loaded all five meal cards and activated service worker cache `form-v1.2`. Production Worker 0.2.0 is Cloudflare version `cb72be4d-5262-4aa9-8895-0a846eab83a7`, deployed from `01835f3`. Production health and unauthenticated request rejection passed. Closed-app, locked-screen and notification-tap tests on the physical iPhone are pending.

## Architecture and completed work

- Static HTML, CSS and JavaScript on GitHub Pages. Today combines the existing fitness and mobility program, gym selection, five meal cards, progress and an after-midnight bedtime assigned to the previous routine. Selecting a gym window changes the lift and dinner times. Meal times can be edited independently of reminder overrides.
- Nutrition estimates use one ingredient and recipe model. Daily records keep planned portions, consumed fractions, recipe versions, nutrient snapshots and notes. Settings can correct ingredient values and build a copyable, week-based grocery checklist. Cooked recipe quantities are marked, and the list uses no raw-yield assumptions. Breakfast and dinner reference differences are visible where material. For example, the default scramble is about 830 kcal and 73 g protein, and the tacos about 1,040 kcal and 77 g protein. The editable Bravo serving starts at 150 g cooked. Its nutrient values and the chocolate chip label serving weight are still unverified.
- Supplement choices are in Settings and actual doses live on the relevant activity. Whey uses the supplied verified label and counts once. Actual pre-workout consumption reduces the standalone creatine target, and any already recorded dose remains fixed. Optional supplements stay out of daily completion and use the existing activity reminders. The grocery list includes planned replenishment. The morning omega-3 checkbox starts available and can be disabled.
- History, personal notes, nutrition and supplement records use the existing `form-v1` localStorage key and export together. The existing `form-notification-token` pairing persists across the update.
- The Worker uses the existing subscription and signing keys. It authenticates `/key`, `/register`, `/test`, `/sync` and `/deregister`. Sync keeps the device timezone, reminder preferences, gym window, activity completion flags and snooze deadlines only. Logs use fixed stage labels, sanitized diagnostics and push HTTP status. The Worker remains reachable at its workers.dev address with preview URLs disabled.

## D1 and reminder behavior

- `0001_device.sql` baselines the existing table using `CREATE TABLE IF NOT EXISTS`. `0002_reminders.sql` adds schedule state and a delivery ledger. Both migrations ran in production. A read-only check confirmed the existing registration survived and there were zero schedule or delivery rows immediately after migration. Deregistration or a 404/410 push response removes the paired subscription and its schedule. Ledger entries expire after three days.
- A minute cron checks the local wall clock in the last synced IANA timezone. Regular reminders use one key per routine date and activity. A repeated fall-back minute uses the same key, and a nonexistent spring-forward minute is skipped. Each run looks back two minutes and considers at most three due reminders. Explicit 15- and 30-minute snoozes have separate delivery keys. The Worker retries a 429 or 5xx once within the due window and leaves ambiguous transport failures claimed to avoid duplicates.
- Automatic reminders are off for each device until explicitly enabled in Settings. Fitness and nutrition can be toggled separately. Pause stops reminders for 24 hours unless resumed early. Changing a gym window updates pending gym and dinner reminders. A regular reminder already sent remains counted for the day.
- Offline changes sync when FORM is open and connectivity returns. Until they reach the Worker, the previous schedule still applies. After travel, reopening FORM updates its timezone. Without a selected gym window, lifting days remind the user to choose a window and dinner uses the earlier time.

## Validation

- Node 22.21.1 and Wrangler 4.169.1. Twelve automated tests cover weekdays, DST, completion suppression, snoozing, claim concurrency, retries, expiry, authenticated minimal sync, migrations, meals and supplement calculations.
- A browser test at 390 px verified timeline changes, legacy notes and pairing, partial meals, creatine history, offline startup and queued completion sync. A second browser test verified activity links, custom text escaping, grocery persistence and replenishment.
- Wrangler dry-run and local D1 migrations passed. In the bundled Workers runtime, test and scheduled payloads decrypted successfully at a mocked endpoint. The scheduler sent a reminder only after opt-in and suppressed a duplicate. The test path preserved cooldown, redirect refusal and expiry cleanup.
- Production Worker 0.2.0 logged push service HTTP 201 for a test request after release. D1 also confirmed that the device synced its reminder opt-in. The iPhone display of this release's pushes is awaiting owner confirmation.

## Next steps

1. On the installed iPhone app, open Settings and confirm the existing pairing. Send a test push after updating.
2. When ready for automated delivery, enable automatic reminders and assign one incomplete activity a reminder a few minutes ahead. Wait for **Last synced**, close FORM, lock the phone and check for the alert. Tap it to verify the correct activity opens, then restore the intended reminder time.
