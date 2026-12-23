# Owlery architecture

Owlery serves a static Next.js application and a FastAPI backend from the same local address. The backend owns imports, retrieval, lesson transitions and model calls. A separate Ollama process generates explanations and reads selected images. Folio, the Streamlit entry point, calls the Python services directly.

```mermaid
flowchart LR
    Student[Browser] --> Web[Next.js static export]
    Web --> API[FastAPI]
    API --> Jobs[Import worker]
    API --> Study[Lessons and practice]
    API --> RAG[Retrieval and grounded answers]
    Folio[Streamlit] --> Jobs
    Folio --> RAG
    Jobs --> DB[(Workspace library)]
    RAG --> DB
    Study --> DB
    Jobs --> Model[Ollama]
    RAG --> Model
    Study --> Model
```

## Where to make a change

| Location | Responsibility |
| --- | --- |
| `frontend/src/app/` | Navigation and session state in `page.tsx`, the classroom in `desk.tsx`, practice in `practice.tsx`, and the interactive map in `parchment.tsx`. |
| `api/main.py`, `api/owlery.py`, `api/study.py` | Workspace selection, static serving, academy dashboard and streamed actions, lesson APIs and speech synthesis. |
| `services/`, `ingestion/` | Import scheduling and recovery, file parsers, model access, embeddings and preview generation. |
| `retrieval/`, `rag/` | Candidate search, fusion, query planning, grounding and citation checks. |
| `study/` | Study plans, lesson state transitions, assessments, concept extraction, mastery and prerequisite diagnostics. |
| `storage/`, `config/` | SQLAlchemy models, index access and runtime settings. |

## Workspaces and persistence

A workspace is a collection of study materials. A classroom lesson is a saved activity inside that workspace. The browser sends the workspace identifier with API requests. FastAPI validates it and sets a request-scoped context that the storage and job services use when selecting paths. The previous Folio library uses the base data directory. Named workspaces use `DATA_DIR/study-workspaces/<id>/`.

The database holds indexed sources and learning state. Originals, images and job checkpoints also occupy the filesystem. Browser storage holds interface state such as reader notes, playback positions and the current practice round. A database backup alone therefore covers only part of the student's work.

## Import lifecycle

```mermaid
flowchart LR
    Browser[Streamlit] --> Queue
    API[FastAPI] --> Queue
    CLI[File import] --> Queue
    Queue[Source copy and job state] --> Worker[One worker per library]
    Worker --> Parser[Page, slide or minute]
    Parser --> Visual[Selected images and cache]
    Visual --> Topics[Optional topic extraction]
    Topics --> Embed[CPU MiniLM]
    Embed --> Disk[Compressed checkpoint]
    Disk --> Parser
    Disk --> Commit[Atomic database publication]
    Commit --> Library[(SQLite or PostgreSQL)]
```

- **Job identity.** SHA-256 over source type and file bytes, or type and URL. Upload names remain separate. Files are staged in 1 MiB blocks. A job folder holds the original, status JSON and batch checkpoints. The worker and status updates use independent process locks. A running job left by a crashed worker is eligible for recovery after the OS releases its lock.
- **States.** Queued → running → ready. Pause and resume operate at batch boundaries. Failed jobs retain a diagnostic and can be resumed. Checkpoints are compressed Pydantic records written to a temporary file and renamed atomically. The database is checked for the deterministic document ID when restarting after publication.
- **PDF.** PyMuPDF reads one page at a time. Text is sorted and split into passages. Sparse text, sizable embedded images and drawing-heavy pages trigger bounded page renders. Ordinary text pages can be previewed from the original on demand.
- **Slides.** The PPTX parser reads the OOXML ZIP relationships in presentation order. Text, table cells, notes, diagram text and chart data are extracted from XML. Supported embedded raster images are resized. It does not rasterize an entire slide.
- **Recording.** A local file or a cached yt-dlp download is decoded in one-minute windows. FFmpeg creates mono 16 kHz samples. Faster Whisper runs CPU INT8 with voice activity detection. The start time of a segment determines its 15-second citation window. Frames sampled at the same interval are compared with a grayscale thumbnail of the last selected frame.
- **Enrichment.** A content hash, model name and prompt version key image descriptions. Search text is built before metadata extraction and again before embedding. Nonessential enrichment failures preserve readable text with warnings. A malformed response after retry retains the asset with a warning for Enrich. Empty text is not embedded. An unavailable inference server on image-only content interrupts the job so it can be resumed. A later Enrich action updates one passage and vector per transaction with a completion flag.
- **Publication.** Checkpoints stream into one database transaction. The document is flushed before assets and passages. Each passage is flushed before its linked local vector. The source and rendered images live outside the SQL transaction. Completed checkpoints are removed only after publication. Paused and failed imports retain their working data.

## Retrieval and tutoring

```mermaid
flowchart TD
    Question --> Rewrite[Optional follow-up rewrite]
    Rewrite --> Plan[Location or comparison plan]
    Plan --> Exact[Page, slide or time lookup]
    Plan --> Dense[MiniLM cosine search]
    Plan --> Sparse[FTS5 or PostgreSQL full text]
    Dense --> Fusion[Reciprocal rank fusion]
    Sparse --> Fusion
    Fusion --> Rank[CPU reranker if memory permits]
    Exact --> Rank
    Rank --> Evidence[Bounded evidence and optional image reading]
    Evidence --> Draft[Structured claims]
    Draft --> Citation[ID and source-location checks]
    Citation --> Verify[Support and coverage check]
    Verify --> Answer[Verified statements or abstention]
```

Both search paths accept a document filter. Comparison plans interleave independent results. The planner is rule-based and limits retrieval to two searches. The default evidence budget is four passages of up to 900 characters. This is a character heuristic, not a token guarantee. The visual route reopens a selected image and asks a question-specific observation before generation. The original source preview remains available in the interface.

Generated topic labels aid search. The answer prompt receives evidence content rather than the enriched search string. Claim verification is a separate local generation pass with the same weights. The rendered answer is built exclusively from accepted statements. This design reduces unsupported text but is not a proof of correctness.

## Classroom turns and audio

1. The student opens a saved lesson. The frontend receives its revision, current phase, speech segments, sources and permitted actions.
2. Continue submits a lesson event to `/api/owlery/act`. The browser guards concurrent actions. The academy API rejects a second in-flight event for the same lesson revision within the process. The store checks the revision again when saving.
3. The teacher state machine selects the next passage, checkpoint or reply. For an explanation, the local model streams text. The API sends narration updates over the action response as server-sent events.
4. Once a sentence boundary is available, the browser requests audio from `/api/tutor-speech`. It plays sentences in order and reconciles the streamed text with the saved turn. Audio for recent sentences is cached in memory by text, voice and rate.
5. The browser records elapsed times from Continue to first text, audio readiness and playback. Saved lessons groups recorded samples by voice and first or later turn. These are browser measurements and include time spent waiting for playback permission.

Local narration uses the host speech engine. Regional voices use Microsoft online speech. A raised hand preserves the current lesson position while the student asks a source-related question.

## Concept maps and practice

The academy map renders prerequisite relationships with React Flow. Lecture concepts point back to source passages, so a student can move from a node to a page or recording timestamp. The map offers source-specific and combined session views.

A concept diagnostic starts with a prediction and a causal reasoning question. Passing the reasoning tier opens a 45-second plain-language challenge. A mapped misconception can trigger a 30-second probe of an earlier prerequisite. The result distinguishes a fragile foundation that needs repair from an isolated slip. See `study/diagnostics.py` for transitions and deadlines and `study/studio_bkt.py` for mastery updates.

Practice Hall has separate menu and question routes. The backend keeps the active activity, while the frontend keeps round order and progress. Returning to the menu allows the student to resume the current activity.

## Compute and storage

| Function | Implementation |
| --- | --- |
| Visual understanding, metadata, follow-ups, tutoring and verification | Ollama qwen3-vl:4b, 4,096 context, one request at a time |
| Embeddings | Cached all-MiniLM-L6-v2, normalized 384-dimensional vectors, CPU batches up to eight |
| Reranking | Cached BGE reranker base, raw logits, CPU pairs in batches of two |
| Low-memory mode | Preserve fusion order if BGE is unloaded and available RAM is below RERANK_MIN_AVAILABLE_MB |
| Local index | SQLite WAL, FTS5 triggers and streamed vector scans |
| Optional external database | PostgreSQL full text and pgvector cosine distance, HNSW on local_embeddings |
| Folio graph | NetworkX and PyVis for the Streamlit graph |

Ollama calls share a lock under DATA_DIR. Within a process, waiting tutor calls take priority over the next enrichment call. Ollama controls actual device placement and model eviction. The Qwen3-VL text and vision paths use a prefilled empty thinking block with structured JSON. Other models use the chat API. Invalid or truncated responses are retried once. CPU models load lazily. Running the interface and API in separate processes can duplicate CPU weights.

## Boundaries

Designed for a single trusted local user. No cloud inference is required. No distributed queue, authentication, automatic garbage collection of abandoned jobs, or cross-machine asset replication is provided. Job checkpoints are compatible with their producing model configuration. Finish imports before changing models. The original PostgreSQL vector column remains intact. The current query path indexes and searches separate MiniLM vectors.
