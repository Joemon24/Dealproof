# Voice medicine lookup

In **New Voice Order**, select English, Hindi, Malayalam, Kannada, Tamil or Telugu. Hinglish and Kanglish use Hindi and Kannada audio respectively. This control selects speech and parsing independently of the interface language. Choose **Start live dictation** to see words in the transcript field as the browser recognizes them. Browser speech may need internet access and use a provider’s speech service. The app does not switch capture modes automatically. Choose **Record with local speech engine** for processing on this installation, or type if the selected browser or language does not support live speech. Editing during dictation stops capture and keeps your edit. Cancel keeps finalized text and discards the unconfirmed preview. Medicine names appear underneath it. Select the exact name and strength against the pack. DealProof SKUs can be added to order review. Enter the quantity in the listed sale unit and confirm the reviewed order separately.

The ZIP's standalone matcher has been ported to the authenticated Express API at `POST /api/pharma/voice/match`. It accepts `transcript`, `language` and optionally `wholesaler_id` and `recognition_confidence`. It returns the original transcript, proposed corrections, UTF-16 spans and ranked candidates. Exact aliases can yield a proposed correction. Approximate spelling and consonant matches always need selection. For instance, Hindi transcripts such as “दो 650” and “दो लोग 650” can suggest Dolo 650 mg for review. A lone “दो” still means two. The interface keeps the original transcript. The matcher reads the selected distributor’s listings and the reference index. The UI debounces finalized text by 450 ms and ignores superseded responses. The order confirmation workflow owns writes. The ZIP includes a separate reference ledger and no trained speech weights. DealProof continues to use its own ledger and order history.

## Local speech

From the repository root, start the optional overlay in the existing review project:

```sh
PROCUREMENT_PORT=3024 PUBLIC_URL=http://localhost:3024 docker compose --env-file /dev/null -f docker-compose.yml -f procurement/compose.speech.yml -p dealproof-review up --build -d
```

The overlay builds whisper.cpp 1.8.2 and caches the checksum-pinned multilingual Large V3 Turbo Q5 model (547 MiB). Initial setup needs internet and space for the image and model. Audio goes only to the configured installation. Use localhost or HTTPS and allow microphone access. Stop to transcribe. Use short clips on CPU. The Docker worker starts once, retains its weights, and uses OpenBLAS and ARM NEON on the tested Apple Silicon Docker host. The Docker worker has no access to Metal or Core ML. The short-clip path sets encoder context from the actual decoded duration and bounds repetitive decoding. Already supported WAVs bypass FFmpeg. Other formats are converted once. Local transcription runs once after Stop. Browser speech availability depends on the browser provider, while local capture uses MediaRecorder. Review the raw output for misspellings and missing words. No language has been marked verified based on these checks. For diagnostics, set the sessionStorage key `dealproof-voice-debug` to `1` before starting dictation. DevTools then reports browser time to first interim/final events or local recording and processing times, without logging transcripts. The local worker logs decode and inference durations separately. The match and transcription endpoints expose durations through `Server-Timing`.

- [whisper.cpp server](https://github.com/ggml-org/whisper.cpp/tree/v1.8.2/examples/server)
- [Pinned model](https://huggingface.co/ggerganov/whisper.cpp/blob/fb5ed9369c26eaf08392504d8446da431e0fffb9/ggml-large-v3-turbo-q5_0.bin)

## Local benchmark

The isolated MySQL review build used the same cached Turbo weights for sequential authenticated requests. Time starts at audio upload and ends when the complete transcript arrives. Capturing audio comes before this interval.

| Recording | Clip | First text and final text after Stop | Observation |
| --- | ---: | ---: | --- |
| English reference | 8 s | 35.06 s | Recognized the speech, with an added closing phrase |
| Hindi FLEURS | 8 s | 36.72 s | Devanagari text with errors |
| Kannada FLEURS | 8 s | 37.42 s | Kannada text with errors and repetition |
| Malayalam FLEURS | 8 s | 40.14 s | Mixed scripts and repeated words |
| Tamil FLEURS | 7.8 s | 36.47 s | Tamil text with errors and repetition |
| Telugu FLEURS | 8 s | 36.99 s | Mixed scripts and repeated words |

For a 2.9 s synthetic Hindi clip, the earlier build returned in 110.7 s. The optimized WebM run returned in 23.15 s, including 137 ms for audio conversion and 22.93 s for model inference. Both transcripts had errors. A separate loopback upload of a representative 29 KB WebM took under 1 ms to write to the socket and 22 ms through validation without inference. The worker read the PCM WAV clips in under 1 ms at its timer resolution. A warm-up probe took about 6 seconds, once per Turbo worker. A Hindi catalog lookup took 16 ms end to end and explicit order extraction took 118 ms.

The multilingual Base worker took about 1.1–1.4 s under the short-context benchmark but often returned the wrong script. Small also returned wrong-language or corrupted results on tested Indic clips. Short-context Turbo ran ahead of the earlier two-minute Hindi result while taking longer than the input clips. Concurrent incremental CPU requests would fall behind, so the local path returns one result after Stop. Browser state and display are covered by automated recognition events. Native browser time to first text and to final text still depend on the provider and require live microphone testing.

- [Google FLEURS recordings](https://huggingface.co/datasets/google/fleurs)
- [whisper.cpp English reference recording](https://github.com/ggml-org/whisper.cpp/blob/v1.8.2/samples/jfk.wav)

## Catalog source

The bundled RxNorm snapshot, retrieved on November 30, 2026, contains 2,704 generic single-ingredient oral tablet concepts with strength and form. It covers a subset of US names and may be out of date. Indian brands depend on DealProof's own catalog and aliases. Ibuprofen 400 mg, amlodipine 5 mg and loratadine 10 mg are also seeded with illustrative packs, stock and prices in demo mode. The other RxNorm entries are for reference only. A generic name does not select a different brand SKU. Authored regional aliases and the phonetic index have limited coverage.

This product uses publicly available data courtesy of the U.S. National Library of Medicine (NLM), National Institutes of Health, Department of Health and Human Services; NLM is not responsible for the product and does not endorse or recommend this or any other product.

To refresh, download the public [RxNorm clinical drug list](https://rxnav.nlm.nih.gov/REST/allconcepts.json?tty=SCD), run `python3 procurement/scripts/import-rxnorm-tablets.py <download.json>` and rerun the tests. Voice lookup uses the checked-in snapshot at runtime.

- [NLM API documentation](https://lhncbc.nlm.nih.gov/RxNav/APIs/api-RxNorm.getAllConceptsByTTY.html)
- [RxNorm terms](https://www.nlm.nih.gov/research/umls/rxnorm/docs/termsofservice.html)
- [Nelson et al., Normalized names for clinical drugs](https://pmc.ncbi.nlm.nih.gov/articles/PMC3128404/)
