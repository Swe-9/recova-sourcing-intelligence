<div align="center">

<img src="assets/logo.svg" alt="Recova logo" width="72" height="72">

# Recova Sourcing Intelligence

### Techno-commercial bid evaluation for battery recycling plant and equipment.

Upload the BOQ, the technical specification and every bidder's quotation, in PDF, Excel or Word.<br>
Recova Sourcing Intelligence compares the bids like for like, checks every line and parameter, flags what needs clarifying, finds savings and writes the evaluation report.

<p>
  <a href="https://recova-sourcing-intelligence.vercel.app"><img alt="Live site" src="https://img.shields.io/badge/live%20site-recova--sourcing--intelligence.vercel.app-0f6e84?style=for-the-badge&logo=vercel&logoColor=white"></a>
  <a href="https://github.com/Swe-9/recova-sourcing-intelligence"><img alt="GitHub repository" src="https://img.shields.io/badge/github-Swe--9%2Frecova--sourcing--intelligence-181717?style=for-the-badge&logo=github&logoColor=white"></a>
</p>

<p>
  <img alt="JavaScript ES modules" src="https://img.shields.io/badge/JavaScript-ES%20modules-F7DF1E?logo=javascript&logoColor=black">
  <img alt="No build step" src="https://img.shields.io/badge/build-none-0f6e84">
  <img alt="Vercel" src="https://img.shields.io/badge/hosting-Vercel-000000?logo=vercel&logoColor=white">
  <img alt="Documents" src="https://img.shields.io/badge/reads-PDF%20%7C%20Excel%20%7C%20Word%20%7C%20CSV-0a4554">
  <img alt="Google Gemini" src="https://img.shields.io/badge/assistant-Google%20Gemini%20(optional)-8E75B2?logo=googlegemini&logoColor=white">
  <img alt="Browser checks" src="https://img.shields.io/badge/checks-148%20browser%20%2B%20axe--core-157347">
</p>

<p>
  <a href="#try-it-in-30-seconds">Try it</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#deployment">Deployment</a> ·
  <a href="#security-and-privacy">Security</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/sample-outputs/README.md">Sample outputs</a> ·
  <a href="#screenshots">Screenshots</a>
</p>

<img src="docs/images/events.jpg" alt="The sourcing events register: four headline figures, a status filter, the events table with owner, bid due date, recommended bidder, value and open issues, and a list of items that need attention" width="100%">

<sub><i>The sourcing events register: what is under evaluation, what it is worth, and what needs attention this week.</i></sub>

</div>

---

## Links

| | |
| :--- | :--- |
| **Live application** | [recova-sourcing-intelligence.vercel.app](https://recova-sourcing-intelligence.vercel.app) (no login, no install) |
| **Product tour** | [recova-sourcing-intelligence.vercel.app/#/tour](https://recova-sourcing-intelligence.vercel.app/#/tour) |
| **Source code** | [github.com/Swe-9/recova-sourcing-intelligence](https://github.com/Swe-9/recova-sourcing-intelligence) |
| **Technical architecture** | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| **Deployment instructions** | [Quick start](#quick-start) and [Deployment](#deployment) |
| **Sample outputs** | [docs/sample-outputs](docs/sample-outputs/README.md): PDF and Excel evaluation reports, JSON, discrepancy CSVs |
| **Screenshots** | [Every page](#screenshots), in [docs/images](docs/images) |

---

## Try it in 30 seconds

Open **[recova-sourcing-intelligence.vercel.app](https://recova-sourcing-intelligence.vercel.app)**. No sign-up is needed, and **Product tour** in the menu (or [/#/tour](https://recova-sourcing-intelligence.vercel.app/#/tour)) walks through every page in 30 short steps with the arrow keys. The first visit opens the standard workspace: six sourcing events and 27 bid documents for a lithium-ion battery recycler with plants in Hosur and Chakan.

Then try:

1. **Sourcing events**: select a slice of *Value by status* to filter the register, or a bar in the *Bid calendar* to open that event.
2. **RFQ-2026-014 → Summary**: Novaflow is the lowest bid but is not qualified (SS316L offered against SS904L, installation missing), so Shreeji is recommended at ₹2.57 Cr. Drag the sliders under *What if the weights change?* and watch the ranking move.
3. **Price against technical**: select a bubble to open that bidder's cost build-up, from price at BOQ quantities to evaluated cost.
4. **Discrepancies**: select a category or bidder bar to filter the list, then export it to CSV.
5. **Ask** → *"What must be closed before award?"*, then **Report** → **PDF** for a branded evaluation report ready for the capex committee.

The assistant runs on the company's Google Gemini key, so it works straight away. If that key is busy or out of quota, the page says so and offers **Use your own API key**: paste a free Gemini key and carry on. Every feature also works without the assistant.

---

## Business value

Figures from the standard workspace (six events, 15 bidders, 27 documents):

- **₹23.94 Cr** of recommended bids across the four events under way, all 2–4% under budget.
- **₹31.34 L** of savings identified from negotiation targets, error recovery and payment terms.
- **52 discrepancies** found across five evaluated events, with **13** high-severity issues still open.
- **RFQ-2026-014:** the lowest bid (₹2.33 Cr) is not qualified, with four critical deviations including SS316L offered against SS904L. Awarding on price alone would have bought non-compliant equipment.

---

## Features

<table>
<tr>
<td width="50%" valign="top">

### Sourcing events
A register of RFQs with site, category, owner, bid due date, status pipeline, recommended bidder, value and open issues. A *Value by status* donut and a *Bid calendar* filter and open events; *Needs attention* lists expiring offers, high-severity issues and recommendations waiting for approval.

### Document reading
PDF tables are rebuilt from text positions; Excel, Word and CSV are read directly. Each file is classified as a BOQ, specification or quotation, and the bidder, line items, totals, commercial terms and technical parameters are extracted. Anything can be corrected in the document view.

### Commercial evaluation
Bids are compared at BOQ quantities, ex-GST, with loadings for missing scope, open freight, payment terms (cost of capital) and late delivery. Foreign-currency bids are converted. L1/L2/L3 ranking, a cost build-up waterfall per bidder, line-by-line rates and a terms comparison.

### Technical compliance
A unit-aware matrix for limits, ranges, ± tolerances, IP/IE/PN classes and material grades (SS904L is not SS316L). Critical parameters count double; vague replies such as "as per design" are flagged for clarification. A compliance donut shows each bidder at a glance.

</td>
<td width="50%" valign="top">

### What-if scoring
A price-against-technical bubble chart, a score profile for every bidder, and sliders that re-weight price, technical, delivery, warranty and payment live. The ranking re-orders as you drag; save the result as the event's weights.

### Discrepancies and savings
Arithmetic and total errors, tax errors, quantity and unit mismatches, missing or extra items, rate outliers, missing terms, offer expiry, exclusions and declared deviations, with clickable breakdowns by category and bidder. Savings come from negotiation targets, error recovery, quantity alignment, payment and freight terms, split awards and right-sizing, shown as a waterfall to the negotiation target.

### Ask
Plain-language questions about bids, terms, deviations or a single line item. Answers use the evaluation and the relevant passages of the documents, with sources listed under each answer.

### Reports
PDF and Excel reports with ranking, weighted scores, cost build-up, terms, line items, compliance, discrepancies, savings, next steps and the basis of evaluation. JSON export and a print view.

### Product tour
A guided walk through every page: each step opens the page, highlights one part and explains it in a bubble. Move with the ← and → keys or the buttons; Esc leaves. Offered on the first visit and always available from the menu.

### Settings, backup and branding
Per-event scoring weights, pass marks, loadings and exchange rates. Backup and restore of all events. Company name, product name, department and report prefix live in one file.

</td>
</tr>
</table>

<div align="center">

<img src="docs/images/summary-charts.jpg" alt="RFQ-2026-014 summary charts: evaluated cost against technical compliance as bubbles, a score profile radar for three bidders, and sliders that re-weight the criteria with a live ranking" width="85%">

<sub><i>Price against technical, score profiles and what-if weights: drag a slider and the ranking re-orders.</i></sub>

</div>

---

## How it works

```mermaid
flowchart LR
    U["Uploads<br/>BOQ · specification<br/>quotations"] --> R["Read in the browser<br/>PDF · Excel · Word · CSV"]
    R --> X["Extract<br/>type · bidder · lines<br/>terms · parameters"]
    X --> D[("Browser storage<br/>IndexedDB")]
    D --> E["Evaluate<br/>BOQ matching · loadings<br/>compliance · scoring"]
    E --> F["Discrepancies<br/>and savings"]
    E --> Q["Ask"]
    E --> P["Report<br/>PDF · Excel · JSON"]
    Q -. optional .-> A["Assistant<br/>company account<br/>or personal key"]
    P -. optional .-> A
```

- **Everything runs in the browser.** Documents are read, evaluated and stored on the user's device. The site is static, with no build step and no database.
- **One evaluation method for every event.** Each quotation is matched to the BOQ line by line, priced at BOQ quantities, loaded for gaps and terms, checked against the specification and scored with the event's weights. Bidders below the technical pass mark, with critical deviations or with too little scope are not qualified.
- **The assistant is optional.** With it, answers are written in free text, unstructured documents can be read and the report gets a written executive summary. Without it, every feature still works with standard analysis.

<details>
<summary><b>Which assistant is used for a request?</b></summary>

<br>

Users choose on the Sourcing events page (*Assistant → Change*):

1. **Company account** (default when the server has a key): requests go through `/api/assistant`, so the key never reaches the browser. If `ACCESS_CODE` is set, each browser enters the code once.
2. **Personal API key**: a Google Gemini or OpenAI key, verified with one small call and stored only in that browser. Whenever the company account cannot answer (usage limit reached, service busy, key rejected), Ask, document reading and the report explain why and offer **Use your own API key**.
3. **Off**: standard analysis only.

Administrators can also point to any OpenAI-compatible endpoint or a local Ollama server under *Administration → Integrations*.

</details>

---

## Quick start

> **Requirements:** Node.js 18 or later. Any recent Chrome, Edge, Firefox or Safari.

```sh
cp .env.example .env.local          # optional: add GEMINI_API_KEY for the company assistant account
node tools/dev-server.mjs 3000      # site and /api/assistant on http://127.0.0.1:3000
```

- **No key?** Leave `.env.local` empty. The assistant shows as *Off* and everything else works.
- **A free Gemini key** is available from [Google AI Studio](https://aistudio.google.com/apikey).

<details>
<summary><b>All commands</b></summary>

<br>

| Command | What it does |
| :--- | :--- |
| `node tools/dev-server.mjs 3000` | Serves the site with the same headers as production and runs `/api/assistant` from `.env.local` |
| `sh tools/deploy.sh` | Links the Vercel project, copies the assistant settings from `.env.local` and deploys to production |
| `python3 tools/make_documents.py` | Recreates the workspace bid documents in `workspace/<RFQ>/` (needs reportlab, openpyxl, python-docx) |
| `node tools/build-workspace.mjs --check` | Reads every workspace document with the site's own modules and writes `workspace/index.json` (needs xlsx, jszip, pdfjs-dist) |
| `python tests/e2e_test.py` | 148 browser checks: every page, button, chart, upload, export and download, the product tour, plus an axe-core accessibility scan |
| `python tests/assistant_test.py` | Company account and personal-key flows against the live provider (`PERSONAL_KEY=…`) |
| `python tests/fallback_test.py` | With a server whose company key fails: the reason is shown, *Use your own API key* opens the dialog, and answers work with the personal key |
| `python tests/date_shift_test.py` | Opens the workspace with the browser clock in the future and checks the calendar moves with it |
| `python tools/capture_screenshots.py` | Refreshes the images in `docs/images` |

Run `build-workspace.mjs` again after changing the reading or extraction code, because the workspace stores extracted data.

</details>

<details>
<summary><b>Standard workspace</b></summary>

<br>

Loaded automatically on first visit. Event dates move forward in whole weeks to the day the workspace is opened, so offer validity stays realistic.

| RFQ | Package | Site | Status |
| :--- | :--- | :--- | :--- |
| RFQ-2026-014 | HMP-2 Leaching & Purification Package | Hydrometallurgy Plant 2, Hosur | Under evaluation |
| RFQ-2026-017 | Battery Discharge & Dismantling Stations | Pre-treatment Plant 1, Chakan | Under evaluation |
| RFQ-2026-011 | Pre-treatment Line 2: Shredding & Black-Mass Separation | Pre-treatment Plant 1, Chakan | Recommended |
| RFQ-2026-009 | MVR Crystalliser: Nickel & Cobalt Sulphate | Hydrometallurgy Plant 2, Hosur | Clarifications |
| RFQ-2026-006 | Effluent Treatment & ZLD Plant, 150 KLD | Hydrometallurgy Plant 2, Hosur | Awarded |
| RFQ-2026-019 | ICP-OES Analyser for Metals Assay | Central Quality Laboratory, Hosur | Draft, awaiting bids |

*Administration → Data & backup → Restore standard workspace* reloads it at any time; *Clear all data* starts empty.

</details>

---

## Deployment

The live site at **[recova-sourcing-intelligence.vercel.app](https://recova-sourcing-intelligence.vercel.app)** runs on **Vercel** and deploys automatically on every push to `main` of **[github.com/Swe-9/recova-sourcing-intelligence](https://github.com/Swe-9/recova-sourcing-intelligence)**. The site is about 1.5 MB including the workspace documents. pdf.js, SheetJS, JSZip and jsPDF load from public CDNs only when a feature needs them.

```sh
sh tools/deploy.sh
```

Or push the folder to a Git repository and import it in Vercel with framework preset **Other** and an empty build command. `.env.local` is never deployed; add the variables below under *Vercel → Project → Settings → Environment Variables* and redeploy.

<details>
<summary><b>Environment variables</b></summary>

<br>

| Variable | Purpose |
| :--- | :--- |
| `GEMINI_API_KEY` | Google Gemini key for the company assistant account |
| `GEMINI_MODEL` | Default `gemini-3.5-flash-lite` |
| `GEMINI_FALLBACK_MODELS` | Tried in order when the first model is busy, slow or out of quota (each model has its own quota). Default `gemini-3.1-flash-lite,gemini-flash-lite-latest` |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | Any OpenAI-compatible provider, used when no Gemini key is set |
| `ACCESS_CODE` | Optional. When set, browsers must enter this code before using the company account (not set on the live site) |
| `RATE_LIMIT_PER_MIN` | Requests per minute per client address. Default 30 |
| `ALLOWED_ORIGINS` | Extra origins allowed to call `/api/assistant`, comma separated |
| `ALLOW_MODEL_OVERRIDE` | `true` lets users choose the model name |

</details>

<details>
<summary><b>Branding</b></summary>

<br>

Edit `assets/js/config.js` (company, legal name, wordmark, product, department, report prefix, version, statuses and categories) and replace `assets/logo.svg`. Reports, page titles and backups pick up the changes.

</details>

---

## Sample outputs

Reports generated by the live application from the standard workspace are in [docs/sample-outputs](docs/sample-outputs/README.md):

| Event | PDF | Excel | JSON | Discrepancies |
| :--- | :--- | :--- | :--- | :--- |
| RFQ-2026-014 HMP-2 Leaching & Purification | [PDF](docs/sample-outputs/TCE-RFQ-2026-014-evaluation.pdf) | [XLSX](docs/sample-outputs/TCE-RFQ-2026-014-evaluation.xlsx) | [JSON](docs/sample-outputs/TCE-RFQ-2026-014-evaluation.json) | [CSV](docs/sample-outputs/RFQ-2026-014-discrepancies.csv) |
| RFQ-2026-011 Pre-treatment Line 2 Shredding | [PDF](docs/sample-outputs/TCE-RFQ-2026-011-evaluation.pdf) | [XLSX](docs/sample-outputs/TCE-RFQ-2026-011-evaluation.xlsx) | [JSON](docs/sample-outputs/TCE-RFQ-2026-011-evaluation.json) | [CSV](docs/sample-outputs/RFQ-2026-011-discrepancies.csv) |

The full technical architecture (components, pipeline, evaluation method, language model layer, data model, security) is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Screenshots

| | |
| :---: | :---: |
| <img src="docs/images/summary.jpg" alt="Event summary with recommendation, bid ranking and headline figures" width="100%"><br><sub>Summary: recommendation, ranking and headline figures</sub> | <img src="docs/images/commercial.jpg" alt="Commercial view with cost build-up waterfall and line-by-line rates" width="100%"><br><sub>Commercial: cost build-up and line-by-line rates</sub> |
| <img src="docs/images/technical.jpg" alt="Technical compliance donuts and requirement-against-offer matrix" width="100%"><br><sub>Technical: compliance by bidder and parameter</sub> | <img src="docs/images/discrepancies.jpg" alt="Discrepancy breakdown by category and bidder with the findings list" width="100%"><br><sub>Discrepancies: breakdown and every finding</sub> |
| <img src="docs/images/savings.jpg" alt="Savings waterfall from recommended bid to negotiation target" width="100%"><br><sub>Savings: from bid to negotiation target</sub> | <img src="docs/images/document.jpg" alt="Document view with extracted line items that can be corrected" width="100%"><br><sub>Documents: extracted data, ready to correct</sub> |
| <img src="docs/images/ask.jpg" alt="Ask page with an answer about the recommendation and what to close before award" width="100%"><br><sub>Ask: plain-language answers with sources</sub> | <img src="docs/images/report.jpg" alt="Evaluation report with document control" width="100%"><br><sub>Report: PDF, Excel and JSON</sub> |
| <img src="docs/images/settings.jpg" alt="Event settings with scoring weights, evaluation rules and exchange rates" width="100%"><br><sub>Settings: weights, rules and exchange rates</sub> | <img src="docs/images/tour.jpg" alt="Product tour highlighting the price against technical chart" width="100%"><br><sub>Product tour: 30 steps through every page</sub> |

<p align="center"><img src="docs/images/mobile.jpg" alt="Event summary on a phone" width="280"><br><sub>On a phone</sub></p>

---

## Security and privacy

<table>
<tr>
<td width="50%" valign="top">

**Documents stay on the device.** Files are read and stored in the browser's IndexedDB. Nothing is uploaded unless the assistant is used, and then only the question and the relevant excerpts are sent.

**Keys stay where they belong.** The company key lives only in the hosting environment and is used by `/api/assistant`. Personal keys stay in the user's browser and go straight to the provider.

</td>
<td width="50%" valign="top">

**The gateway is locked down.** Calls from other websites are refused, and there is an optional access code, per-client rate limiting, request size limits, a 55-second time budget and no caching of responses.

**Strict browser headers.** Content Security Policy, frame blocking, no MIME sniffing, a strict referrer policy, HSTS and a restrictive permissions policy on every response.

</td>
</tr>
</table>

<details>
<summary><b>More detail: architecture and layout</b></summary>

<br>

```text
index.html               application shell
404.html                 not-found page
assets/app.css           theme
assets/logo.svg          logo
assets/js/config.js      branding, statuses, categories
assets/js/app.js         routing and all views
assets/js/store.js       IndexedDB storage, document pipeline, backup, workspace import
assets/js/readers.js     PDF, Excel, Word, CSV and text readers
assets/js/extract.js     document type, bidder, line items, totals, terms, parameters
assets/js/specs.js       specification values, units and compliance rules
assets/js/engine.js      matching, loadings, scoring, discrepancies, savings
assets/js/assistant.js   provider clients, retrieval, Q&A, executive summary, assisted reading
assets/js/report.js      report model and PDF, Excel and JSON export
api/assistant.js         Vercel function for the company assistant account
workspace/               standard workspace: bid documents and index.json
tools/                   local server, deployment, workspace builders, screenshots (not deployed)
tests/                   browser tests (not deployed)
docs/images/             README images (not deployed)
```

</details>

---

## Known limitations

- Scanned, image-only PDFs need OCR, which is not included. Text-based PDFs, Excel, Word and CSV are read directly.
- Data belongs to one browser on one device. Use *Data & backup* to move events; backups do not include the original files.
- Very unusual table layouts may need corrections in the document view, or a read with the assistant.
- Exchange rates are set per event and are not fetched live.

---

<div align="center">

**[Live site](https://recova-sourcing-intelligence.vercel.app)** · **[Product tour](https://recova-sourcing-intelligence.vercel.app/#/tour)** · **[GitHub](https://github.com/Swe-9/recova-sourcing-intelligence)** · **[Architecture](docs/ARCHITECTURE.md)** · **[Deployment](#deployment)** · **[Sample outputs](docs/sample-outputs/README.md)** · **[Screenshots](#screenshots)**

<sub>Built with JavaScript ES modules, pdf.js, SheetJS, JSZip, jsPDF and Vercel Functions.<br>Recova Materials Pvt Ltd, its people, suppliers and figures are illustrative.</sub>

</div>
