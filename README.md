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

## MongoDB Atlas Storage

Set `MONGODB_URI` in `.env` (with `DB_PROVIDER=auto` or `DB_PROVIDER=mongodb`) to store the entire workflow and generated PDFs in MongoDB Atlas:

- **`webhook_events`**: Raw incoming Meta webhook events and atomic idempotency claims.
- **`workflow_sessions`**: Complete customer workflow lifecycle (trigger message, Flow launch, WhatsApp delivery/read status updates, full raw Flow submission payload, validation outcomes, and linked contract/PDF).
- **`contracts`**: Structured contract metadata (`ownerDetails`, `contractorDetails`, `projectDetails`, `subcategoryDetails`, `categoryDetails`, `rawFlowSubmission`, delivery status, and GridFS file reference).
- **`contract_pdfs` (GridFS)**: Generated contract PDF binary files stored in `contract_pdfs.files` and `contract_pdfs.chunks`.

When `MONGODB_URI` is unset and `DB_PROVIDER=auto`, the server falls back to local SQLite (`SQLITE_DB_PATH`).

## Active Civil Contract Flow & Stamp Paper PDF Layout

- **Active Category**: `Civil` (`WORK_TYPE_SELECTION` lists all categories with `Civil` enabled and upcoming categories marked `"Coming Soon"`).
- **Pricing Types**:
  - `Lumpsum` (`used-templates/civil_lumpsum_mr.html`): Section & floor-wise fixed amounts (`GF`–`Floor 6`), automatic total sum, and Milestone Payment Schedule.
  - `Per Unit` (`used-templates/civil_unit_mr.html`): Section & floor-wise unit rates (`Per Sq. Ft.` / `Per Sq. Metre`) and measurement-based payment clauses.
- **Stamp Paper Printing**: `PDF_FIRST_PAGE_TOP_MARGIN` in `.env` (default `90mm`) controls the blank top margin on Page 1; subsequent pages use standard `16mm` margins, and `करार संमती व स्वाक्षऱ्या` always starts on a dedicated final page.
