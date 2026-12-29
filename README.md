# Baddi Hardware & Supplies — Local AI Order Workflow Prototype

A complete, offline-ready full-stack prototype demonstrating a reliable, human-in-the-loop AI order extraction workflow for a fictional local hardware store (**Baddi Hardware & Supplies**).

> **Strict Offline & Fictional Guarantee:** This project uses **100% fictional catalog, inventory, customer, and credential data** with **zero external API keys, paid services, or cloud dependencies**. Everything runs locally out of the box.

---

## 1. System Architecture

```mermaid
flowchart LR
    A["Customer Simulator UI\n(React + Vite)"] -->|"POST /api/orders/message\n(message, requestId, simulateMode)"| B["Express API & Order Orchestrator"]
    B --> C{"Idempotency Store\n(requestId cache)"}
    C -->|"Duplicate Key"| A1["Return Cached Order\nHTTP 200 (idempotentReplay: true)"]
    C -->|"New Key"| D{"Cost Ceiling Guard\n(per-request & daily USD)"}
    D -->|"Within Budget"| E["Retry Handler\n(Exponential Backoff + Timeout)"]
    E --> F["Mock AI Agent Service\n(aiAgentService.js)"]
    F -->|"Transient Failure"| E
    E -->|"Retries Exhausted / Timeout"| G["Rule-Based Keyword\nFallback Parser"]
    D -->|"Budget Exceeded"| G
    F -->|"Structured JSON"| H["Zod Schema &\nCatalog Validator\n(Anti-Hallucination)"]
    G -->|"Structured JSON"| H
    H -->|"Schema Invalid"| G
    H -->|"Validated Items\n+ Rejected SKUs"| I["Stock Availability Check\n(stock.json + holds)"]
    I --> J["Proposed Order Status\nREADY_FOR_APPROVAL /\nNEEDS_CLARIFICATION /\nINSUFFICIENT_STOCK"]
    J --> K["Human Approval UI\n(React Admin Panel)"]
    K -->|"POST /approve or /reject\n(x-admin-token required)"| L{"Admin Auth Middleware\n401 if invalid"}
    L -->|"Valid Token"| M["Commit or Release Stock Hold\n& Record Decision"]
    B -.-> N["Structured JSON Logger\n(Stdout + In-Memory Audit Trail)"]
```

---

## 2. Repository Structure

```text
ai-workflow/
├── backend/
│   ├── package.json
│   ├── src/
│   │   ├── app.js                     # Testable Express app factory
│   │   ├── server.js                  # HTTP entrypoint (port 3001)
│   │   ├── config.js                  # Local config (pricing, ceilings, retries, mock token)
│   │   ├── data/
│   │   │   ├── catalog.json           # 10 fictional hardware SKUs & keyword aliases
│   │   │   └── stock.json             # Mock inventory counts, reorder levels, aisles
│   │   ├── middleware/
│   │   │   └── adminAuth.js           # x-admin-token guard (returns 401 Unauthorized)
│   │   └── services/
│   │       ├── aiAgentService.js      # Deterministic Mock LLM + fault/hallucination toggles
│   │       ├── fallbackParser.js      # Zero-cost rule-based keyword fallback parser
│   │       ├── retryHandler.js        # Exponential backoff + timeout wrapper
│   │       ├── validatorService.js    # Zod strict schema + catalog anti-hallucination guard
│   │       ├── stockService.js        # Stock checks, temporary holds, commit/release
│   │       ├── costTracker.js         # Token & USD cost tracker + per-request/daily ceilings
│   │       ├── idempotencyStore.js    # requestId response cache
│   │       ├── orderStore.js          # In-memory proposed orders store
│   │       ├── logger.js              # Single-line structured JSON logger
│   │       └── orderOrchestrator.js   # End-to-end pipeline coordinator
│   └── tests/
│       └── api.test.js                # 12 automated Vitest + Supertest tests
├── frontend/
│   ├── package.json
│   ├── vite.config.js                 # Proxies /api to http://localhost:3001
│   ├── index.html
│   └── src/
│       ├── main.jsx
│       ├── App.jsx                    # Two-panel workspace + live telemetry bar
│       ├── api.js                     # Local REST client
│       ├── index.css                  # Offline industrial hardware-store theme
│       └── components/
│           ├── CustomerPanel.jsx      # 1-click scenarios, custom input, replay & fault toggles
│           ├── AdminPanel.jsx         # Approval queue, live stock tab, JSON audit logs tab
│           └── StatusBadge.jsx        # Status & extraction source badges
└── README.md
```

---

## 3. Sample Input / Output JSON

### Case 1 — Normal Request (`READY_FOR_APPROVAL`)

**Input (`POST /api/orders/message`):**
```json
{
  "requestId": "req-normal-001",
  "customerName": "Ramesh Verma",
  "message": "need 4 taps and 10 metres of pipe"
}
```

**Output (`HTTP 201`):**
```json
{
  "orderId": "ORD-123456-A1B2C3",
  "requestId": "req-normal-001",
  "customerName": "Ramesh Verma",
  "rawMessage": "need 4 taps and 10 metres of pipe",
  "status": "READY_FOR_APPROVAL",
  "humanDecision": "PENDING",
  "extractionSource": "MOCK_LLM",
  "fallbackReason": null,
  "urgency": "NORMAL",
  "confidence": 0.95,
  "ambiguities": [],
  "extractedData": {
    "items": [
      {
        "sku": "BHS-TAP-001",
        "name": "Standard Brass Bib Tap (15mm)",
        "category": "Plumbing",
        "unit": "pcs",
        "unitPrice": 320,
        "quantity": 4,
        "confidence": 0.95,
        "rawMention": "4 taps"
      },
      {
        "sku": "BHS-PIP-001",
        "name": "UPVC Water Pipe (1/2 inch)",
        "category": "Pipes",
        "unit": "metres",
        "unitPrice": 85,
        "quantity": 10,
        "confidence": 0.95,
        "rawMention": "10 pipe"
      }
    ],
    "rejectedItems": [],
    "hallucinationDetected": false,
    "urgency": "NORMAL",
    "confidence": 0.95,
    "ambiguities": []
  },
  "stockCheck": {
    "allSufficient": true,
    "hasMissingQuantity": false,
    "estimatedOrderValue": 2130,
    "items": [
      {
        "sku": "BHS-TAP-001",
        "name": "Standard Brass Bib Tap (15mm)",
        "requestedQty": 4,
        "unit": "pcs",
        "availableQty": 42,
        "aisle": "A1",
        "status": "IN_STOCK",
        "shortfall": 0,
        "lineTotal": 1280
      },
      {
        "sku": "BHS-PIP-001",
        "name": "UPVC Water Pipe (1/2 inch)",
        "requestedQty": 10,
        "unit": "metres",
        "availableQty": 150,
        "aisle": "B2",
        "status": "IN_STOCK",
        "shortfall": 0,
        "lineTotal": 850
      }
    ]
  },
  "stockHold": [
    { "sku": "BHS-TAP-001", "quantity": 4 },
    { "sku": "BHS-PIP-001", "quantity": 10 }
  ],
  "retryInfo": { "attempts": 1 },
  "tokenUsage": {
    "inputTokens": 204,
    "outputTokens": 85,
    "totalTokens": 289,
    "estimatedCostUsd": 0.000082,
    "model": "mock-llm-flash-v1"
  },
  "idempotentReplay": false
}
```

### Case 2 — Ambiguous Product (`NEEDS_CLARIFICATION`)

**Input:**
```json
{
  "requestId": "req-ambig-001",
  "customerName": "Priya Thakur",
  "message": "send me some pipes and a good wrench"
}
```

**Output (key fields, `HTTP 201`):**
```json
{
  "orderId": "ORD-123490-D4E5F6",
  "requestId": "req-ambig-001",
  "status": "NEEDS_CLARIFICATION",
  "humanDecision": "PENDING",
  "extractionSource": "MOCK_LLM",
  "urgency": "NORMAL",
  "confidence": 0.46,
  "ambiguities": [
    "Unspecified quantity for \"pipes\" (\"some\"). Please specify exact metres.",
    "Pipe type is ambiguous: UPVC Water Pipe (1/2 inch, BHS-PIP-001) vs GI Heavy Duty Pipe (1 inch, BHS-PIP-002).",
    "Wrench specification is ambiguous (\"good wrench\"): Adjustable Spanner Wrench (10 inch, BHS-WRN-001) vs Pipe Wrench Heavy Duty (14 inch, BHS-WRN-002)."
  ],
  "extractedData": {
    "items": [
      { "sku": "BHS-PIP-001", "quantity": null, "unit": "metres", "confidence": 0.44 },
      { "sku": "BHS-WRN-001", "quantity": 1, "unit": "pcs", "confidence": 0.48 }
    ],
    "rejectedItems": [],
    "hallucinationDetected": false
  },
  "stockHold": []
}
```

### Case 3 — Stock Unavailable (`INSUFFICIENT_STOCK`)

**Input:**
```json
{
  "requestId": "req-oos-001",
  "customerName": "Vikram Industrial Works",
  "message": "need 500 brass taps immediately"
}
```

**Output (key fields, `HTTP 201`):**
```json
{
  "orderId": "ORD-123522-789ABC",
  "requestId": "req-oos-001",
  "status": "INSUFFICIENT_STOCK",
  "humanDecision": "PENDING",
  "extractionSource": "MOCK_LLM",
  "urgency": "HIGH",
  "confidence": 0.95,
  "ambiguities": [],
  "stockCheck": {
    "allSufficient": false,
    "hasMissingQuantity": false,
    "estimatedOrderValue": 160000,
    "items": [
      {
        "sku": "BHS-TAP-001",
        "name": "Standard Brass Bib Tap (15mm)",
        "requestedQty": 500,
        "unit": "pcs",
        "availableQty": 42,
        "aisle": "A1",
        "status": "INSUFFICIENT_STOCK",
        "shortfall": 458,
        "lineTotal": 160000
      }
    ]
  },
  "stockHold": []
}
```

---

## 4. Tech Stack Justification

- **Node.js + Express (Backend):** Ideal for lightweight, I/O-bound, event-driven workflow orchestration (timeouts, exponential backoff retries, idempotency caching, and non-blocking stock checks). Shares JSON natively with catalog data, AI payloads, Zod schemas, and structured logs without serialization friction.
- **Zod (Validation):** Enforces strict runtime contracts on every AI response before downstream inventory checks run, blocking malformed JSON or out-of-range fields early.
- **React + Vite (Frontend):** Enables fast local HMR and clean component separation between the **Customer Simulator** and **Store Admin Approval Queue**, with zero external CSS/font dependencies so it stays fully offline.
- **Vitest + Supertest (Automated Tests):** Fast ESM-native test runner that exercises the full Express request/response pipeline directly without needing to spin up external databases or live ports.

---

## 5. Cost Estimation per 100 Requests

Pricing assumption modeled after lightweight production LLMs (e.g., **GPT-4o-mini** / **Gemini Flash** tier):

| Parameter | Assumed Value |
| --- | --- |
| Input token rate | `$0.15` per 1,000,000 tokens |
| Output token rate | `$0.60` per 1,000,000 tokens |
| Average input tokens / request (system prompt + compact catalog + customer message) | `250` tokens |
| Average output tokens / request (structured JSON items, confidence, ambiguities) | `150` tokens |
| Retry overhead (transient errors/timeouts before succeeding or falling back) | `10%` extra AI calls |
| Rule-based fallback cost | `$0.00` (local deterministic code) |

### Step-by-Step Math

1. **Cost per single LLM call:**
   - Input cost: `(250 / 1,000,000) × $0.15 = $0.0000375`
   - Output cost: `(150 / 1,000,000) × $0.60 = $0.0000900`
   - Subtotal per call: `$0.0000375 + $0.0000900 = $0.0001275`

2. **Base cost for 100 requests:**
   - `100 × $0.0001275 = $0.01275`

3. **Retry overhead (10% = 10 extra attempts):**
   - `10 × $0.0001275 = $0.001275`

4. **Total estimated cost for 100 requests:**
   - **`$0.01275 + $0.001275 = $0.014025` (~1.4 cents USD per 100 orders)**
   - Configured demo ceilings in `backend/src/config.js`: `$0.005` per request and `$0.25` per day (covers ~1,780+ average requests/day before automatic fallback to the zero-cost rule parser).

---

## 6. Reliability, Security & Observability Features

- **Idempotency:** Unique `requestId` / `idempotencyKey` (or `x-idempotency-key` header) prevents duplicate order creation, duplicate stock holds, and duplicate token billing.
- **Retries with Exponential Backoff:** Configurable retry wrapper (`maxRetries: 2`, exponential delay) with timeout enforcement (`AI_TIMEOUT_MS`).
- **Rule-Based Fallback:** Automatically activates when AI retries are exhausted, when output fails strict Zod schema validation, or when the cost ceiling is exceeded.
- **Anti-Hallucination Catalog Validator:** Any SKU returned by the AI that does not exist in `catalog.json` is stripped from orderable items, flagged in `rejectedItems`, and forces `NEEDS_CLARIFICATION`.
- **Mock Admin Auth (`x-admin-token`):** Protected endpoints (`/approve`, `/reject`, `/admin/reset`) return `401 Unauthorized` without the valid local token (`baddi-admin-local-2026`).
- **Structured JSON Logging:** Logs every pipeline stage (`REQUEST_RECEIVED`, `IDEMPOTENT_REPLAY`, `COST_CEILING_EXCEEDED`, `AI_EXTRACTION_RETRY`, `AI_EXTRACTION_SUCCESS`, `FALLBACK_PARSER_EXECUTED`, `HALLUCINATION_PREVENTED`, `VALIDATION_COMPLETED`, `STOCK_CHECK_COMPLETED`, `ORDER_PROPOSED`, `HUMAN_DECISION_RECORDED`) as JSON to stdout and exposes them via `GET /api/logs`.

---

## 7. Step-by-Step Setup & Run Instructions

### Prerequisites
- Node.js 18+ (tested on Node `v26.14.0`) and npm.
- *Windows PowerShell note:* If `npm.ps1` is blocked by execution policy, use `npm.cmd` instead of `npm`.

### 1. Install Dependencies
```bash
# Terminal 1 — Backend
cd backend
npm install

# Terminal 2 — Frontend
cd frontend
npm install
```

### 2. Run Automated Tests (Backend)
```bash
cd backend
npm test
```
Covers all required scenarios:
- Normal (`READY_FOR_APPROVAL`), Ambiguous (`NEEDS_CLARIFICATION`), and Out-of-Stock (`INSUFFICIENT_STOCK`) cases
- Hallucination prevention (fake SKU `BHS-GLD-999` stripped & flagged)
- Repeated event idempotency (duplicate `requestId` processed once, held once)
- Unauthorized access (`401` on missing/invalid `x-admin-token`)
- AI crash & timeout retries + graceful rule-based fallback
- Transient failure retry recovery (attempt 1 fails, attempt 2 succeeds)
- Cost ceiling enforcement (falls back to zero-cost parser)
- Malformed JSON schema failure recovery
- Stock hold release on order rejection & commit on order approval
- Structured audit log recording

### 3. Run the Full Stack Locally
```bash
# Terminal 1 — Start Express backend (http://localhost:3001)
cd backend
npm start

# Terminal 2 — Start React Vite frontend (http://localhost:5173)
cd frontend
npm run dev
```

Open `http://localhost:5173` in your browser. Use the **1-click scenario buttons** on the left, test **AI simulation modes** (crash, timeout, hallucination, malformed JSON, budget exceeded), try **Replay Last Key** for idempotency, and toggle **Simulate 401** in the Admin panel to verify auth enforcement.

> **Default fictional local admin token:** `baddi-admin-local-2026` (override via `ADMIN_TOKEN` env var).
