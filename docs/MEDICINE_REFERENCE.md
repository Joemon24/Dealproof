# Medicine recognition and review

DealProof loads the bundled reference JSON at startup. The file contains 172 PDF
records and 66 records from the supplied supplement. These records provide name,
brand and strength hints. The distributor’s catalog remains the source for
orderable SKU, strength, pack and sale unit. The PDF’s indication column is
excluded from lookup and display. The importer flags cells that reach beyond
the PDF page edge, duplicate entries, combination brands and source caveats.

The browser preserves the original transcript. Extraction ignores standalone
dictation artifacts such as “clear that” and interprets “new line” as a break.
Use **Clear transcript** to intentionally clear the text and associated draft.
Speech results and fuzzy name-match scores describe recognition clues. Verify
the actual product, strength and pack separately.

The medicine-name search under **Look up a medicine name online** uses the
public NLM RxNav API. It sends only the name entered in that search field after
the user clicks Search. The API returns reference suggestions even where a
retailer's supplier lacks a corresponding SKU. Requests have a 3.5-second
timeout, rate limiting and a short in-memory cache. Local extraction still works
when the service is unreachable.

Selecting **Confirm and save to Unavailable Items** saves a reference for the
retailer organization and creates a concise notice. Order contents and stock
are independent of saved references. Dismissing the reference removes its
notice from the active lists. Notifications linked to existing orders can be
marked read. Cancellation remains part of submitted order history.

## Import and verify

The bundled data is ready to use. To regenerate it, install Poppler's
`pdftotext`, then run these commands from the repository root with your own
paths to the source PDF and JSON supplement.

```sh
python3 procurement/scripts/import-medicine-reference.py path/to/medicines.pdf path/to/supplement.json
npm --prefix procurement ci
npm --prefix procurement test
npm --prefix procurement run voice:eval
npm --prefix procurement run build
```

For an existing `dealproof-review` Compose project on port 3024, the command
below rebuilds the app and applies its additive migration on startup. It leaves
the MySQL and speech services in place and disables demo reseeding.

```sh
PROCUREMENT_PORT=3024 PUBLIC_URL=http://localhost:3024 SEED_DEMO=false \
  docker compose --env-file /dev/null -f docker-compose.yml \
  -f procurement/compose.speech.yml -p dealproof-review \
  up --build -d --no-deps procurement
```
