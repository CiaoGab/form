# FORM project status

## Architecture

- GitHub Pages serves the HTML, notification settings and service worker for the installed iPhone PWA. The service worker displays pushes and opens or focuses FORM when tapped. Workout history, completion state and notes are stored in the browser under `form-v1`. The pairing token is stored under `form-notification-token`.
- The Cloudflare Worker exposes `GET /health` and authenticated `GET /key`, `POST /register` and `POST /test`. D1 stores one subscription, its device timezone and a 30-second test cooldown. The Worker removes a saved subscription when its push service returns 404 or 410. The Settings disable button unsubscribes in the browser and clears the local pairing token. Server-side deregistration is pending.
- The Worker uses the installed `web-push` library for payload encryption and VAPID signing, then sends the generated request using Workers `fetch`. Workers secrets supply the signing keys and pairing credential. Personal notes stay on the device.

## Push delivery

- Frontend baseline: `0f196cb`, service worker cache `form-v1.1`.
- Production Worker `0.1.1` runs Cloudflare version `1e2c797d-c531-4dfb-9f24-213747874480`, deployed from `23a8157` on `fix/push-delivery`. Production `/health` reports `scheduler: false`. An unauthenticated `/key` request returns HTTP 401.
- Previous production Worker: `0.1.0`, Cloudflare version `9757bf6e-fdb4-4a18-b19e-3695aadfb1b7`.
- A metadata-only remote D1 read confirmed a registered row with valid subscription JSON, a device timezone and a recorded test attempt. The query made zero writes.
- Wrangler's bundled Worker reproduced the HTTP 500 with a synthetic subscription. The runtime rejected `redirect: 'error'` after successful request generation. Worker `0.1.1` uses `redirect: 'manual'` and treats a 3xx response as a failed push. Logs report fixed stage labels, recognized error messages, numeric stack locations and the push service HTTP status.
- Local validation used Node.js `22.21.1` and Wrangler `4.169.1`. Syntax checks, installed dependency checks and the deployment dry-run passed. A local Workers test with a mocked push service verified payload decryption, a 201 response, cooldown enforcement, redirect handling and 410 cleanup. A synthetic invalid key reproduced the `test.generate` log with a recognized message and numeric stack frames.
- Physical iPhone delivery is pending. Automated reminders are disabled.

## Next steps

1. From `backend/`, run `node node_modules/wrangler/bin/wrangler.js tail form-notifications --format pretty --method POST`. Open the installed FORM app on the iPhone, go to Settings and tap **Send test notification**. Match the `FORM push response` status in the tail to the test, and confirm that the notification is visible on the iPhone.
2. After physical delivery is confirmed, implement the schedule below in the device timezone. Sync only reminder state needed by the Worker, including completion flags and the selected gym window. Add deduplication, server-side deregistration and expired-subscription handling. Verify that changing windows cancels the prior reminder and that the installed PWA receives alerts while closed.

| Local time | Reminder | Days or condition |
| --- | --- | --- |
| 8:45 AM | Wake up and hydrate | Daily |
| 9:00 AM | Cardio | Monday–Saturday |
| 9:20 AM | Mobility | Daily |
| 10:00 AM | Select gym window | Monday Upper A, Tuesday Lower A, Thursday Upper B, Friday Lower B |
| 11:15 AM | Midday gym | Selected midday window |
| 6:45 PM | Evening gym | Selected evening window |
| 9:00 PM | Evening walk | If incomplete |
| 11:45 PM | Wind down | Daily |
