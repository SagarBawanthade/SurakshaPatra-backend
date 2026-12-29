# Suraksha Patra WhatsApp Construction Contract Automation Backend

Local Node.js + Express backend for **Suraksha Patra**, integrating with the WhatsApp Cloud API and WhatsApp Flows (`SurakshaPatra`), SQLite persistence, and HTML/CSS-to-PDF generation.

## Project Structure

```text
├── flows/
│   └── SurakshaPatra.json                # Published WhatsApp Flow definition (Civil Lumpsum & Per Unit)
├── used-templates/
│   ├── civil_lumpsum_mr.html             # Active Civil Lump Sum Marathi contract template
│   ├── civil_unit_mr.html                # Active Civil Per Unit Marathi contract template
│   └── partials/                         # Shared Handlebars layout, styles, clauses, and signature blocks
├── scripts/
│   └── simulateFlowSubmit.js             # Local Flow submission webhook simulator
├── src/
│   ├── admin/
│   │   ├── adminAuth.js                  # Signed cookie / Bearer session authentication + rate limit
│   │   ├── adminRoutes.js                # /admin UI static server & /api/admin/* REST APIs
│   │   ├── adminService.js               # Contract CRUD, PDF regeneration, resend & WhatsApp campaigns
│   │   ├── exportService.js              # UTF-8 CSV & multi-sheet Excel (.xlsx) exporter
│   │   ├── googleSheetsService.js        # Google Sheets sync (Apps Script Webhook & Service Account JWT)
│   │   └── public/                       # Suraksha Patra Admin Web Dashboard UI
│   ├── app.js                            # Express app wiring and dependency injection
│   ├── server.js                         # HTTP server startup and graceful shutdown
│   ├── config/
│   │   ├── index.js                      # Environment configuration loader and validator
│   │   └── flowMapping.js                # Canonical domain values & Flow response_json field aliases
│   ├── webhook/
│   │   ├── webhookController.js          # Meta GET verification & POST event ingestion
│   │   └── webhookRoutes.js              # /webhook Express router
│   ├── whatsapp/
│   │   └── client.js                     # WhatsApp Cloud API client (messages, Flows, media upload, documents) with retries
│   ├── conversation/
│   │   └── conversationHandler.js        # HI / START trigger handling and nfm_reply routing
│   ├── contract/
│   │   ├── contractValidator.js          # Civil Lumpsum / Per Unit & floor-wise rate validation
│   │   └── contractService.js            # Idempotent contract orchestration (PDF -> media upload -> document send)
│   ├── db/
│   │   ├── index.js                      # Database provider factory (MongoDB Atlas or SQLite)
│   │   ├── mongoDatabase.js              # MongoDB Atlas persistence + GridFS PDF binary storage
│   │   └── database.js                   # SQLite schema and atomic idempotency queries
│   ├── pdf/
│   │   ├── pdfGenerator.js               # Handlebars HTML rendering + Puppeteer A4 PDF generation
│   │   └── templateRegistry.js           # Resolves active Civil templates exclusively from used-templates/
│   ├── storage/
│   │   ├── index.js                      # PDF storage provider selector (Cloudflare R2, GridFS, or local)
│   │   └── r2Storage.js                  # Cloudflare R2 (S3-compatible) PDF upload, download & signed URLs
│   ├── middleware/
│   │   ├── rawBody.js                    # Raw request Buffer capture for HMAC verification
│   │   ├── signatureVerification.js      # X-Hub-Signature-256 validation
│   │   └── errorHandler.js               # 404 and centralized error responses
│   └── utils/
│       ├── errors.js                     # Typed application errors
│       ├── logger.js                     # Structured JSON logger with secret redaction
│       └── retry.js                      # Exponential backoff retry utility
└── tests/                                # Automated unit and integration tests (node:test + supertest)
```

## Setup

1. Copy `.env.example` to `.env` and fill in your Meta Developer credentials:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run automated tests:
   ```bash
   npm test
   ```
4. Start the server locally:
   ```bash
   npm start
   ```

## MongoDB Atlas & Cloudflare R2 Storage

Set `MONGODB_URI` in `.env` (with `DB_PROVIDER=auto` or `DB_PROVIDER=mongodb`) to store the entire workflow metadata in MongoDB Atlas, and configure Cloudflare R2 (`R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) to store generated PDF files in object storage:

- **`webhook_events`** (MongoDB Atlas): Raw incoming Meta webhook events and atomic idempotency claims.
- **`workflow_sessions`** (MongoDB Atlas): Complete customer workflow lifecycle (trigger message, Flow launch, WhatsApp delivery/read status updates, full raw Flow submission payload, validation outcomes, and linked contract/PDF).
- **`contracts`** (MongoDB Atlas): Structured contract metadata (`ownerDetails`, `contractorDetails`, `projectDetails`, `subcategoryDetails`, `categoryDetails`, `rawFlowSubmission`, delivery status, `pdfUrl`, and Cloudflare R2 `pdf` reference).
- **Cloudflare R2 (`R2_BUCKET`)**: Stores the generated PDF files under `<R2_KEY_PREFIX>/<YYYY>/<MM>/<filename>.pdf` and saves `<R2_PUBLIC_BASE_URL>/<key>` directly in MongoDB (`pdfUrl` & `pdf.url`) without storing S3 API endpoints or GridFS binary chunks.

When R2 credentials are unset, PDFs fall back to MongoDB GridFS (`contract_pdfs`) if `MONGODB_URI` is configured, or local disk (`./generated/contracts`) with SQLite (`SQLITE_DB_PATH`).

## Admin Dashboard, Exports & WhatsApp Marketing

Set `ADMIN_PASSWORD` in `.env` (and optionally `WHATSAPP_BUSINESS_ACCOUNT_ID` for fetching Meta message templates) to access the web dashboard at `/admin`:

- **Contracts & PDF Manager**: View, search, filter, edit contract details, regenerate Marathi PDFs directly into Cloudflare R2, preview PDFs inline, and resend on WhatsApp.
- **Workflow Funnel**: Inspect every WhatsApp Flow session, trigger, draft/validation outcome, and delivery/read receipt.
- **Exports & Google Sheets**: Download UTF-8 `.csv` or multi-sheet `.xlsx` workbooks, or sync live directly to Google Sheets via Apps Script Webhook or Service Account credentials.
- **WhatsApp Marketing**: Sync Meta-approved message templates (`GET /{WABA_ID}/message_templates`), pick recipients from database customers or custom numbers, launch template campaigns, and track delivery/read counts.

## Active Civil Contract Flow & Stamp Paper PDF Layout

- **Active Category**: `Civil` (`WORK_TYPE_SELECTION` lists all categories with `Civil` enabled and upcoming categories marked `"Coming Soon"`).
- **Pricing Types**:
  - `Lumpsum` (`used-templates/civil_lumpsum_mr.html`): Section & floor-wise fixed amounts (`GF`–`Floor 6`), automatic total sum, and Milestone Payment Schedule.
  - `Per Unit` (`used-templates/civil_unit_mr.html`): Section & floor-wise unit rates (`Per Sq. Ft.` / `Per Sq. Metre`) and measurement-based payment clauses.
- **Stamp Paper Printing**: `PDF_FIRST_PAGE_TOP_MARGIN` in `.env` (default `90mm`) controls the blank top margin on Page 1; subsequent pages use standard `16mm` margins, and `करार संमती व स्वाक्षऱ्या` always starts on a dedicated final page.
