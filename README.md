# Scheduled Email Greeting & Notification System 1

A full-stack application for managing contacts, creating personalized email templates, and automating scheduled greetings and notifications. Developed as an internship assignment for **Wisflux Tech Labs**.

![Node.js](https://img.shields.io/badge/Node.js-24-43853D?style=flat-square) ![Express](https://img.shields.io/badge/Express-5-333333?style=flat-square) ![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?style=flat-square) ![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?style=flat-square)

**[Live application](https://wisflux-email-greetings.onrender.com/)** · [Health endpoint](https://wisflux-email-greetings.onrender.com/health) · [Sample Excel file](samples/contacts.xlsx) · [Demo Excel file](samples/demo_contacts.xlsx) · [Postman collection](docs/greetings.postman_collection.json)

## Features

- User authentication with JWT, password hashing and role-based access.
- Excel/CSV contact import with validation, duplicate detection, search and subscription management.
- Reusable text/HTML templates with personalized placeholders and previews.
- Daily, weekly and one-time scheduling with timezone support, pause/resume and Send Now.
- Persistent email queue, automatic retries and delivery logs with filters.
- Admin dashboard, registered users and system-wide delivery history.
- **Bonus:** Automatic birthday greetings and cloud deployment, both verified on the live application.

## Sample Files and API Documentation

| Resource | Description | Download |
|---|---|---|
| `contacts.xlsx` | Original 320-row testing workbook for import and validation. | [Download Excel](https://raw.githubusercontent.com/Dhitimahajan/Scheduled-Email-Greeting-Notification-System/main/samples/contacts.xlsx) |
| `demo_contacts.xlsx` | Smaller workbook used in the project demonstration. | [Download Demo Excel](https://raw.githubusercontent.com/Dhitimahajan/Scheduled-Email-Greeting-Notification-System/main/samples/demo_contacts.xlsx) |
| `greetings.postman_collection.json` | REST API documentation and testing collection. | [Download Postman Collection](https://raw.githubusercontent.com/Dhitimahajan/Scheduled-Email-Greeting-Notification-System/main/docs/greetings.postman_collection.json) |

The Excel workbooks belong in `samples/` and the Postman collection in `docs/`. The demo video is provided separately with the assignment submission.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | HTML5, CSS3, JavaScript, Fetch API |
| Backend | Node.js 24, Express.js 5 |
| Database | MongoDB, Mongoose, MongoDB Atlas |
| Authentication | bcrypt, JWT, HttpOnly refresh cookies |
| Spreadsheet import | Multer, SheetJS (xlsx) |
| Scheduling and email | node-cron, Luxon, Nodemailer, Mailtrap Email Sandbox |
| Validation and logging | Joi, Helmet, express-rate-limit, sanitize-html, Winston |
| Testing and deployment | Jest, Supertest, mongodb-memory-server-core, Render |

## Architecture Notes

```mermaid
flowchart TD
    U[User / Admin] --> F[HTML, CSS, JavaScript]
    F -->|REST API| A[Express]
    A --> DB[(MongoDB)]
    S[Scheduler: every minute] -->|Read schedules and create jobs| DB
    W[Worker: every 5 seconds] -->|Claim jobs| DB
    W --> N[Nodemailer]
    N --> M[Mailtrap Sandbox]
    W -->|Store delivery outcomes| DB
    DB -->|Delivery history| A
```

Express serves the frontend and REST API. The scheduler and email worker are separate logical modules within the same Node.js process. The scheduler creates persistent jobs for eligible recipients; the worker personalizes messages, checks subscription status, sends emails and records outcomes. Transactions, unique indexes and processing leases reduce duplicate jobs and support recovery.

Temporary failures are retried after **1, 5 and 15 minutes**, for a maximum of four attempts. Permanent SMTP 5xx failures and exhausted retries terminate the job.

### Database

| Collection | Purpose |
| --- | --- |
| `users` | Accounts, password hashes, roles and refresh-session state |
| `contacts` | Recipients, birthdays, groups and subscriptions |
| `templates` | Reusable subjects and message bodies |
| `schedules` | Recurrence, recipients, timezone and next run |
| `jobs` | Persistent delivery queue and retry state |
| `email_logs` | Delivery outcomes, errors and attempt history |

### Project Structure

```text
src/
  routes/       # REST endpoints and request handlers
  services/     # Import, rendering and scheduling logic
  jobs/         # Scheduler and email worker
  models.js     # Database schemas and indexes
  http.js       # Shared HTTP utilities and middleware
  app.js        # Express application
  server.js     # Startup and background processing
public/         # Frontend pages, styles and scripts
scripts/        # Local setup, admin promotion and verification
samples/        # Original and demo Excel workbooks
docs/          # Postman collection
tests/         # Automated tests
vendor/         # Bundled SheetJS dependency
render.yaml     # Hosting configuration
.env.example    # Environment reference
```

The compact structure groups controllers in route modules and shared utilities in `http.js`. Joi validates requests, Winston handles logging, and a central error handler returns consistent `{ success, data, message }` responses.

## Setup Steps

**Prerequisites:** Node.js 24.9+ within the 24.x series, npm, Git, internet access for first-time dependency/database downloads, and Mailtrap Sandbox credentials.

### 1. Clone and install

```bash
git clone https://github.com/Dhitimahajan/Scheduled-Email-Greeting-Notification-System.git
cd Scheduled-Email-Greeting-Notification-System
npm ci
```

### 2. Configure local environment

Create a private `.env` file in the project root:

```dotenv
SMTP_HOST=sandbox.smtp.mailtrap.io
SMTP_PORT=2525
SMTP_SECURE=false
SMTP_USER=your_sandbox_username
SMTP_PASS=your_sandbox_password
SMTP_FROM="Wisflux Greetings <greetings@example.com>"
JOBS_ENABLED=false
```

Use the credentials from Mailtrap's Sandbox SMTP integration, not your Mailtrap account password. Enable `JOBS_ENABLED=true` after verifying credentials and checking for unintended queued jobs or active schedules.

### 3. Run locally

```bash
npm run local
```

Open [http://localhost:3000](http://localhost:3000). The local helper provisions a real single-member MongoDB replica set and retains data under `.local/`; a separate MongoDB installation is not required. Stop with `npm run local:stop`. On Windows, use `npm.cmd` if PowerShell blocks npm scripts.

### 4. Create an administrator

Register an account through signup, then run while the local database is running:

```bash
npm run make-admin -- registered@example.com --local
```

Use your registered email and log in again as Admin. Public signup cannot grant administrator privileges. For an Atlas-backed account, with a private `.env.atlas` containing the correct cloud URI, run `node --env-file=.env.atlas scripts/admin.js registered@example.com` from the project root.

## Environment Variables

See [`.env.example`](.env.example) for the configuration reference. For an external database, use `npm start` with the configured environment instead of `npm run local`.

| Variable | Purpose / example |
| --- | --- |
| `NODE_ENV` | `development` or `production` |
| `PORT` | HTTP port; default `3000` |
| `MONGODB_URI` | Transaction-capable MongoDB connection URI |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Independent token-signing secrets |
| `JWT_ACCESS_EXPIRY`, `JWT_REFRESH_EXPIRY` | `15m`, `7d` |
| `UNSUBSCRIBE_SECRET` | Independent unsubscribe-signing secret |
| `APP_BASE_URL` | Local or public HTTPS application origin |
| `DEFAULT_TIMEZONE` | `Asia/Kolkata` |
| `JOBS_ENABLED` | Enable or disable background processing |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Sandbox host, `2525`, `false` (STARTTLS) |
| `SMTP_USER`, `SMTP_PASS` | Private sandbox credentials |
| `SMTP_FROM` | Sender name and email |

Generate independent cryptographically random signing secrets of at least 32 characters. Never commit credentials, `.env`, `.env.atlas` or local database files.

## Usage and API Documentation

1. Sign up and upload the [sample Excel workbook](samples/contacts.xlsx), containing 320 data rows with malformed emails, duplicates and invalid birthdays for validation testing.
2. Create a template using `{{name}}`, `{{email}}`, `{{date}}` or `{{group}}` placeholders.
3. Choose recipients, frequency, time and timezone; save the schedule.
4. Confirm sandbox receipt and review delivery logs. Use fictional recipients and small batches for delivery tests.
5. Enable birthday automation from the Birthdays page when needed.

Import the [Postman collection](docs/greetings.postman_collection.json) and configure its base URL and authentication variables. The REST API covers authentication, contacts, templates, schedules, birthdays, delivery logs, unsubscribe and administration.

## Testing and Verification

```bash
npm test
```

**38/38 automated tests passed** (reported 11 December 2026): 20 API/integration tests and 18 core logic tests covering authentication, authorization, spreadsheet parsing, next-run calculations, personalization, retries and other core workflows. Tests use an isolated MongoDB replica set and mocked SMTP. Local sandbox delivery was also verified separately.

### Live verification — 12 December 2026

| Workflow | Result |
| --- | --- |
| Signup, login and dashboard | Passed |
| CSV import | 4 rows: 2 inserted, 1 duplicate, 1 invalid |
| Template creation and personalization | Passed |
| One-time scheduling and actual sandbox delivery | `Hello, Arun!` received at 11:50 AM IST |
| Automatic birthday delivery | `Happy Birthday, Mira!` received at 11:57 AM IST |
| Delivery logs | Both manual test deliveries sent on first attempt |
| Admin access, registered users and system-wide logs | Passed |

The admin dashboard showed three successful hosted deliveries in total, zero pending and zero failed at review. These are session-specific results. Hosted XLSX import, recurring schedules, Send Now, unsubscribe action, filters, cross-account isolation and failure/retry scenarios were not exhaustively retested in the manual hosted session.

## Deployment

The application is deployed on **Render Free** with **MongoDB Atlas (M0, Mumbai)** using `render.yaml`. Atlas connectivity and SMTP on port 2525 with STARTTLS were verified, including actual scheduled and birthday email delivery to Mailtrap Sandbox.

To reproduce deployment, connect the repository to Render using the Blueprint, supply private environment variables, allow Render's outbound IP ranges in Atlas, configure the public HTTPS base URL and verify `/health`. Keep jobs disabled until SMTP and queue safety are confirmed.

## Assumptions and Known Limitations

- Mailtrap Sandbox captures test messages; this is not a production bulk-email service or real inbox delivery system.
- Render Free sleeps after inactivity; scheduled delivery is not guaranteed while the service is asleep.
- MongoDB transactions require a replica set or compatible cluster. Local and Atlas databases are separate.
- After downtime, recurring schedules process the latest missed occurrence rather than replaying the entire backlog; expired birthday occurrences are skipped.
- Pausing a schedule does not cancel already queued jobs. The 50-job batch limit does not enforce the email quota.
- February 29 birthdays match only on February 29. Nonexistent local recurring times are skipped; ambiguous times use the earlier occurrence.
- A crash between SMTP acceptance and recording success may cause duplicate delivery; exactly-once delivery is not guaranteed.
- Forgot-password recovery, email open tracking and Docker packaging are not implemented. Passwords are hashed and cannot be retrieved by administrators.

## Author
**Dhiti Mahajan** — B.Tech CSE (Data Science), SRM Institute of Science and Technology.
Internship assignment for Wisflux Tech Labs, developed with AI-assisted coding and iterative testing.
