# Deploy the Wisflux assignment to Render Free

The repository includes a Blueprint for one free Node web service. The first hosted run serves the UI and API with the scheduler and email worker paused. The local Desktop app has its own configuration.

## 1. Prepare the GitHub branch

The GitHub repository is [Dhitimahajan/Scheduled-Email-Greeting-Notification-System](https://github.com/Dhitimahajan/Scheduled-Email-Greeting-Notification-System). At inspection, its only branch, `main`, had a single initial commit, `fd6c46b`, containing only a README. The Desktop project's `main` has independent history and no named remote.

Before an approved push, review and commit the intended local source and deployment files, add the verified repository as `origin`, fetch `origin/main`, and merge it using `git merge --allow-unrelated-histories origin/main`. Resolve the README conflict by preserving the project instructions and the remote repository title. Review the merged diff and run the secret check again. A normal `git push -u origin main` then preserves both histories. Check the remote head again in case it has changed since inspection.

## 2. Create the free service after deployment approval

1. In Render, choose **New → Blueprint** and connect the GitHub repository above. Select the merged `main` branch and the root `render.yaml`.
2. Review the proposed resources: one **Web Service**, runtime **Node**, plan **Free**, no extra worker, disk or database. Confirm the region before creation. Automatic deploys are off. Applying the Blueprint **starts the initial deployment**, so wait for approval before applying it.
3. In the Blueprint prompts, enter the four private values below from the private Atlas configuration. Keep these in Render's environment settings. Enter only the values, without the variable name or wrapping quotes.
4. Authorize the service's outbound IP ranges in **Atlas → Network Access**. Render publishes regional ranges. Once the service exists, its dashboard shows the exact ranges under **Connect → Outbound**. Preserve your current development IP entry. If the first deploy starts before the ranges are allowed, add them and manually deploy the same commit again. [Render outbound IP addresses](https://render.com/docs/outbound-ip-addresses)
5. Check that the deploy log reports **Database connected and indexes ready** and **Listening**. Open the assigned HTTPS URL, then its `/health` path. Expect HTTP 200, `success: true`, `database: "connected"` and initially `smtpConfigured: false`. Check the login page in the same origin. A healthy status confirms application/database readiness; SMTP has a separate check below.

### Service commands

| Setting | Value |
| --- | --- |
| Root directory | Repository root; leave the dashboard field blank |
| Node | `>=24.9.0 <25` from `package.json`; the local smoke check used 24.20.0 |
| Build | `npm ci --omit=dev` |
| Start | `APP_BASE_URL="${APP_BASE_URL:-$RENDER_EXTERNAL_URL}" npm start` |
| Health check | `/health` |
| Automatic deploys | Off |

The build installs the locked production dependencies, including the tracked SheetJS tarball. Express serves the existing frontend directly. The start command uses Render's assigned HTTPS URL by default and respects an explicitly configured custom origin. Render supplies `PORT`; production binds to `0.0.0.0`. [Render Node version selection](https://render.com/docs/node-version) · [Render environment variables](https://render.com/docs/environment-variables)

### Environment variables

| Variable | First deployment |
| --- | --- |
| `MONGODB_URI` | **Private.** Use the verified Atlas SRV URI for `wisflux_app` with `/greetings` in the path. |
| `JWT_ACCESS_SECRET` | **Private.** Use the rotated Atlas access-token signing key. |
| `JWT_REFRESH_SECRET` | **Private.** Use the distinct rotated Atlas refresh-token signing key. |
| `UNSUBSCRIBE_SECRET` | **Private.** Use the rotated Atlas unsubscribe signing key. Keep the signing keys stable across redeploys. |
| `NODE_ENV` | `production` (Blueprint) |
| `JOBS_ENABLED` | `false` (Blueprint, applies to both scheduler and worker) |
| `DEFAULT_TIMEZONE` | `Asia/Kolkata` (Blueprint) |
| `APP_BASE_URL` | The start command sets it to Render's assigned HTTPS origin. For a custom domain, explicitly supply the actual HTTPS origin. |
| `PORT`, `RENDER_EXTERNAL_URL` | Supplied by Render. |
| `JWT_ACCESS_EXPIRY`, `JWT_REFRESH_EXPIRY` | Optional. Application defaults are `15m` and `7d`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Leave unset for the first deployment. Add the sandbox settings only for a separately approved hosted connectivity check. |

## 3. Verify hosted SMTP without sending email

Render Free blocks outbound ports **25, 465 and 587**. Mailtrap Email Sandbox supports **2525**. Render does not list 2525 among its blocked ports; successful authentication from the chosen service must still be tested. Free web services have neither dashboard shell access nor one-off jobs. [Render free-service restrictions](https://render.com/docs/free) · [Mailtrap sandbox SMTP integration](https://docs.mailtrap.io/email-sandbox/setup/sandbox-smtp-integration)

1. Keep `JOBS_ENABLED=false`. Set `SMTP_HOST=sandbox.smtp.mailtrap.io`, `SMTP_PORT=2525`, `SMTP_SECURE=false` (the transporter requires STARTTLS), and the sandbox `SMTP_USER` and `SMTP_PASS` in Render. For later sandbox sends, use `SMTP_FROM=Wisflux Greetings <greetings@example.com>`.
2. For one approved deployment, prepend `node scripts/verify-sandbox-smtp.js &&` to the normal start command. For a Blueprint-managed service, apply that change through its Blueprint. The probe authenticates using Nodemailer’s `verify()`; it never calls `sendMail()`. A failure exits before Express starts.
3. Inspect Render's logs for the success message, restore the normal start command, and redeploy. If the probe failed, keep jobs paused and retain the working API-only configuration. `smtpConfigured: true` in health means credentials are present; it does not prove connectivity.
4. Even after the probe succeeds, review **the Atlas database** for queued/retrying/processing jobs, active schedules, and pending manual runs before any separately approved change to `JOBS_ENABLED=true`. A local queue check covers a different database.

**Scheduler limitation.** Render Free spins down a web service after 15 minutes without inbound traffic. During sleep, neither in-process cron task runs. Atlas retains schedules and queued jobs, and the app applies its catch-up policy when awake. Free hosting is suitable for an interactive demonstration; it cannot guarantee on-time unattended greetings. [Render free-service limits](https://render.com/docs/free)
