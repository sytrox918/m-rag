# Local architecture

The application is a modular Python process with a durable job directory, a SQLAlchemy library and a separately running Ollama server. The default profile targets 16 GB system memory and 8 GB GPU memory. Streamlit, the optional FastAPI process and CLI use the same service layer. Run all commands from the repository root with consistent settings.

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

## Compute and storage

| Function | Implementation |
| --- | --- |
| Visual understanding, metadata, follow-ups, tutoring and verification | Ollama qwen3-vl:4b, 4,096 context, one request at a time |
| Embeddings | Cached all-MiniLM-L6-v2, normalized 384-dimensional vectors, CPU batches up to eight |
| Reranking | Cached BGE reranker base, raw logits, CPU pairs in batches of two |
| Low-memory mode | Preserve fusion order if BGE is unloaded and available RAM is below RERANK_MIN_AVAILABLE_MB |
| Local index | SQLite WAL, FTS5 triggers and streamed vector scans |
| Optional external database | PostgreSQL full text and pgvector cosine distance, HNSW on local_embeddings |
| Concept graph | NetworkX, streamed metadata and prerequisite ordering, PyVis rendering |

Ollama calls share a lock under DATA_DIR. Within a process, waiting tutor calls take priority over the next enrichment call. Ollama controls actual device placement and model eviction. The Qwen3-VL text and vision paths use a prefilled empty thinking block with structured JSON. Other models use the chat API. Invalid or truncated responses are retried once. CPU models load lazily. Running the interface and API in separate processes can duplicate CPU weights.

## Boundaries

Designed for a single trusted local user. No cloud inference is required. No distributed queue, authentication, automatic garbage collection of abandoned jobs, or cross-machine asset replication is provided. Job checkpoints are compatible with their producing model configuration. Finish imports before changing models. The original PostgreSQL vector column remains intact. The current query path indexes and searches separate MiniLM vectors.
