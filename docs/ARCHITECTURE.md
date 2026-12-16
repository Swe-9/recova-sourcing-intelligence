# Technical architecture

[Live application](https://recova-sourcing-intelligence.vercel.app) · [Source code](https://github.com/Swe-9/recova-sourcing-intelligence) · [README](../README.md) · [Deployment](../README.md#deployment) · [Sample outputs](sample-outputs/README.md) · [Screenshots](../README.md#screenshots)

Recova Sourcing Intelligence is a single-page web application with one serverless function. Bid documents are read and evaluated in the browser; a large language model (Google Gemini, through the company account or a personal key) adds natural-language answers, reading of unstructured documents and written report summaries.

| Brief requirement | Where it is met |
| :--- | :--- |
| Process vendor quotations, technical specifications, BOQs and related documents | `readers.js` (PDF, Excel, Word, CSV), `extract.js` (type, bidder, line items, totals, terms, parameters), assisted reading in `assistant.js` |
| Techno-commercial evaluation | `engine.js`: BOQ matching, normalisation, loadings, weighted scoring, qualification, recommendation; what-if weights in the summary view |
| Identify discrepancies | `engine.js` → `findDiscrepancies` (17 checks, listed below) |
| Compare technical specifications | `specs.js`: unit-aware parsing and compliance rules; compliance matrix and donuts in the Technical view |
| Highlight cost optimisation opportunities | `engine.js` → `findOptimisation` (negotiation targets, error recovery, terms, split award, right-sizing, Pareto focus) |
| Generate structured reports | `report.js`: PDF and Excel with document control, JSON, print view; discrepancy CSV |

---

## System context

```mermaid
flowchart LR
    U["User's browser<br/>single-page app"] -- "HTML, CSS, JS, workspace" --> V["Vercel<br/>static hosting"]
    U -- "pdf.js · SheetJS · JSZip · jsPDF<br/>(loaded on demand)" --> C["Public CDNs"]
    U <--> DB[("IndexedDB<br/>events · documents<br/>files · questions")]
    U -- "company account" --> F["/api/assistant<br/>Vercel Function"]
    F -- "server-held key" --> G["Google Gemini API"]
    U -. "personal key<br/>(direct)" .-> G
```

- **No application server or database.** Documents never leave the device unless the assistant is used, and then only the question and the relevant excerpts are sent.
- **One serverless function** (`api/assistant.js`) holds the company Gemini key, checks the origin (and an access code if one is set), rate-limits per client and moves to the next model when one is busy or out of quota.

---

## Processing pipeline

```mermaid
sequenceDiagram
    participant User
    participant App as app.js (views)
    participant Store as store.js (IndexedDB)
    participant Read as readers.js
    participant Ext as extract.js / specs.js
    participant Eng as engine.js
    participant Asst as assistant.js → Gemini
    User->>App: upload PDF / XLSX / DOCX / CSV
    App->>Store: save original file
    Store->>Read: text + tables (PDF tables rebuilt from text positions)
    Read->>Ext: classify, find bidder, line items, totals, terms, parameters
    alt nothing usable found, or "read with assistant"
        Ext->>Asst: document text + JSON schema
        Asst-->>Ext: structured fields, merged with the standard result
    end
    Ext->>Store: extracted record
    App->>Eng: analyse(event, documents)
    Eng-->>App: ranking, compliance, discrepancies, savings, insights
    App->>Asst: questions / executive summary (optional)
    App-->>User: views, charts, PDF / Excel / JSON / CSV
```

---

## Modules

| File | Responsibility |
| :--- | :--- |
| `assets/js/app.js` | Routing, all views, dialogs, upload progress, document editor, settings |
| `assets/js/readers.js` | PDF (pdf.js text positions → rows and columns), Excel and CSV (SheetJS), Word (OOXML via JSZip) |
| `assets/js/extract.js` | Document type, bidder, line-item tables, totals, payment / delivery / warranty / validity / freight / tax terms, specification tables |
| `assets/js/specs.js` | Values with units (kW, HP, bar, psi, m³/h, l/min, …), limits, ranges, ± tolerances, IP / IE / PN classes, material grades; required against offered |
| `assets/js/engine.js` | Matching, commercial normalisation and loadings, scoring, qualification, discrepancies, savings, plain-language findings |
| `assets/js/assistant.js` | Provider clients, document retrieval, Q&A, executive summary, assisted document reading |
| `assets/js/report.js` | Report model; PDF (jsPDF + AutoTable), Excel (SheetJS) and JSON export |
| `assets/js/tour.js` | Product tour: opens each page, highlights a part of it and explains it in a bubble; arrow keys, Esc and focus handling |
| `assets/js/charts.js`, `visuals.js` | SVG charts (donut, timeline, bubble, radar, waterfall, stacked bars) with tooltips and keyboard access |
| `assets/js/store.js` | IndexedDB storage, document pipeline, backup and restore, standard workspace import |
| `api/assistant.js` | Company assistant account: Gemini (or any OpenAI-compatible provider), access code, origin check, rate limit, size limit, model fallback |

---

## Evaluation method

1. **Reference scope.** The BOQ lines (or, without a BOQ, the union of quoted lines) form the reference.
2. **Matching.** Each quoted line is compared with each BOQ line using a blend of token-set, token-sort and partial similarity of the descriptions. Different numbers (sizes, ratings) lower the score and a matching item number raises it. Pairs above the threshold are assigned one to one, best match first.
3. **Normalisation.** Every bid is priced at BOQ quantities using its own unit rates, converted to the base currency with the event's exchange rates.
4. **Loadings** (all configurable per event):
   - missing scope at the highest competing rate, or the BOQ estimate;
   - freight "extra at actuals" at a percentage of net price;
   - payment terms as financing cost: net × cost of capital × (advance % × lead time − (1 − advance %) × credit days) / 365;
   - late delivery per week beyond the required date, with a cap.
5. **Scores (0–100).** Price = lowest evaluated cost ÷ bidder's evaluated cost; technical = weighted compliance (critical parameters count double, "clarify" earns half); delivery and warranty relative to the best offer; payment from the advance and credit terms. Overall = weighted sum with the event's weights.
6. **Qualification.** Bidders below the technical pass mark, with any critical deviation, or below the minimum scope coverage cannot be recommended. The recommendation is the highest overall score among qualified bidders.

### Discrepancy checks

Arithmetic errors, total mismatch, tax computation, quantity mismatch, unit mismatch, missing item, item not in BOQ, description variance, high and low price outliers against the median, above estimate, currency, missing commercial term, open-ended cost, offer validity (expired or expiring), scope exclusion, declared deviation, technical clarification. Each finding carries a severity, the bidder, the line and, where measurable, the cost impact.

### Cost optimisation

Item-wise negotiation targets against the best competing rate, recovery of arithmetic errors in the bidder's favour, quantity alignment, advance-payment and freight terms, split award by lowest qualified rate, right-sizing where offers exceed the specification, and a Pareto list of the lines that drive most of the value.

---

## Language model layer

| Use | Input | Output | Without the model |
| :--- | :--- | :--- | :--- |
| **Ask** | Question, the evaluation as compact JSON, and the 8 most relevant passages from the documents (BM25 retrieval over document chunks and evaluation facts) | Answer in plain language, with the passages listed as sources | Rule-based answers for recommendation, ranking, discrepancies, savings, terms, parameters, bidders and line items |
| **Assisted document reading** | Document text and a JSON schema | Line items, totals, terms, parameters, merged with the standard extraction | Standard extraction; the user can correct any field |
| **Executive summary** | Evaluation as compact JSON with amounts already formatted | Three to five paragraphs for the capex committee | A summary assembled from the evaluation |

Design rules:

- **Figures come from the evaluation engine.** The model writes language around numbers it is given; amounts are passed pre-formatted so it never converts units itself.
- **Every feature has a fallback.** The gateway tries `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`, then `gemini-flash-lite-latest` (each has its own free-tier quota), skipping any model that is out of quota. If none can answer, it returns the reason (`quota`, `busy`, `timeout`, `auth`), the standard path answers, and the page explains why and offers **Use your own API key**.
- **Providers:** company account (server key, optional access code), personal Google Gemini or OpenAI key stored only in the browser, any OpenAI-compatible endpoint, or a local Ollama server.

---

## Data model (IndexedDB `recova-sourcing`)

| Store | Contents |
| :--- | :--- |
| `projects` | Event details, status, owner, dates, evaluation settings, cached summary for the register |
| `documents` | File name, type, bidder, extracted text and structured data, status, warnings |
| `files` | Original uploads (workspace documents are fetched from `/workspace/` on demand) |
| `messages` | Questions and answers per event |

Backups are JSON files with every store except original files.

---

## Security

- Content Security Policy, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, HSTS and a restrictive permissions policy on every response (`vercel.json`).
- `/api/assistant`: provider key only in environment variables; constant-time access-code check; requests from other origins refused; per-client rate limit; request size limit; 55-second time budget; responses not cached.
- Personal keys and the access code stay in the browser's local storage; personal-key requests go straight to the provider.
- No secrets in the repository; `.env.local` is ignored by Git and Vercel.

---

## Deployment

| Piece | Where it runs |
| :--- | :--- |
| `index.html`, `404.html`, `assets/`, `workspace/` | Vercel static hosting (no build step) |
| `api/assistant.js` | Vercel Function (Node.js, 60 s maximum) |
| Libraries | jsDelivr and SheetJS CDNs, loaded only when needed |

Environment variables: `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, `ACCESS_CODE`, `RATE_LIMIT_PER_MIN`, `ALLOWED_ORIGINS`, and optionally `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`. Pushes to `main` deploy automatically. Step-by-step instructions are in the [README](../README.md#deployment).

---

## Quality checks

- `tests/e2e_test.py`: 148 browser checks across every page, button, chart, upload, export and download, the product tour, the access code, keyboard use, security headers, a mobile layout and an axe-core accessibility scan.
- `tests/assistant_test.py`: company account and personal-key flows against the live provider.
- `tests/fallback_test.py`: a server with a failing company key; checks the explanation, the own-key prompt and answers with the personal key.
- `tests/date_shift_test.py`: the standard workspace opened with the clock months ahead.
- `tools/build-workspace.mjs --check`: reads every workspace document with the browser modules and prints the evaluation of each event.

## Limitations

- Scanned, image-only PDFs need OCR, which is not included.
- Data is per browser and device; there is no shared multi-user store.
- Exchange rates are set per event, not fetched live.
