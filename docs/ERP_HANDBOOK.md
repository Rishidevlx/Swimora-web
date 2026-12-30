# Swimora Website & Pool Operations ERP — Operations & Engineering Handbook

## 1. Quick Start (Install, Migrate, Seed, Run)

Prerequisites: **Node.js 24+** (uses built-in `node:sqlite`).

```bash
npm install
npm run migrate          # Apply SQLite schema migrations (data/swimora.sqlite)
npm run seed:dev         # Load synthetic sample data ONLY (never run in prod)
npm run build            # TypeScript check + Vite production build
npm run server           # Run API + built app at http://localhost:4174
```

Development mode (Vite HMR + full ERP API middleware):
```bash
npm run dev
```

Background outbox worker (processes WhatsApp outbox & expires provisional holds):
```bash
npm run worker           # Continuous 10s interval
node server/worker/outboxWorker.mjs --once   # Single pass
```

One-time Super Admin bootstrap on a fresh production database (no default passwords):
```bash
npm run bootstrap:admin
# Follow console-printed one-time setup token at /staff/login
# OR supply SWIMORA_ADMIN_EMAIL + SWIMORA_ADMIN_PASSWORD in environment
```

## 2. Database Schema, Migrations & Backups

SQLite database (`PRAGMA foreign_keys = ON`, `WAL`, `busy_timeout = 5000`).  
All event instants are stored in **UTC ISO-8601**, facility display dates/expiries use **Asia/Kolkata (IST)**, and monetary amounts use **integer INR paise**.

Migration commands:
- `npm run migrate` — apply pending migrations
- `npm run migrate:rollback` — rollback last migration
- `npm run migrate:check` — verify up → down → up on disposable in-memory DB

Backup & restore (uses native `node:sqlite` `backup()` + `PRAGMA integrity_check`):
```bash
npm run backup                                       # Writes timestamped file under data/backups/
npm run restore -- data/backups/<file>.sqlite        # Restores and checks integrity
```

## 3. Environment Variable Names Only

See `.env.example` for template. **Never commit `.env` or secret values.**

- Runtime & Storage: `NODE_ENV`, `PORT`, `SWIMORA_DB_PATH`, `SWIMORA_STORAGE_DIR`, `SWIMORA_SESSION_SECRET`, `SWIMORA_SECRETS_KEY`
- One-time Bootstrap: `SWIMORA_BOOTSTRAP_TOKEN`, `SWIMORA_ADMIN_EMAIL`, `SWIMORA_ADMIN_NAME`, `SWIMORA_ADMIN_PASSWORD`
- Feature Flags: `ENABLE_CUSTOM_ROLES`, `ENABLE_ADMISSIONS_INBOX`, `ENABLE_AI_SUPPORT`, `ENABLE_CALENDLY`, `ENABLE_ONLINE_PAYMENTS`, `WHATSAPP_ATTENDANCE_REMINDER_SENDING` (default `false`)
- Optional WhatsApp Cloud API: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`
- Optional Razorpay (INR adapter): `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_ACCOUNT_ID`
- Optional Calendly: `CALENDLY_API_TOKEN`, `CALENDLY_BOOKING_URL`, `CALENDLY_WEBHOOK_SIGNING_KEY`
- Optional AI Provider: `AI_PROVIDER_API_KEY`, `AI_PROVIDER_BASE_URL`, `AI_PROVIDER_MODEL`

## 4. Sandbox Setup

Without optional provider credentials, all integrations operate cleanly in **local sandbox mode**:
- **WhatsApp**: Outbox messages persist and record simulated `wa_sandbox_*` delivery attempts. Zero external messages are sent.
- **Razorpay**: Orders create `order_sbx_*` references with local checkout simulator URL. Ledger posts only after signed webhook capture (`/api/webhooks/razorpay`).
- **Calendly**: Webhook handler (`/api/webhooks/calendly`) validates HMAC-SHA256 signatures and handles out-of-order reschedules. Disabled state shows "Request a callback".
- **AI Support**: Local extractive retrieval over strictly published, approved public document sections + live catalog API. Zero external LLM API calls required.

## 5. Route Inventory

### Public Routes
- `GET /` — Public Swimora website (all original anchors preserved including `/#programme-little-waves`)
- `GET /api/health`
- `GET /api/public/catalog` — ETag-cached allowlisted programmes, public trainer profiles, batch availability labels, explicitly public approved fees
- `POST /api/public/assistant` — Permission-scoped public AI Q&A
- `POST /api/public/corporate-requests` — Pending (`requested`) corporate swim enquiry
- `POST /api/enquiries` — Retry-safe enquiry submission (Contact form & "Let's Talk" sheet)
- `POST /api/test-bookings` — Legacy test-mode confirmed INR booking check

### Webhook Routes (Raw-Byte HMAC Verification)
- `POST /api/webhooks/razorpay`
- `POST /api/webhooks/calendly`
- `GET /api/webhooks/whatsapp` (verification challenge)

### Protected Staff Routes (`/staff/*` & `/api/staff/*`)
- Auth: `GET /api/staff/auth/status`, `POST /api/staff/auth/bootstrap`, `POST /api/staff/auth/login`, `POST /api/staff/auth/logout`, `POST /api/staff/invitations/accept`
- Overview: `GET /api/staff/overview`
- Admissions: `GET/POST /api/staff/admissions`, `GET/PATCH /api/staff/admissions/:id`, `POST /api/staff/admissions/merge`, `POST /api/staff/admissions/:id/convert`
- Members & Passes: `GET /api/staff/contacts`, `GET/POST /api/staff/members`, `GET /api/staff/members/:id`, `POST /api/staff/members/:id/enroll`, `POST /api/staff/terms/:id/renew`, `POST /api/staff/members/:id/replace-pass`, `POST /api/staff/passes/:id/revoke`
- Programmes & Plans: `GET /api/staff/programmes`, `PATCH /api/staff/programmes/:id`, `POST /api/staff/plans/:id/fee-versions`, `POST /api/staff/fee-versions/:id/approve`
- Calendar & Corporate: `GET /api/staff/resources`, `GET /api/staff/calendar`, `POST /api/staff/closures`, `POST /api/staff/corporate-requests/:id/action`, `POST /api/staff/consultations/:id/reconcile`
- Check-in & Attendance: `GET /api/staff/checkin/desk`, `POST /api/staff/checkin/scan`, `POST /api/staff/checkin/attempts/:id/resolve`, `POST /api/staff/attendance/:id/correct`
- Finance: `GET /api/staff/finance`, `POST /api/staff/finance/payments`, `POST /api/staff/finance/reversals`, `POST /api/staff/finance/reversals/:id/decide`, `POST /api/staff/finance/online-orders`
- Communications: `GET /api/staff/communications`, `POST /api/staff/communications/outbox/:id/retry`, `POST /api/staff/communications/process-outbox`, `POST /api/staff/communications/announcements/preview`, `POST /api/staff/communications/announcements`, `PATCH /api/staff/communications/consents/:id`
- Documents: `GET/POST /api/staff/documents`, `PATCH /api/staff/documents/sections/:id`, `POST /api/staff/documents/:id/publish`, `POST /api/staff/documents/:id/archive`
- Reports: `GET /api/staff/reports/:type` (`members`, `attendance`, `checkin_attempts`, `expiry`, `payment_status`, `batch_summary`), `GET /api/staff/reports/:type/export` (CSV, separate `reports:export` check)
- Settings & Roles: `GET/PATCH /api/staff/settings`, `POST /api/staff/roles`, `PUT /api/staff/roles/:id`, `PATCH /api/staff/users/:id/access`, `POST /api/staff/invitations`

## 6. Permission Matrix (Server-Enforced)

| Module | Super Admin | Admin | Reception | Trainer | Finance | Content |
|---|---|---|---|---|---|---|
| Overview | All | All | All | Assigned | All | All |
| Admissions | All + Approve/Export | All + Approve | Read/Create | — | — | — |
| Members | All + Archive/Export | Read/Create/Edit/Approve | Read/Create | Read (Assigned) | Read | — |
| Programmes & Plans | All + Approve/Publish | Read/Create/Edit (Propose) | Read | — | Read | Read/Edit |
| Calendar & Corporate | All + Approve | Read/Create/Edit/Approve | Read | Read (Assigned) | — | — |
| Check-in & Attendance | All + Approve | Read/Create/Edit/Approve | Read/Create | Read/Create (Assigned) | — | — |
| Finance & Reversals | All + Approve/Export | Read | Status Only (`own`) | — | Read/Create (Request rev.) | — |
| Communications | All + Approve | Read/Create/Edit | — | — | — | — |
| Documents & AI | All + Approve/Publish | Read/Create/Edit | — | — | — | Read/Create/Edit (Draft) |
| Reports / Export | Read + Export | Read + Export | — | Read (Assigned) | Read + Export | — |
| Settings & Roles | Read + Configure | Read (Team/Health, Masked) | — | — | — | — |

Key protections:
- Last active Super Admin cannot be deactivated or demoted (`409`).
- Non-Super-Admin cannot self-elevate or edit roles (`403`).
- Role/access edits immediately bump `users.token_version`, revoking stale sessions.
- Reversal requester cannot approve their own reversal (`403` separation of duties).

## 7. Admin Training Checklist

1. **First-time login**: Complete one-time bootstrap with server setup token; invite named Admin, Reception, Trainer, and Finance accounts.
2. **Enrolment**: Register parent contact once, register each child swimmer separately linked to that contact, enrol into an active batch (capacity enforced atomically), and print/share each child's opaque QR pass.
3. **Reception check-in**: Toggle **Reception Mode** on tablets. Scan QR or use manual token fallback when camera permission is denied. Resolve flagged expired/wrong-batch attempts only with a written reason.
4. **Renewals**: Renew from the member's term timeline so prior terms & attendance are preserved and stale expiry reminders cancel automatically.
5. **Payments & reversals**: Post manual cash/UPI/bank receipts independently of online gateway. Request reversals under Finance and approve under a **different** Super Admin account.
6. **Documents & AI**: Upload new documents as private drafts, redact internal info, mark public sections, and approve/publish only reviewed material. Use the AI Test Bench to verify output.
7. **Reports & backup**: Reconcile Overview KPIs against the 6 Reports tab across IST date boundaries; run `npm run backup` before any upgrade.
