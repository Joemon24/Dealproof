# Kannada speech, deterministic catalog and concise notification fixes

Base: main f1176b7. Changes are isolated on local branch `fix/voice-catalog-notifications`; no push or merge, dependency changes, migrations or UI redesign.

## Causes and boundaries

- The user confirmed Kannada's denial occurs immediately on Start Listening. That button invokes only browser SpeechRecognition, not an authenticated HTTP endpoint. A React/native-error regression reproduces `NotAllowedError` and `NotSupportedError`, verifies zero backend calls and retains `kn-IN`. Authenticated Kannada extraction also returned 200 for both roles in the running MySQL review app; unauthenticated extraction remains 401 and cross-organization order access remains 403. Thus the immediate denial is in browser speech startup, not order authorization. The precise native denial (microphone permission versus speech-service/language support) still needs the browser error code; it has not been guessed or marked live-verified.
- Kannada and Kanglish request `kn-IN`. Unsupported-language exceptions now have a specific actionable message. Microphone denial and speech-service denial have separate guidance and display speech error code plus requested locale. No retry changes Kannada to English.
- A numerical ASR hypothesis such as `12650` has already lost lexical information. The existing full-word boundaries do not convert the `do` inside `Dolo` into a number; genuine Hindi `do` remains two. The recognizer's lost brand cannot safely be recovered from that number alone.
- Some curated Romanized aliases mapped ingredient names (for example azithromycin, pantoprazole, metformin and calcium) to particular brands. Those mappings were removed. Only brand-spelling/phonetic aliases remain for those entries.
- Notifications reused the full order-summary formatter. A separate localized short-message formatter now handles both new stored notification text and API presentation. Original order summaries/read-back/share slips remain detailed.

## Changes

Native-script and Romanized Dolo variants are recognized with complete Unicode token boundaries. Known brand aliases attached to strengths, such as `Dolo650` and `ಡೋಲೋ೬೫೦`, can be separated; catalog strength/unit checks still decide whether a line is valid. Unknown strengths do not silently become another SKU. Neither `do` nor `12650` is globally replaced with a medicine.

Extraction returns the unchanged raw transcript separately from normalized text. Numeric input with a lost medicine name produces no order lines. It can offer catalog-backed SKU choices based on possible strength evidence, explicitly labelled as unresolved; selecting one requires a manual quantity and the existing exact-SKU review/confirmation. A number is never automatically treated as medicine identity. Genuine `12650 strips Dolo 650` remains an explicit large quantity when the medicine and unit are separately established.

Browser phrase hints are passed only when the browser exposes the contextual-biasing interface. If its speech service rejects hints, recognition retries once without hints and keeps the same locale. Up to five ASR alternatives are requested; available alternative wordings are shown separately and never automatically replace the original first hypothesis or select a medicine. Older browsers may ignore hints or return only one hypothesis. No LLM, developer transcription API, model download or application API key is used.

Notification cards receive only short role-appropriate localized sentences and order-link/read metadata, not medicine lists, quantities, prices or structured summary parameters. Existing verbose legacy rows are presented through a safe localized title without rewriting historical database rows. Organization scoping, per-user read markers, notification event parameters for audit, transaction consistency and idempotency remain unchanged.

## Validation actually run

- `npm --prefix procurement test`: **60 tests; 58 passed, zero failed, two optional MySQL integration tests skipped**.
- `npm --prefix procurement run voice:eval`: **40 original + 176 language text fixtures; zero extraction errors**. Each of the 11 retained packs has 16 authored fixtures. These are text extraction tests, not speech recognition accuracy measurements.
- `npm --prefix procurement run build`: production Vite build passed.
- `git diff --check`: passed.
- New regressions cover English/Hindi/Kannada script and Romanized medicine names, all five product modes, attached strengths, unknown strengths, ambiguous `12650`, genuine `do` quantities, genuine large quantities, unit mismatch, removed ingredient aliases, unchanged raw text, Kannada browser exception classification/locale/no backend calls, optional hints/alternatives, concise localized role messages, legacy-message sanitization and user/organization read isolation.
- Updated the existing cross-language regression and keyless E2E helper to expect short notifications while retaining detailed order-value assertions.
- Rebuilt the same existing `dealproof-review` project on port 3024 with `PROCUREMENT_PORT=3024 PUBLIC_URL=http://localhost:3024 docker compose --env-file /dev/null -p dealproof-review up --build -d`. No volumes were removed; port 3000 was not rebuilt.
- Running MySQL review API: Retailer and Distributor login succeeded; native and attached-strength Kannada extraction returned 200/p1; `12650` returned no lines plus choices; notification responses omitted summary parameters and commercial text; unauthenticated extraction remained 401. These checks created no orders or preference changes.

## Human retest

Use http://localhost:3024, refresh and sign in again after the review restart. Select Kannada/Kanglish and Start Listening. Record the displayed `speech:` code and `kn-IN` locale if denied. Allow microphone access in site settings/macOS Privacy & Security when denied; if speech-service or Kannada-language support is unavailable, use a supporting browser, user-side Wispr Flow or typed Kannada. No fallback to English occurs. Actual live Kannada microphone success is not verified by these automated checks.
