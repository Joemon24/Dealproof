# DealProof procurement app

See the [root README](../README.md) for current setup, demo credentials and workflow. The default app is Node/React/MySQL on port 3000, using only deterministic extraction and user-side/browser speech capabilities.

For production contact links, set the optional public `PUBLIC_SUPPORT_EMAIL` and `PUBLIC_SUPPORT_PHONE` variables. Use international phone format, such as `+12025550142`. Demo mode shows labeled example contacts when neither is configured.

Current documentation:

- [Architecture and inventory semantics](docs/ARCHITECTURE.md)
- [API contracts](docs/API.md)
- [Demo protocol](docs/DEMO.md)
- [Implementation status and limitations](docs/IMPLEMENTATION_STATUS.md)
- [Verified commands](docs/SUBMISSION_FACTS.md)
- [Six-language speech setup and medicine lookup](docs/PHARMA_VOICE.md)
- [Fluent-speaker review](docs/LANGUAGE_VERIFICATION.md)

Earlier implementation notes describing mandatory packing, barcode scans, separate administrator/packer/receiver interfaces or developer transcription APIs are historical and do not describe the current runtime.
