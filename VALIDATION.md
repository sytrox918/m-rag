# Local validation · 19 December 2026

These observations describe synthetic fixtures on the development laptop. They are not performance guarantees for arbitrary documents.

## Environment

- Windows, Python 3.14.3, 16 GB system RAM, RTX 5060 Laptop GPU with 8 GB VRAM.
- Local Ollama qwen3-vl:4b, 4,096 context. Ollama reported 100% GPU placement during the check.
- Cached MiniLM, BGE reranker base, and Faster Whisper tiny weights. The reranker may be bypassed under memory pressure.
- SQLite with FTS5. Local PostgreSQL refused the connection. No live PostgreSQL migration was exercised. The YouTube path was checked separately below.

## Combined import and question

The final full run used `scripts/stress_local.py` with a short synthetic WAV repeated for the entire hour. A Windows speech synthesizer produced a sentence about refraction. The test used two alternating slides. The generated textbook and slide deck each used short repeated text with varying chapter or lesson numbers.

| Source | Published passages | Import time |
| --- | ---: | ---: |
| 60-minute speech video | 238 | 604.64 s |
| 1,000-page PDF | 1,000 | 40.07 s |
| 400-slide PPTX | 400 | 14.63 s |

All three jobs reached ready with zero recorded enrichment warnings. Each passage had a local vector. The final cross-library question about trial K returned 73 degrees Celsius with a supported claim. Times include staging and publication but exclude fixture generation. Optional topic extraction was off. A previous speech run produced 240 passages. Whisper segment timestamps and the number of occupied 15-second windows can vary.

## Additional checks

- `scripts/check_large_uploads.py` staged and parsed a 222.6 MiB PDF and 222.7 MiB PPTX, each with 24 large synthetic images. It verified asset counts and database publication in 4.4 and 3.3 seconds respectively. The test process peak working set was 364 MiB including fixture creation. Image descriptions and embeddings were stubbed, so this is not a full model memory measurement.
- `scripts/check_workspace.py` used real Ollama inference and a stub vector for exact page lookup. It extracted chart data, added topics to an existing import, returned Group B and 28 with a page citation, and abstained on an unrelated question. It opened all four Streamlit sections and exercised keyword search, original-page preview, rendering a verified response and graph selection.
- `scripts/evaluate_local.py` exercised 12 fixed synthetic queries against eight passages. All 12 matched expected answer substrings, coverage and required cited pages. The last run measured Recall@4 of 1.00 and mean reciprocal rank of 0.95 across the ten queries with a known source. Median response time was 1.12 seconds and maximum was 4.88 seconds. This benchmark was used in development and is not a held-out accuracy study.
- `scripts/check_recovery.py` interrupted a disposable process after two of six pages. A fresh worker resumed from the checkpoints and published one document after reading four remaining pages. Embedding calls were stubbed.
- An isolated CLI check imported a text PDF with Hugging Face offline mode and an unreachable Ollama endpoint. Repeating the command left one document and one vector.
- 28 isolated regression tests passed. Streamlit health and FastAPI job-list requests both returned HTTP 200. A 22-second excerpt was decoded from the middle of the synthetic recording. The environment doctor, pip dependency check and git whitespace check passed.

## Follow-up checks with local user inputs

The YouTube import selected separate video and audio, merged them with bundled FFmpeg and verified both streams by decoding. The first minute produced four passages with metadata and 384-dimensional embeddings. The existing job reused its saved download. A 259-page PDF parsed successfully, including 20 image-only pages processed by Qwen. Its cover completed vision, metadata and embedding. These were targeted checks, not full publication of either user input.

## Boundaries

Test files and indexes were isolated from the main library. Video VAD and timestamp grouping, complex PowerPoint rendering, scan OCR, GPU pressure and inference latency on new material should be assessed using representative sources. The workspace is intended for one trusted local user. Keep Streamlit and FastAPI on loopback.
