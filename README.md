# Scheduled Email Greeting & Notification System

A full-stack web application for managing recipients, personalizing email messages, and automating scheduled greetings and notifications. Developed by **Dhiti Mahajan** as an internship assignment at **Wisflux Tech Labs**.

![Node.js](https://img.shields.io/badge/Node.js-24-43853D?style=flat-square)
![Express](https://img.shields.io/badge/Express-5-333333?style=flat-square)
![MongoDB](https://img.shields.io/badge/MongoDB-Database-47A248?style=flat-square)
![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?style=flat-square)

> **Project status:** Deployed on Render with MongoDB Atlas. Core local and hosted workflows, including scheduled and birthday email delivery to Mailtrap Sandbox, have been verified.
>
> **Live application:** [wisflux-email-greetings.onrender.com](https://wisflux-email-greetings.onrender.com/) · [Health endpoint](https://wisflux-email-greetings.onrender.com/health)
>
> **Demo video:** Pending recording; see [Deployment and submission status](#deployment-and-submission-status).

## Overview

The system eliminates the need to send recurring email greetings manually. Users can import recipient information from spreadsheets, create reusable message templates, schedule delivery in their preferred timezone, and monitor the results through a dedicated workspace.

A persistent MongoDB-backed job queue separates scheduling from email delivery, allowing the application to track individual jobs, recover interrupted processing, and retry temporary failures. The frontend uses plain HTML, CSS and JavaScript, while Express serves both the interface and the REST API.

## Features

| Module | Capabilities |
| --- | --- |
| Authentication | Secure signup, login, logout, JWT access and refresh tokens, role-based authorization |
| Contact management | XLSX/CSV import, validation, duplicate detection, search, pagination, editing, deletion and unsubscribe |
| Message templates | Default greetings, custom text/HTML templates, personalized placeholders and previews |
| Scheduling | Daily, weekly and one-time schedules, timezone-aware execution, pause/resume and Send Now |
| Sending engine | Persistent job queue, background worker, batches of up to 50 jobs, automatic retry policy |
| Delivery logs | Sent, queued, failed and skipped records, attempt history and filters |
| Administration | Registered users, system-wide delivery logs and aggregate statistics |

### Bonus features

- **Automated birthday greetings — implemented and verified locally and on the hosted application.** A daily schedule matches recipients by birthday month and day and queues personalized greetings using the existing delivery engine.
- **Public deployment — implemented and verified.** Render hosts the frontend, API, scheduler and worker, backed by MongoDB Atlas. Actual scheduled and birthday messages were received in Mailtrap Email Sandbox.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | HTML5, CSS3, vanilla JavaScript, Fetch API |
| Backend | Node.js 24, Express.js 5 |
| Database | MongoDB, Mongoose; MongoDB Atlas for cloud deployment |
| Authentication | bcrypt, JSON Web Tokens, HttpOnly refresh cookies |
| Spreadsheet processing | Multer, SheetJS (xlsx) |
| Scheduling | node-cron, Luxon |
| Email | Nodemailer, Mailtrap Email Sandbox |
| Validation and security | Joi, Helmet, express-rate-limit, sanitize-html |
| Logging | Winston |
| Testing | Jest, Supertest, mongodb-memory-server-core |
| API documentation | Postman |

## System architecture

```mermaid
flowchart TD
    U[User or administrator] --> F[HTML / CSS / JavaScript]
    F -->|REST API| A[Node.js / Express]
    A --> B[(MongoDB)]
    S[Scheduler: every minute] -->|Read due schedules| B
    S -->|Persist jobs and logs| B
    W[Email worker: every 5 seconds] -->|Claim due jobs| B
    W --> N[Nodemailer]
    N --> M[Mailtrap Email Sandbox]
    W -->|Update status and attempts| B
    B -->|Delivery history| A
```

The application uses a single Express service rather than separate microservices. The scheduler and worker are independent logical modules within the same Node.js process.

### API and code conventions

JSON endpoints use a consistent `{ success, data, message }` response envelope, with `data: null` on errors. Joi validates requests, a centralized Express error handler in `src/http.js` maps errors to HTTP responses, and Winston records application errors without exposing sensitive credentials.

### Email delivery workflow

1. A user registers and imports contacts.
2. The user creates a template and selects recipients, frequency, time and timezone.
3. The scheduler checks MongoDB every minute for due occurrences.
4. Eligible contacts are converted into individual jobs and delivery records, using transactions and unique indexes.
5. The worker checks for due jobs every five seconds and processes up to 50 jobs per batch.
6. Each message is personalized, checked against the recipient's subscription status, and sent to Mailtrap through Nodemailer.
7. The outcome and attempt history are persisted and displayed in the delivery logs.

### Retry policy

Temporary delivery failures are retried after 1, 5 and 15 minutes, allowing a maximum of four attempts (one initial attempt and three retries). The next attempt is persisted in MongoDB. Successful deliveries stop further retries; permanent SMTP 5xx failures and exhausted retry budgets end the job.

## Database design

Atlas verification confirmed all six collections and 17 expected indexes (including six default `_id` indexes), a transactional read and the Express health endpoint. The application database user has `readWrite` permission restricted to `greetings`.

The application uses six collections. MongoDB transactions require a replica set or compatible clustered deployment; a standalone MongoDB server is insufficient for this implementation.

| Collection | Purpose |
| --- | --- |
| `users` | Account details, password hashes, roles and hashed refresh-session state |
| `contacts` | Recipient names, emails, birthdays, groups and subscription status |
| `templates` | Reusable subjects, message bodies and content formats |
| `schedules` | Recurrence settings, recipient filters, next execution times and scheduling leases; includes birthday schedules |
| `jobs` | Individual email tasks, message snapshots, attempts, retry timestamps and worker leases |
| `email_logs` | Delivery outcomes, recipient snapshots, errors and attempt history |

Compound unique indexes prevent duplicate contacts within an account and duplicate jobs for the same schedule, recipient and occurrence. An additional birthday-year index prevents repeated birthday greetings to the same contact in a calendar year.

## Getting started

### Prerequisites

- Node.js 24.9 or newer within the 24.x release series and npm
- Git (for cloning and version control)
- Internet access for installing dependencies and downloading the local MongoDB binary on first use
- Mailtrap Email Sandbox credentials for actual test delivery
- MongoDB Atlas or another transaction-capable MongoDB deployment when using an external database

### 1. Install dependencies

Clone the repository and open a terminal in the project root (the directory containing `package.json`).

```bash
git clone https://github.com/Dhitimahajan/Scheduled-Email-Greeting-Notification-System.git
cd Scheduled-Email-Greeting-Notification-System
```

```bash
npm ci
```

The repository includes the required SheetJS package archive under `vendor/`; retain this directory when cloning or deploying.

### 2. Configure local email settings

Create a private `.env` file in the project root. For the bundled local startup workflow, the following minimal configuration is sufficient:

```dotenv
SMTP_HOST=sandbox.smtp.mailtrap.io
SMTP_PORT=2525
SMTP_SECURE=false
SMTP_USER=your_sandbox_username
SMTP_PASS=your_sandbox_password
SMTP_FROM="Wisflux Greetings <greetings@example.com>"
JOBS_ENABLED=false
```

Use the SMTP credentials provided in Mailtrap's Email Sandbox integration page. They are not the credentials used to sign in to the Mailtrap website. Keep background processing disabled until credentials, schedules and queued jobs have been checked. Set `JOBS_ENABLED=true` when ready for normal operation.

### 3. Start the application locally

```bash
npm run local
```

Open [http://localhost:3000](http://localhost:3000).

The local startup script uses `mongodb-memory-server-core` to provision a **real, single-member MongoDB replica set**. Its database files and generated authentication secrets are stored under `.local/` and retained across normal restarts. A separate manual MongoDB installation is not required for this workflow.

To stop the application gracefully, run the following from another terminal in the project root:

```bash
npm run local:stop
```

On Windows PowerShell, use `npm.cmd` in place of `npm` if script execution policy blocks the npm wrapper.

### 4. Create an administrator

Register an ordinary account through the signup page. While the local database is running, promote that account using the controlled command-line script:

```bash
npm run make-admin -- registered@example.com --local
```

Replace the example email with your registered account. Log in again using the **Admin** option. Public signup never grants administrator permissions.

For an authorized administrator of the hosted application, register the account on the live website first, then run the following from the project root using a private `.env.atlas` file containing the Atlas connection configuration:

```bash
node --env-file=.env.atlas scripts/admin.js registered@example.com
```

The machine running this command must have network access to Atlas. Use a unique application password; never publish administrator credentials or reuse a personal email account password. Local and hosted accounts are separate.

### 5. Import sample contacts

Download the sample workbook from the Contacts page or use [`samples/contacts.xlsx`](samples/contacts.xlsx). The supplied workbook contains **320 data rows** (excluding the header), exceeding the 300-row requirement. It includes 8 malformed email entries, 8 repeated email entries and 6 invalid birthday entries, as well as missing optional fields. These are fixture characteristics, not an asserted import-result count.

Generate a fresh sample workbook if required:

```bash
npm run generate-sample
```

Supported file formats are `.xlsx` and UTF-8 `.csv`, with a maximum file size of 5 MB and up to 5,000 data rows. Valid contacts are written in batches of 500.

Example CSV:

```csv
name,email,birthday,group
Aarav,aarav@example.com,2005-12-11,Sales
Priya,priya@example.com,2006-04-15,HR
```

The `email` column is required. Other columns are optional. Birthdays use `YYYY-MM-DD`; a missing name defaults to `there`.

> For delivery testing, select only a few fictional recipients. Importing a large spreadsheet is safe, but scheduling an email to every contact may exhaust the sandbox quota.

## Environment variables

For an external database or hosted application, use [`.env.example`](.env.example) as a reference and supply the following values privately. Generate independent cryptographically random secrets of at least 32 characters for each JWT/unsubscribe secret.

| Variable | Purpose / example |
| --- | --- |
| `NODE_ENV` | `development` or `production` |
| `PORT` | HTTP port; defaults to `3000` |
| `MONGODB_URI` | Connection URI for a transaction-capable MongoDB database |
| `JWT_ACCESS_SECRET` | Secret for signing access tokens |
| `JWT_REFRESH_SECRET` | Independent secret for signing refresh tokens |
| `JWT_ACCESS_EXPIRY` | `15m` |
| `JWT_REFRESH_EXPIRY` | `7d` |
| `UNSUBSCRIBE_SECRET` | Independent secret for unsubscribe tokens |
| `APP_BASE_URL` | `http://localhost:3000` locally; public HTTPS origin in production |
| `DEFAULT_TIMEZONE` | `Asia/Kolkata` |
| `JOBS_ENABLED` | `true` to enable background processing; `false` to pause it |
| `SMTP_HOST` | `sandbox.smtp.mailtrap.io` |
| `SMTP_PORT` | `2525` |
| `SMTP_SECURE` | `false` for STARTTLS on port 2525 |
| `SMTP_USER`, `SMTP_PASS` | Private Mailtrap sandbox credentials |
| `SMTP_FROM` | Sender name and email address |

Never commit `.env`, `.env.atlas`, local database files, or real credentials. Rotate any credentials that have been exposed.

For an externally configured MongoDB database, start the application with:

```bash
npm start
```

Unlike `npm run local`, this command uses the configured `MONGODB_URI` rather than creating a local database.

## Personalization and birthday automation

Supported placeholders are `{{name}}`, `{{email}}`, `{{date}}` and `{{group}}`. Unknown placeholders resolve to empty text. HTML templates are sanitized and recipient-provided values are escaped.

Example:

```text
Subject: Good morning, {{name}}!

Hi {{name}},
Wishing everyone in {{group}} a productive day ahead.
```

For a recipient named Aarav in Sales, the subject becomes `Good morning, Aarav!`. Every outgoing message includes a signed unsubscribe link.

To enable birthday greetings, open **Birthdays**, select a template, set the time and timezone, and enable automation. The existing scheduler matches the local month and day, excludes unsubscribed contacts, and uses the shared email worker. Birthday automation is disabled by default.

## User roles

| Permission | User | Admin |
| --- | :---: | :---: |
| Manage own contacts, templates and schedules | Yes | Yes |
| Configure own birthday automation | Yes | Yes |
| View personal delivery logs | Yes | Yes |
| View all registered users | No | Yes |
| View system-wide delivery logs and summary | No | Yes |

The login screen offers User and Admin modes. The server verifies the stored role; selecting Admin in the frontend cannot elevate privileges.

## REST API reference

The application uses same-origin REST endpoints. Protected endpoints require a valid access token (`Authorization: Bearer <token>`). Refresh authentication is handled using an HttpOnly cookie.

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/health` | Database and SMTP configuration health |
| POST | `/auth/signup` | Register a user |
| POST | `/auth/login` | Authenticate and select authorized workspace mode |
| POST | `/auth/refresh` | Rotate refresh session and issue access token |
| POST | `/auth/logout` | Revoke refresh session |
| GET | `/auth/me` | Current authenticated account |
| GET | `/dashboard` | Personal workspace summary |
| POST | `/contacts/upload` | Import spreadsheet (multipart field `file`) |
| GET | `/contacts` | List and search contacts |
| PATCH | `/contacts/:id` | Update contact or subscription status |
| DELETE | `/contacts/:id` | Delete contact |
| GET | `/samples/contacts.xlsx` | Download sample workbook |
| GET | `/templates` | List templates |
| POST | `/templates` | Create template |
| PUT | `/templates/:id` | Update template |
| DELETE | `/templates/:id` | Delete template |
| POST | `/templates/:id/preview` | Render personalized preview |
| GET | `/schedules` | List schedules |
| POST | `/schedules` | Create schedule |
| PATCH | `/schedules/:id` | Edit, pause or resume schedule |
| DELETE | `/schedules/:id` | Delete schedule |
| POST | `/schedules/:id/send-now` | Queue immediate delivery |
| GET | `/schedules/:id/stats` | Schedule delivery statistics |
| GET | `/birthdays/settings` | Retrieve birthday configuration |
| PATCH | `/birthdays/settings` | Update birthday automation |
| GET | `/birthdays/today` | Today's eligible birthdays |
| GET | `/logs` | Personal delivery history; filter by schedule, status and date, with pagination |
| GET | `/unsubscribe/:token` | Public unsubscribe action |
| GET | `/admin/summary` | Administrator system summary |
| GET | `/admin/users` | Administrator-only registered users |
| GET | `/admin/logs` | Administrator-only system delivery history |

Import [`docs/greetings.postman_collection.json`](docs/greetings.postman_collection.json) into Postman for request examples. Configure its base URL and authentication variables for the running application.

## Project structure

```text
Scheduled-Email-Greeting-Notification-System/
├── src/
│   ├── app.js                 # Express application and route registration
│   ├── server.js              # Startup, scheduler/worker timers and shutdown
│   ├── config.js              # Environment validation and logging
│   ├── http.js                # HTTP helpers, validation and authorization
│   ├── models.js              # Mongoose schemas, indexes and transactions
│   ├── routes/                # Authentication, contacts, templates, schedules, reports
│   ├── services/              # Spreadsheet import, rendering and time calculations
│   └── jobs/                  # Scheduler and email worker
├── public/
│   ├── *.html                 # Login, signup and user/admin workspace pages
│   ├── css/style.css          # Shared olive-and-cream visual theme
│   ├── js/                    # Fetch integration and page behavior
│   └── assets/                # Local typography and assets
├── scripts/                   # Local MongoDB, admin promotion and sample generation
├── samples/contacts.xlsx      # Sample recipient workbook
├── docs/                      # Postman collection
├── tests/                     # API/integration and core logic tests
├── vendor/                    # Bundled SheetJS package
├── .env.example               # Environment reference (no secrets)
├── .gitignore
├── package.json
├── package-lock.json
├── render.yaml                # Render deployment Blueprint
└── README.md
```

The compact layout groups request handlers within route modules, Mongoose schemas in `models.js`, and shared HTTP utilities in `http.js`, rather than creating separate `controllers/`, `models/` and `utils/` directories. Business logic remains in `services/` and background processing in `jobs/`. This is a deliberate simplicity trade-off relative to the assignment’s suggested folder separation.

## Testing and validation

Run the automated tests:

```bash
npm test
```

The test suite uses an isolated MongoDB replica set and mocked SMTP, so routine tests do not consume Mailtrap quota.

| Suite | Tests | Coverage |
| --- | ---: | --- |
| API and integration (`tests/api.test.js`) | 20 | Authentication, authorization, token rotation, spreadsheet upload validation, duplicate prevention, scheduler concurrency, worker recovery, retries, unsubscribe and birthdays |
| Core logic (`tests/core.test.js`) | 18 | Excel/CSV parsing, invalid rows, personalization, HTML sanitization, daily/weekly/one-time next-run calculation, UTC conversion, daylight-saving handling and retry delays |
| **Total** | **38** | |

**Latest reported result (11 December 2026): 38/38 passed.** The local development session also verified browser flows, spreadsheet upload, admin access and actual sandbox receipt of two scheduled greetings and one birthday greeting. One initial SMTP 550 rejection was logged as a permanent failure; a manually initiated new delivery succeeded. Automatic retry behavior was tested separately with mocked temporary failures.

### Hosted functional verification — 12 December 2026

The following manual checks were performed against the public Render application, using fictional recipients and the actual Mailtrap Email Sandbox transport rather than mocked SMTP.

| Feature | Observed result | Status |
| --- | --- | --- |
| Signup, login and user dashboard | Test account registered and workspace loaded | Passed |
| CSV import and validation | 4 rows processed: 2 inserted, 1 duplicate, 1 invalid | Passed |
| Custom template and preview | Recipient name and group resolved correctly in subject/body; unsubscribe footer displayed | Passed |
| One-time scheduling | Single-recipient schedule executed at 11:50 IST and became Completed | Passed |
| Hosted email delivery | `Hello, Arun!` arrived in Mailtrap at 11:50 IST | Passed |
| Birthday automation | Today's birthday matched Mira; `Happy Birthday, Mira!` arrived at 11:57 IST | Passed |
| Personal delivery logs | 2 sent, 0 pending, 0 failed; both deliveries took one attempt | Passed |
| Administration | Admin login, dashboard, registered users and system-wide logs displayed successfully | Passed |

The administrator dashboard displayed five registered accounts, three successful system-wide delivery records (including an earlier test), zero failed deliveries, zero active schedules and zero pending deliveries at the time of review. These are test-session observations, not permanent service metrics.

The public HTTPS unsubscribe URL was present in a received hosted message. Its end-to-end unsubscribe action, hosted XLSX import, recurring daily/weekly execution, manual Send Now, filters, cross-account isolation and failure/retry scenarios were not all independently exercised in this manual hosted session. The automated and local test results above are separate evidence; the eight hosted checks are not exhaustive coverage.

## Deployment

The Express application serves the frontend and API together. It is deployed on Render Free with MongoDB Atlas (M0, Mumbai), using the repository's `render.yaml` Blueprint. Hosted SMTP authentication, scheduler execution and actual sandbox delivery have been verified.

### Deployment and submission status

| Deliverable | Status |
| --- | --- |
| Public website URL | [Live application](https://wisflux-email-greetings.onrender.com/) |
| Hosted health endpoint | [Health check](https://wisflux-email-greetings.onrender.com/health) — HTTP 200 and database connected during deployment verification |
| Hosted email delivery | Verified: scheduled greeting and birthday greeting received on 12 December 2026 |
| Main hosted functionality checks | 8/8 passed in the manual verification session |
| Demo video link | Pending recording and publication |

| Setting | Value |
| --- | --- |
| Hosting | Render Free web service |
| Runtime | Node.js 24.x |
| Configuration | `render.yaml` (repository root) |
| Build and start | Use the commands specified in the Blueprint |
| Health check | `/health` |
| Database | MongoDB Atlas, `greetings` |
| Email transport | Mailtrap Email Sandbox |
| Background processing | Initially disabled for deployment safety; subsequently enabled and verified (`JOBS_ENABLED=true`) |
| SMTP connection | Port 2525 with STARTTLS, verified on Render |

### Deployment procedure

1. Connect the GitHub repository to Render and select the root Blueprint on `main`.
2. Configure `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and `UNSUBSCRIBE_SECRET` in the host's private environment settings. Use fresh production secrets and the restricted application database account.
3. Allow the hosting service's outbound IP ranges in Atlas. Ensure `APP_BASE_URL` resolves to the actual public HTTPS origin.
4. Verify the public `/health` endpoint and test account registration, authentication and database operations.
5. Configure Mailtrap sandbox credentials privately and verify hosted SMTP connectivity before enabling background jobs. Check for pending jobs and unintended active schedules first.
6. Enable background processing once queue safety and SMTP authentication are confirmed. Test a small scheduled delivery and confirm its arrival in Mailtrap.

### Deployment troubleshooting

- **Atlas connection:** The initial hosted startup failed with `MongooseServerSelectionError`. Adding the Render service's outbound IP ranges to Atlas resolved the connection issue. Local administrator provisioning also required updating the laptop's permitted IP address.
- **SMTP authentication:** The hosted transport initially returned `EAUTH` / `535 5.7.0 Invalid credentials`. The Render `SMTP_PASS` value incorrectly included the variable-name prefix. Correcting the value resolved authentication. Sandbox credentials were subsequently rotated and updated for hosted operation; successful scheduled and birthday delivery confirmed the working configuration. Enter only raw values in Render's environment value fields, not `KEY=value` assignments.

**Free-tier limitation:** Render's free service can sleep after 15 minutes of inactivity, so scheduled delivery while asleep cannot be guaranteed. The deployment preparation identified restrictions on outbound SMTP ports 25, 465 and 587; Mailtrap port 2525 with STARTTLS was verified successfully on the deployed service.

## Security and reliability

- bcrypt password hashing, short-lived JWT access tokens and rotating refresh sessions.
- Server-side account ownership and administrator authorization checks.
- Joi validation, upload restrictions, login rate limiting and Helmet security headers.
- Sanitized HTML templates and signed unsubscribe tokens.
- Persistent schedule and job leases, transactions, unique indexes and idempotent job creation.
- Graceful shutdown and recovery of expired worker leases.

## Assumptions and known limitations

- This is an internship demonstration, not a production bulk-email service. SMTP is restricted to Mailtrap's sandbox; no real recipient inbox delivery is intended.
- The retry specification is interpreted as one initial attempt plus three retries, using the stated 1/5/15-minute delays.
- The backend must be running for scheduled delivery. After downtime, recurring schedules process the latest missed occurrence rather than replaying an entire backlog; expired birthday occurrences are skipped.
- Pausing a schedule prevents future scheduling but does not cancel already queued jobs.
- A batch of 50 jobs is a processing limit, not a Mailtrap quota limiter.
- February 29 birthdays match only on February 29. Nonexistent local recurring times are skipped; ambiguous local times use the earlier occurrence.
- SMTP acceptance and database updates cannot be atomic. A crash between these operations may lead to duplicate delivery during recovery; exactly-once SMTP delivery is not guaranteed.
- Local and Atlas databases are separate unless data is intentionally migrated.

### Optional features not implemented

Forgot-password recovery, email open tracking and Docker packaging are outside the selected scope. Users cannot reset forgotten passwords through the current interface; administrators cannot retrieve plaintext passwords because the application stores password hashes. A future recovery flow would use short-lived, single-use reset tokens and an email transport capable of reaching real recipient inboxes.

The two selected bonus tasks, automated birthday greetings and public deployment, have both been implemented and demonstrated on the hosted application.

## Author

**Dhiti Mahajan**  
B.Tech — Computer Science and Engineering (Data Science)  
SRM Institute of Science and Technology  
Internship assignment — Wisflux Tech Labs

Developed with AI-assisted coding and iterative testing as part of a hands-on full-stack learning assignment.
