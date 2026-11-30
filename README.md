# Oushad

**Speak. Order. Fulfil.**

Oushad is a multilingual, voice-first B2B pharmacy procurement prototype for Indian medical retailers and distributors. It was built for the Scaler × Wispr Flow Build for Bharat Hackathon under Livelihoods and Small Business.

## The real-world problem

Medicine orders often move through calls, messages and spoken conversations. Similar names, strengths, pack sizes and quantities can be misunderstood. A retailer may learn about unavailable stock only after sending an order, then contact another distributor. Language differences and unclear commercial terms add work for both parties.

### Problem discovery

Our team encountered this procurement problem in a real-life context. We spoke with 2–3 pharmacy retailers and a medical representative about medicine ordering and availability. These were preliminary conversations, not a formal market research study. We have no documented interview quotations or measured outcomes to report.

## Our solution

Oushad lets a retailer dictate or type an order, inspect every exact catalog item, and submit it for distributor review. Wispr Flow can insert desktop dictation into the editable order field. The browser microphone is offered for English where the browser supports it. Regional and mixed-language text can be entered through Wispr Flow or typing and passes through deterministic language packs. The distributor confirms available quantities, and the retailer accepts changed terms. The system tracks notifications, stock reservations, alternative supplier orders, dispatch, delivery, and an English commercial ledger. Both parties may use different interface languages while the transaction data remains consistent.

### How an order works

1. The retailer dictates or types an order.
2. Oushad extracts medicine names, strengths, quantities and units.
3. The retailer reviews exact catalog SKUs and submits.
4. The distributor receives an order notification and checks stock.
5. The distributor confirms available quantities. Oushad reserves stock and calculates the payable amount.
6. The retailer accepts any changed commercial terms.
7. Pending medicines can be ordered from another distributor.
8. Confirmed orders move through dispatch and delivery. Both parties can review the English commercial record.

## Key features

Implemented features include retailer and distributor authentication, preferred interface languages, editable transcripts, deterministic extraction, exact SKU review, inventory checks, transactional reservations, partial-order acceptance, supplier search for pending medicines, notifications with read state, and downloadable order summaries. The demo also includes illustrative stock and order data.

Experimental capabilities include regional and mixed-language extraction patterns, medicine-name suggestions from unverified reference data, optional public RxNav name lookup, and optional local Whisper.cpp transcription. The 40 + 176 authored text fixtures measure extraction behavior on written inputs. They do not measure live speech accuracy. [Medicine reference details](docs/MEDICINE_REFERENCE.md) describe source limitations.

## Keyless architecture and technology

The app uses React, Vite, Node.js, Express, MySQL, Docker Compose, deterministic multilingual NLP, catalog-grounded matching, rule-based validation, structured transaction events, localized message templates, and integer-paise calculations. It requires no external application API key. Wispr Flow is a user-side desktop dictation tool. Browser speech recognition may use the browser provider's online service. Local Whisper.cpp is an optional offline speech path. Oushad does not use an LLM.

```mermaid
flowchart LR
  A[Voice or typed input] --> B[Editable transcript]
  B --> C[Deterministic extraction]
  C --> D[Catalog validation]
  D --> E[Retailer order review]
  E --> F[Distributor stock confirmation]
  F --> G[Inventory reservation]
  G --> H[Retailer accepts changed terms]
  H --> I[Dispatch and delivery]
  I --> J[English ledger]
```

## Getting started

Clone the repository, then start the procurement app and MySQL from the repository root. Docker Compose uses port 3000 by default and does not require a `.env` file.

```sh
git clone https://github.com/Gagan563/Dealproof.git
cd Dealproof
docker compose --env-file /dev/null up --build -d
docker compose --env-file /dev/null ps
```

Open http://localhost:3000. Demo access appears on the sign-in page.

| Role | Email | Password |
| --- | --- | --- |
| Retailer | retailer@oushad.demo | DealProof-demo-2026! |
| Distributor | distributor@oushad.demo | DealProof-demo-2026! |

The demo password retains its historical value so existing installations can keep their password hashes. The two email addresses migrate in place. Existing account IDs, orders and reservations remain associated with the same users. Configure a different password with `DEMO_PASSWORD` for a fresh demo installation.

The active app is in `procurement/`. Root `backend/`, `frontend/` and the root `Dockerfile` are archived prototype code. Docker Compose starts the procurement app and MySQL.

## Testing and evaluation

Run from the repository root.

```sh
npm --prefix procurement ci
npm --prefix procurement test
npm --prefix procurement run voice:eval
npm --prefix procurement run build
```

The latest local verification reported 76 procurement tests, with 74 passing and two optional MySQL tests skipped when test database URLs were unset. The authored multilingual evaluation includes 40 core fixtures and 176 additional extraction fixtures. Browser and Docker checks must be repeated on the installation where the demo runs. The optional MySQL integration suite requires a disposable test database.

## Current limitations

Deterministic extraction recognizes defined procurement expressions and requires review for ambiguity. Regional voice input primarily relies on Wispr Flow and the user's dictation environment. English browser recognition depends on browser support and may require internet. Reference medicine names do not establish supplier stock or an orderable SKU. Demo stock and prices are illustrative. Oushad is a hackathon prototype and has not been certified for production pharmacy operations.

## Future scope

These are plans, not current features.

- **LLM-powered understanding.** Handle complex conversational orders, unfamiliar phrases, code-switching and spoken corrections with structured output checked by deterministic rules.
- **AI reliability.** Cross-check independent extractors, retain evidence, calibrate confidence, expand multilingual evaluations and monitor failures. Ambiguous medicine identity remains subject to human confirmation.
- **Speech recognition.** Improve regional-language medicine transcription, noise handling and practical local model performance.
- **Multilingual communication.** Expand Indian language support and localized spoken summaries while preserving authoritative medicine and financial fields.
- **Integrations.** Connect real distributor catalogs, live inventory, ERP and pharmacy management systems, with supplier onboarding and purchase-order synchronization.
- **Procurement intelligence.** Use actual business data for reorder reminders, demand forecasts, supplier comparisons and stock replenishment suggestions.
- **Production readiness.** Strengthen identity verification, role controls, audit trails, scalable infrastructure, security and privacy reviews, applicable compliance assessments, and real pilot programs.

A future LLM could assist understanding. Exact medicine identity, stock and commercial terms would still require deterministic validation and human confirmation. It must never invent a medicine substitute, price or stock quantity.
