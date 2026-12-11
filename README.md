# Scheduled Email Greeting & Notification System

An internship project for Wisflux Tech Labs. Each account has its own contacts, templates, schedules and delivery history. Express serves the vanilla HTML, CSS and JavaScript interface and runs the MongoDB-backed scheduler and SMTP worker.

## Start on this Desktop

The working folder is `C:\Users\Dhiti\OneDrive\Desktop\scheduled-email-system`. Open PowerShell in that folder. Use Node.js 24 LTS, version 24.9 or later within the 24.x line. Dependencies and the local MongoDB binary are already installed on this computer.

```powershell
cd "$env:USERPROFILE\OneDrive\Desktop\scheduled-email-system"
npm.cmd run local
```

Open [the workspace](http://localhost:3000) and select **Sign up**. Local mode generates private signing keys and runs a real single-member MongoDB replica set on loopback. Records survive restarts in `.local/database`. Keep the server running and the computer awake for scheduled work. If it is already running, open the workspace directly. To stop a background local session, run `npm.cmd run local:stop` and wait for the server to close.

On a fresh checkout, run `npm.cmd ci` first. The first local start or test run downloads a MongoDB executable and requires network access and disk space. The exported application uses `npm start` with a configured MongoDB URI. The local helper is a development dependency.

## Try a delivery

1. Upload `samples/contacts.xlsx` from **Contacts**. On an empty account the supplied file produces 298 valid contacts, eight duplicates and 14 invalid rows out of 320. Re-importing skips contacts already stored. The UI includes row numbers for the invalid records.
2. Open **Templates**, choose **Good Morning**, and preview it with one of your own contacts. You can also create a custom plain-text or sanitized HTML message.
3. In **Schedules**, choose a template, recipient set and timezone. For a small demo, pick one contact and a one-time local date and time two minutes ahead. **Send now** creates a separate immediate run.
4. Open **Delivery logs**. Queued records appear when the scheduler materializes the run. With sandbox SMTP configured, the worker records each attempt and its outcome. Open the Mailtrap inbox to verify the message and unsubscribe footer.
5. In **Birthdays**, select a template, local time and timezone, then enable the switch and save. Birthday automation starts disabled.

## Configuration

For the Render Free service settings, GitHub preparation, environment variables, and hosted SMTP connectivity check, see the [Render deployment guide](docs/render-deployment.md).

Copy `.env.example` to `.env` for your own values. Keep private values in the local file or the hosting provider's secret settings. Restart the server after a change.

| Variables | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT`, `APP_BASE_URL` | Environment, listening port and exact browser origin. The public base URL also supplies unsubscribe links. Production requires HTTPS. |
| `MONGODB_URI` | Atlas or a transaction-capable replica set for `npm start`. The local launcher supplies its own URI. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `UNSUBSCRIBE_SECRET` | Three independent, persistent random signing keys, each at least 32 characters. Local mode generates these in `.local/keys.env`. |
| `JWT_ACCESS_EXPIRY`, `JWT_REFRESH_EXPIRY` | Defaults are 15 minutes and seven days. Refresh rotates an HttpOnly cookie. Logout revokes that session. |
| `DEFAULT_TIMEZONE`, `JOBS_ENABLED` | Default `Asia/Kolkata`. Set jobs to `false` for API-only operation. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Mailtrap Email Sandbox. Default host `sandbox.smtp.mailtrap.io`, port 2525, STARTTLS. Use settings matching the sandbox integration. |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Sandbox credentials and sender address. Missing credentials leave jobs queued with zero attempts. |

**Mailtrap.** Open your Email Sandbox inbox, copy its SMTP username and password into the local environment, restart, and send one small test run. This project accepts only the sandbox SMTP host. [Mailtrap setup](https://docs.mailtrap.io/email-sandbox/setup)

**Atlas connectivity check.** Keep the local launcher on its existing `.env`. Put the Atlas driver URI in `.env.atlas` on the `MONGODB_URI=` line. Include the application database name in the URI path. The prepared Atlas file has its own signing keys, empty SMTP credentials and `JOBS_ENABLED=false`. Both private files are Git-ignored.

From the project folder, run `node scripts/verify-atlas.js`. It uses the existing Mongoose connection and schemas to initialize and verify the six collections and indexes, exercises a read transaction, checks the database user's reported roles and calls the actual Express health route on loopback. It creates no application records. If Atlas restricts role introspection, check Database Access for a single `readWrite` grant on the application database and restrict the database user to WisfluxCluster where available. [Atlas application connections](https://www.mongodb.com/docs/atlas/connect-your-application/)

**Initial hosting settings.** For a free web demo, use Node 24, build with `npm ci --omit=dev`, start with `npm start` and use `/health` as the health path. Set the Atlas URI and independent signing keys in the host's private environment, `NODE_ENV=production`, `APP_BASE_URL` to the actual public HTTPS origin and `JOBS_ENABLED=false`. Let the host supply its port. Before the first hosted check, authorize the host's outbound IP or published egress range in Atlas. Keep SMTP credentials unset until mail testing is authorized. The free-host scheduling limitations are described below.

**Administrator access.** Register the intended account first. With the local app running, use `npm.cmd run make-admin -- your-account@example.com --local`. For a configured Atlas database, omit `--local`. Log in again and select Admin. An administrator choosing User receives a personal workspace session. Public signup always creates a user.

## How the application works

| Collection | Contents |
| --- | --- |
| `users` | Identity, bcrypt password hash, role and a bounded list of hashed refresh sessions |
| `contacts` | Owner, normalized email, name, group, date-only birthday and unsubscribe state |
| `templates` | Personal message templates with type, subject and format |
| `schedules` | Recurrence, timezone, recipient selection, UTC execution times and claim state. Each account's birthday settings use one internal birthday schedule. |
| `jobs` | Durable delivery queue with message snapshots, retry times, attempts and worker leases |
| `email_logs` | Recipient and subject snapshots, outcome, attempt history and SMTP acceptance time |

Start reading at `src/app.js` for the HTTP routes and `src/models.js` for the six collections. Follow a schedule through `src/services/timing.js`, `src/jobs/scheduler.js` and `src/jobs/emailWorker.js`. The browser uses `public/js/api.js` for session restoration and `public/js/workspace.js` for navigation.

- A single minute-based poll claims due schedules. Job and log creation commit together in batches. Unique indexes and a persisted occurrence timestamp let an interrupted run resume. For ordinary recurring schedules, the scheduler catches up the most recent missed occurrence once.
- The worker claims up to 50 jobs per batch, rechecks subscription before sending and keeps a bounded attempt history. A transient error permits one initial attempt plus three retries, after 1, 5 and 15 minutes. A permanent SMTP rejection ends the delivery immediately.
- A sent status records SMTP acceptance. If the process stops after SMTP acceptance and before the database commit, the previous outcome is uncertain and recovery may produce a duplicate. Attempt history marks that uncertainty.
- Pausing or deleting a schedule stops future regular runs. Previously queued jobs continue, and logs remain available. Each Send now request can use an `Idempotency-Key` UUID. The most recent 32 keys per schedule are retained.
- Recurring times follow the chosen local timezone. A daylight-saving gap skips that occurrence, and an ambiguous time uses the earlier instant. Birthday matching ignores birth year, skips expired birthday dates and sends February 29 greetings only on February 29. A yearly unique key prevents duplicate birthday jobs.
- Uploads use the first worksheet with a 5 MB and 5,000-data-row limit. The official SheetJS CE 0.20.3 tarball is included in `vendor/` and pinned by the npm lockfile. [SheetJS installation and distribution](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/)

## Endpoints and Postman

Import `docs/greetings.postman_collection.json`. Set `baseUrl`, sign up, then log in. Postman captures the access token and relevant IDs and maintains the refresh cookie. For an upload, select the sample workbook in the multipart file field.

| Area | Endpoints |
| --- | --- |
| Public | `GET /health`, `GET /unsubscribe/:token` |
| Account | `POST /auth/signup`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` |
| Contacts | `POST /contacts/upload`, `GET /contacts`, `PATCH /contacts/:id`, `DELETE /contacts/:id`, `GET /samples/contacts.xlsx` |
| Templates | `GET /templates`, `POST /templates`, `PUT /templates/:id`, `DELETE /templates/:id`, `POST /templates/:id/preview` |
| Schedules | `GET /schedules`, `POST /schedules`, `PATCH /schedules/:id`, `DELETE /schedules/:id`, `POST /schedules/:id/send-now`, `GET /schedules/:id/stats` |
| Birthdays | `GET /birthdays/settings`, `PATCH /birthdays/settings`, `GET /birthdays/today` |
| Reporting | `GET /dashboard`, `GET /logs`, `GET /admin/summary`, `GET /admin/users`, `GET /admin/logs` |

## Phase handoff

| Phase | Result |
| --- | --- |
| 0–3 · Foundation, accounts, contacts, templates | Implemented locally, including signup defaults, role checks, Excel/CSV validation, personalized previews and signed unsubscribe links. |
| 4–6 · Scheduling, delivery and birthdays | Verified end to end. The sandbox owner confirmed both scheduled greetings and the automated birthday greeting in the Mailtrap inbox on December 11, 2026. |
| 7–9 · Interface, API and tests | Built 11 responsive pages. Both Jest suites passed with 38 tests, zero failed and zero skipped. Tests use an isolated replica set and a mock SMTP transport. |
| 10 · Deployment preparation | Express serves UI and API together, accepts the host-assigned port, initializes indexes, reports health and supports HTTPS cookies and shutdown. Public deployment is pending. |
| 11 · Local verification | Chrome checks covered signup, login, uploading the sample, editing, preview, scheduling, pause/resume, send-now, birthdays, logs, mobile navigation and administrator views. A separate MongoDB stop/start check recovered a queued record. |

Run `npm.cmd test` to repeat the automated checks. Use `npm.cmd run generate-sample` to regenerate the sample with several birthdays matching the current date. The supplied PDF, both briefs and 11 reference images are in the local `references/` folder. This project has its own local Git history.

**Deployment.** Use a long-running Node 24 web service with Atlas. Build with `npm ci --omit=dev`, start with `npm start`, set the variables above in the host's environment, and use `/health` for readiness. Verify outbound sandbox SMTP on the chosen host. Render's free web service sleeps after 15 idle minutes and blocks outbound ports 25, 465 and 587. A sleeping instance cannot run scheduled work. Railway limits SMTP to Pro and above. A continuously running free deployment with verified SMTP remains unconfirmed. [Render free-service limits](https://render.com/docs/free) · [Render environment variables](https://render.com/docs/configure-environment-variables) · [Railway outbound networking](https://docs.railway.com/networking/outbound-networking)

**Email delivery verification — complete.** Inbox search `Sandbox check 20261211-141423` identifies three messages: scheduled greetings for Mira and Arun, plus Mira’s birthday greeting. Personalization and unsubscribe handling were verified locally. Mira’s first scheduled greeting recorded `SMTP response 550`. The log retained only the code, so the exact reason is unknown. The worker marked that job failed. A manually triggered, single-recipient recovery schedule delivered Mira’s greeting and produced a separate sent record. The original failed record remains as history.

**Local background processing.** Normal local operation was restored with `JOBS_ENABLED=true` and Mailtrap Email Sandbox. Before restart, all four schedules were inactive, all four jobs were terminal (three sent, one failed), and there were no manual requests or unfinished occurrences. For future restarts after a pause, review all workspaces again. Previously queued jobs survive schedule pauses. The worker processes up to 50 jobs per batch and can run multiple batches against the same monthly quota.

**Atlas verification.** Atlas confirmed the authenticated user was `wisflux_app` with a single role, `readWrite` on `greetings`. The six collections and their 17 indexes (including six default `_id` indexes), a transactional read and the Express health endpoint all passed. Jobs and SMTP were disabled during the check. Rerun `node scripts/verify-atlas.js` after future credential or schema changes.

**Remaining submission work for December 11–12.** Verify the chosen public host with your approval, including persistent scheduling, outbound sandbox SMTP and public HTTPS unsubscribe links. Connect your existing GitHub repository and share it when ready. Record the five-minute demonstration using a small recipient selection and the sandbox delivery log.
