
# Oushad

### Speak. Order. Fulfil.

![React](https://img.shields.io/badge/React-Frontend-61DAFB)
![Node.js](https://img.shields.io/badge/Node.js-Backend-339933)
![MySQL](https://img.shields.io/badge/MySQL-Database-4479A1)
![Docker](https://img.shields.io/badge/Docker-Ready-2496ED)
![API Keys](https://img.shields.io/badge/External_API_Keys-Not_Required-2E7D32)

Oushad is a multilingual, voice-first B2B pharmacy procurement platform designed for Indian medical retailers and distributors.

It enables retailers to place medicine orders using their preferred language, allows distributors to confirm available stock, and maintains a consistent commercial record throughout the procurement process.

Built for the **Scaler × Wispr Flow Build for Bharat Hackathon**.

**Theme:** Livelihoods and Small Business.

## Demo Video

**[Watch the Oushad hackathon demo on YouTube](https://youtu.be/zH8ksRHE1fI)**

---

## The Problem

Medicine procurement in India frequently takes place through phone calls, messages and spoken conversations.

While these methods are convenient, they introduce several operational challenges:

- Similar medicine names and strengths can cause misunderstandings.
- Quantities, pack sizes and units may be communicated incorrectly.
- Retailers may discover stock shortages only after placing an order.
- Retailers often need to contact multiple distributors to fulfil their requirements.
- Language differences create communication barriers.
- Unclear commercial terms can lead to billing discrepancies.
- Tracking orders across multiple conversations is difficult.

Oushad aims to simplify this process without forcing retailers and distributors to abandon their natural way of communicating.

### Real-World Problem Discovery

The idea behind Oushad originated from a procurement problem encountered by our team in a real-life context.

To better understand the problem, we spoke with 2–3 pharmacy retailers and a medical representative about medicine ordering, stock availability and communication between retailers and distributors.

These preliminary conversations helped guide our problem exploration and product design.

They were not a formal market research study. We do not claim measured business outcomes, customer commitments or validated market demand.

---

## Our Solution

Oushad converts spoken medicine orders into structured, reviewable procurement transactions.

Retailers can speak naturally using Wispr Flow or supported browser speech recognition. The system extracts medicine names, strengths, quantities and units, validates them against a catalog, and prepares an order for distributor review.

Distributors confirm available quantities, and Oushad calculates the corresponding payable amount. If commercial terms change, the retailer must review and accept the revised order.

Unavailable medicines can be sourced from alternative distributors through separate, explicitly reviewed orders.

Both parties can communicate using different supported languages while maintaining one consistent English commercial ledger.

---

## Key Features

| Feature | Description |
| --- | --- |
| Voice-first ordering | Place medicine orders using Wispr Flow or supported browser speech recognition. |
| Multilingual extraction | Process supported regional and mixed-language procurement expressions. |
| Language preferences | Retailers and distributors can select their preferred interface language. |
| Cross-language communication | Structured order updates are rendered in the recipient's preferred language. |
| Medicine validation | Review exact medicine names, strengths, pack sizes and catalog SKUs. |
| Distributor confirmation | Distributors review and confirm available quantities. |
| Inventory reservation | Reserve confirmed stock using transactional database operations. |
| Partial order acceptance | Retailers review and accept changed commercial terms. |
| Pending medicines | Identify medicines that the original distributor could not supply. |
| Alternative distributors | Discover alternative suppliers offering matching catalog products. |
| Notifications | Persistent order notifications with read/unread tracking. |
| Delivery tracking | Track confirmed, dispatched and delivered orders. |
| English ledger | Maintain a consistent English commercial transaction record. |
| Order summaries | Download or print confirmed order summaries. |
| Demo access | Explore retailer and distributor workflows using illustrative data. |
| Keyless operation | Run the application without external application API keys. |

---

## How Oushad Works

### Retailer

1. Sign in as a retailer.
2. Select a preferred language.
3. Choose a distributor.
4. Dictate or type a medicine order.
5. Review extracted medicines, quantities, strengths and pack sizes.
6. Resolve ambiguous medicine matches.
7. Submit the order.
8. Receive the distributor's confirmation.
9. Review available quantities and the revised payable amount.
10. Accept changed commercial terms.
11. Source pending medicines from alternative distributors if required.
12. Track dispatch and delivery.
13. Review the English ledger or download the confirmed order summary.

### Distributor

1. Sign in as a distributor.
2. Select a preferred language.
3. Receive notifications for incoming orders.
4. Review requested medicines and current inventory availability.
5. Confirm available quantities.
6. Make supported voice-based or manual quantity adjustments.
7. Reserve confirmed stock.
8. Wait for retailer acceptance when commercial terms change.
9. Dispatch confirmed orders.
10. Track delivery confirmation and commercial records.

---

## Multilingual Communication

A major objective of Oushad is to reduce language barriers between Indian retailers and distributors.

The retailer and distributor can use different preferred languages while communicating through the same underlying transaction.

For example:

- A retailer places an order in Kannada.
- The order information is rendered in Hindi for the distributor.
- The distributor confirms that only part of the requested quantity is available.
- The retailer receives the corresponding shortage notification in Kannada.

The system uses structured transaction events and deterministic localized templates rather than unrestricted free-form translation.

Medicine identities, quantities, prices, inventory values and commercial terms remain consistent across languages.

### Voice Input Methods

| Input method | Support |
| --- | --- |
| Wispr Flow | Recommended for regional and mixed-language dictation. |
| Browser microphone | English, where supported by the browser. |
| Typed input | Supported as a fallback. |
| Sample orders | Clearly labelled examples for demonstration and evaluation. |
| Local Whisper.cpp | Optional experimental local transcription path. |

Regional and mixed-language extraction capabilities remain experimental and are limited to supported procurement expressions.

Language support and live speech-recognition accuracy should not be treated as equivalent.

---

## System Architecture

```mermaid
flowchart TD
    A[Voice or Typed Input] --> B[Editable Transcript]
    B --> C[Deterministic NLP Extraction]
    C --> D[Medicine Catalog Validation]
    D --> E{Ambiguous Medicine?}

    E -->|Yes| F[User Clarification]
    F --> D

    E -->|No| G[Retailer Order Review]
    G --> H[Submit Order]
    H --> I[Distributor Notification]
    I --> J[Inventory Availability Check]
    J --> K[Distributor Confirmation]
    K --> L[Transactional Stock Reservation]

    L --> M{Commercial Terms Changed?}
    M -->|Yes| N[Retailer Acceptance]
    M -->|No| O[Confirmed Order]
    N --> O

    O --> P[Dispatch]
    P --> Q[Delivery Confirmation]
    Q --> R[English Commercial Ledger]

    O --> S{Pending Medicines?}
    S -->|Yes| T[Alternative Distributor]
    T --> U[Separate Order Review]
    U --> H
```

---

## Keyless Architecture

Oushad has been designed to operate without external application API keys.

The current implementation uses:

- Deterministic multilingual natural language processing.
- Unicode and number normalization.
- Catalog-grounded medicine matching.
- Rule-based validation.
- Structured transaction events.
- Localized communication templates.
- Transactional database operations.
- Integer-paise financial calculations.

The current application does not use an LLM.

Wispr Flow operates as a user-side desktop dictation tool rather than through a developer API integration.

Browser speech recognition may depend on the browser provider's online services. Therefore, keyless operation does not necessarily mean fully offline operation.

Optional local Whisper.cpp transcription provides an experimental local speech path.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, Vite |
| Backend | Node.js, Express.js |
| Database | MySQL |
| Containerization | Docker, Docker Compose |
| Primary dictation | Wispr Flow |
| Browser voice input | Web Speech API |
| Optional local transcription | Whisper.cpp |
| Natural language processing | Deterministic multilingual NLP |
| Medicine matching | Catalog-grounded validation |
| Multilingual communication | Localized structured templates |
| Financial calculations | Integer-paise arithmetic |
| Version control | Git, GitHub |

---

## Getting Started

### Prerequisites

- Git
- Docker
- Docker Compose

Wispr Flow is recommended for voice-first interaction but is not mandatory for starting or exploring the application.

### Installation

Clone the repository:

```bash
git clone https://github.com/Joemon24/Oushad.git
cd Oushad
```

Start the application:

```bash
docker compose up --build -d
```

Check the running services:

```bash
docker compose ps
```

Open the application:

**http://localhost:3000**

No external application API keys or mandatory `.env` file are required.

### View Logs

```bash
docker compose logs -f
```

### Stop the Application

```bash
docker compose down
```

Avoid deleting Docker volumes unless you intentionally want to remove stored application data.

---

## Demo Access

The application includes illustrative demo accounts for exploring both sides of the procurement workflow.

| Role | Email | Demo Password |
| --- | --- | --- |
| Retailer | retailer@oushad.demo | DealProof-demo-2026! |
| Distributor | distributor@oushad.demo | DealProof-demo-2026! |

Alternatively, use the labelled demo access controls available on the sign-in page.

The demo password retains its historical value for compatibility with existing installations.

Existing account IDs, orders and reservations remain associated with the same users.

A different demo password can be configured using `DEMO_PASSWORD` for a fresh installation.

These credentials are intended only for the illustrative demo environment and must not be used as production credentials.

---

## Repository Structure

```text
Oushad/
├── procurement/          # Active procurement application
│   ├── server/           # Backend and business logic
│   ├── web/              # React frontend
│   ├── languages/        # Multilingual language packs
│   ├── migrations/       # Database migrations
│   └── tests/            # Automated tests
├── docs/                 # Technical documentation
├── scripts/              # Development utilities
├── backend/              # Archived prototype backend
├── frontend/             # Archived prototype frontend
├── Dockerfile            # Archived prototype Dockerfile
├── docker-compose.yml    # Active application orchestration
├── .env.example          # Optional configuration examples
└── README.md
```

The active Oushad application is located in `procurement/`.

The root-level `backend/`, `frontend/` and `Dockerfile` belong to an earlier prototype. Docker Compose starts the active procurement application and its MySQL database.

---

## Testing and Evaluation

Run the following commands from the repository root:

```bash
npm --prefix procurement ci
npm --prefix procurement test
npm --prefix procurement run voice:eval
npm --prefix procurement run build
```

### Reported Verification Results

The latest reported local verification includes:

| Evaluation | Result |
| --- | ---: |
| Procurement tests | 76 |
| Passing tests | 74 |
| Failed tests | 0 |
| Optional MySQL tests skipped | 2 |
| Core authored extraction fixtures | 40 |
| Additional authored extraction fixtures | 176 |
| Total authored extraction fixtures | 216 |

The two optional MySQL tests were skipped when the required test database URLs were unset.

MySQL integration testing should use an isolated, disposable test database.

### Evaluation Coverage

The evaluation suite covers supported aspects of:

- Medicine name extraction.
- Quantity and number normalization.
- Strength and pack-size recognition.
- Ambiguous medicine matching.
- Quantity conflict detection.
- Multilingual procurement expressions.
- Inventory and order validation.
- Commercial transaction consistency.

The authored fixtures measure text extraction behavior. They do not establish real-world speech-recognition accuracy.

Browser, live dictation and Docker checks should be repeated in the environment used for demonstration.

---

## Medicine Reference and Safety

Medicine reference data is used to assist name recognition and catalog matching.

A recognized medicine name does not necessarily establish:

- The correct medicine strength.
- The correct formulation.
- The correct pack size.
- Availability from a particular distributor.
- A valid orderable catalog SKU.

Oushad requires review of ambiguous medicine identities and does not automatically substitute clinically similar products.

Optional public RxNav lookup and saved reference catalogs are experimental recognition aids, not authoritative sources of supplier inventory.

See [Medicine Reference Documentation](docs/MEDICINE_REFERENCE.md) for further details.

Oushad is a procurement prototype. It does not provide medical advice, treatment recommendations or prescription decisions.

---

## Third-Party Dependencies

| Dependency | Purpose | Limitation |
| --- | --- | --- |
| Wispr Flow | User-side voice dictation | Requires the user's supported dictation environment and may be subject to provider pricing or availability. |
| Web Speech API | Browser speech recognition and synthesis | Browser-dependent and may require internet connectivity. |
| Whisper.cpp | Optional local transcription | Experimental and may require additional local model setup. |
| RxNav | Optional medicine-name lookup | Reference data does not establish Indian distributor availability. |
| Docker | Application packaging | Requires Docker-compatible infrastructure. |
| MySQL | Persistent transaction and inventory storage | Requires a running database service. |

The core procurement workflow does not require external application API keys or paid LLM inference.

Typed input and supported sample orders remain available when speech services are unavailable.

---

## Current Limitations

Oushad is currently a hackathon prototype.

- Deterministic NLP supports defined procurement expressions rather than unrestricted conversation.
- Regional and mixed-language extraction remains experimental.
- Voice recognition depends on the user's browser and dictation environment.
- Some regional languages may require additional normalization rules.
- Medicine references require exact catalog validation.
- Demo stock, suppliers and prices are illustrative.
- Supplier discovery depends on available catalog and inventory information.
- Live speech-recognition accuracy has not been established through a comprehensive real-world benchmark.
- Preliminary retailer conversations do not establish measured commercial impact.
- The application has not been certified for production pharmacy procurement operations.

---

## Future Scope

The following features represent planned developments and are not claims about the current implementation.

### 1. LLM-Powered Order Understanding

Introduce language models to improve understanding of complex, conversational medicine orders.

Potential improvements include:

- Flexible natural language understanding.
- Unfamiliar procurement expressions.
- Multilingual code-switching.
- Context-aware spoken corrections.
- Multi-turn clarification.
- Structured output extraction.

LLM outputs would remain subject to deterministic validation and human review.

### 2. AI Reliability and Evaluation

Develop a more robust extraction and validation architecture.

- Independent rule-based and LLM extraction.
- Cross-checking between extraction systems.
- Evidence-grounded field validation.
- Confidence calibration.
- Ambiguity detection.
- Expanded multilingual evaluation datasets.
- Failure analysis and production monitoring.
- Human confirmation for uncertain medicine identities.

### 3. Advanced Speech Recognition

Improve voice-first interactions in realistic pharmacy environments.

- Regional-language speech recognition.
- Medicine-name transcription improvements.
- Background noise handling.
- Mixed-language recognition.
- Improved local speech model performance.
- More comprehensive speech-recognition evaluation.

### 4. Expanded Multilingual Communication

Extend accessibility across Indian languages.

- Additional regional languages.
- Context-aware business communication.
- Localized spoken order summaries.
- More comprehensive interface localization.
- Native-speaker evaluation.
- Consistent cross-language commercial records.

### 5. Pharmacy and Distributor Integrations

Connect Oushad with real procurement systems.

- Verified distributor catalogs.
- Live inventory synchronization.
- ERP integrations.
- Pharmacy management system integrations.
- Automated purchase-order synchronization.
- Distributor onboarding.
- Supplier availability verification.

### 6. Intelligent Procurement

Introduce data-driven procurement assistance using actual business records.

- Historical order suggestions.
- Demand forecasting.
- Reorder reminders.
- Supplier price comparisons.
- Stock replenishment suggestions.
- Availability-based procurement planning.

### 7. Production Readiness

Prepare Oushad for real-world commercial adoption.

- Stronger identity verification.
- Advanced organization-level permissions.
- Comprehensive audit trails.
- Scalable infrastructure.
- Security and privacy reviews.
- Data protection mechanisms.
- Applicable regulatory and commercial compliance assessments.
- Real pharmacy and distributor pilot programs.

### AI Reliability Principle

A future LLM may assist with understanding user intent, but it must never become the authoritative source for medicine identity, inventory quantities, prices or financial calculations.

Exact catalog validation, deterministic business rules and human confirmation remain essential.

An LLM must never invent a medicine substitute, price or available stock quantity.

---

## Go-to-Market Strategy

Oushad's initial target users are independent Indian pharmacy retailers and local medicine distributors.

The proposed launch approach is:

1. Conduct additional interviews with pharmacy retailers and distributors.
2. Identify recurring procurement communication problems.
3. Pilot the platform with a small number of consenting businesses.
4. Measure order corrections, procurement time and shortage-resolution outcomes.
5. Improve multilingual extraction using consented, representative data.
6. Integrate verified distributor catalogs and inventory systems.
7. Expand through retailer and distributor referrals.

This is a proposed launch strategy. No completed commercial pilot or measured business impact is currently claimed.

---

## Project Vision

Oushad aims to make medicine procurement simpler, more accessible and less dependent on language.

The long-term vision is a reliable multilingual procurement platform where retailers and distributors can communicate naturally while maintaining accurate, consistent commercial records.

**Speak in your language. Order with clarity. Fulfil with confidence.**

---

## Hackathon

**Event:** Scaler × Wispr Flow Build for Bharat

**Theme:** Livelihoods and Small Business

**Project:** Oushad

**Repository:** https://github.com/Joemon24/Oushad

---

<p align="center">
  <strong>Oushad</strong><br>
  Speak. Order. Fulfil.
</p>
