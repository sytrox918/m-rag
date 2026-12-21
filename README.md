
# Owlery

## Run the academy on Windows

Use the Python environment described below, Node.js with npm, and a running Ollama instance with `qwen3-vl:4b`. From the project root in PowerShell run

```powershell
.\owlery.ps1
```

Open [Owlery](http://127.0.0.1:8000/). The launcher installs the locked frontend dependencies on first use, builds the static Next.js app and serves it with FastAPI. Use `.\owlery.ps1 -Build` after editing the frontend. Stop the server with Ctrl+C.

1. Choose **New session** or open **Previous library** to use indexed Folio materials.
2. Add sources and set your goal and teacher preferences. Open **Study Planner** to adjust the assigned ranges after indexing.
3. Use **Start Today's Study Session** for the daily queue or **Workspace** for the reader and guided lessons. On the map, select a source to generate its concepts.
4. Use Ctrl+K for search and commands, Shift+M for focus mode. To link a prerequisite, open a concept's Floo passage, select a session, navigate to the target page and choose **Link this passage and return**.

### Local storage and privacy

Run this single-user app on loopback. Study sessions separate materials and learning state within one local account. They are not an authentication boundary. The browser keeps preferences, bookmarks, reader notes, chat, activity timers, archive flags and practice interface state per browser profile. Use the same browser and URL for continuity. The backend stores the indexed sources, plan, current coach question, lessons and graph. Duplicate imports available originals into a fresh session. Delete hides the session by renaming its manifest and keeps the files on disk. Previous library remains managed by Folio.

### Verification

```powershell
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
npm.cmd --prefix frontend run build
```

## Folio and Streamlit


A local study library for PDFs, PowerPoint decks and recordings. Search by keyword, ask questions with citations, compare pages, generate learning paths and practice with fill-in-the-blank cards. Each study session has its own library, import queue, search index, lessons, conversations and Studio progress.

## Run on this Windows laptop

From the repository root, start Ollama and check that `ollama list` includes `qwen3-vl:4b`. Launch the workspace from PowerShell.

```powershell
.\.venv\Scripts\python.exe -B -m streamlit run app.py
```

Alternatively run `.\run.ps1`. Streamlit listens on the loopback interface. Choose **Create study session**, enter a name, then open **Library** and add a PDF, PPTX, MP4, MKV, MOV, WebM, WAV or MP3. The Video URL option downloads a supported public recording using yt-dlp and requires network access.

**For large files use Local path.** Browser uploads are capped at 200 MB. Local paths stream in 1 MiB blocks to a durable copy. Keep enough disk space for that copy, extracted images, the local index and temporary checkpoints. The source stays available for previews after indexing. Use the laptop's local filesystem for the job directory.

- Leave topic extraction off for a fast first pass. Choose **Enrich** later to add topic labels, refresh vectors and retry missing descriptions. Detailed mode makes a local model request per passage.
- **Pause** takes effect at a checkpoint. **Resume** continues unfinished work. Keep a workspace or API process running for the worker. If the process exits, reopening the app restarts interrupted work. Duplicate file bytes reuse the same import. YouTube watch, short and share links for the same video reuse one import.
- **Reader** browses twelve passages at a time. Keyword search shows up to sixty matches. Practice cards hide terms in verbatim sentences. Download a full Markdown reading or a WebVTT transcript from the Reader. Transcript cues use approximate 15-second windows. A PDF page or short recording excerpt is decoded only when requested.
- **Tutor** supports a single source or the whole library. Try “Compare pages 5 and 12”, “What is shown in the chart on slide 7?” or “What is discussed at 12:30?”. Select a single source for precise location queries. Tutor conversations are saved in the session. Use Save notes to export a conversation.
- **Learning paths** uses extracted metadata. These relationships are suggestions. Review original sources before relying on them.

Use **Switch or create session** to move between courses. Each session has a bookmarkable URL and can be open in its own tab. **Previous library** contains materials imported before this change. New sessions use SQLite and store their data under the configured data directory. This is a local workspace selector for one laptop user.

For API access, create a workspace with `POST /api/workspaces` and a JSON body such as `{"name":"Physics"}`. Pass its returned ID in the `X-Study-Session` header for uploads, jobs, search, graph and guided lesson requests. Requests without the header and existing CLI commands use the previous library.

## Import from a terminal

```powershell
.\.venv\Scripts\python.exe -B scripts/import_local.py "D:\Study\book.pdf" "D:\Study\lecture.mp4" "D:\Study\slides.pptx"
```

Use `--detailed` for topic extraction. Rerun the command to resume failed or paused jobs. The process reports progress and exits when its jobs finish. Prefer one running application to minimize CPU model memory.

## First installation on another machine

Create a Python virtual environment and install dependencies.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
ollama pull qwen3-vl:4b
```

Install Ollama separately. For YouTube imports, install Node.js 24 or Deno on PATH. The yt-dlp default extras provide the JavaScript challenge components. The laptop profile uses locally cached Hugging Face weights. On a fresh machine allow a one-time download with `$env:LOCAL_FILES_ONLY="false"` while loading the models, or pre-download these repositories into the Hugging Face cache.

- sentence-transformers/all-MiniLM-L6-v2
- BAAI/bge-reranker-base
- Systran/faster-whisper-tiny

```powershell
.\.venv\Scripts\python.exe -c "from services.embedding_service import embedding_service; embedding_service.embed_text('test')"
.\.venv\Scripts\python.exe -c "from services.reranker_service import reranker_service; print(reranker_service.model)"
.\.venv\Scripts\python.exe -c "from faster_whisper import WhisperModel; WhisperModel('tiny',device='cpu',compute_type='int8')"
```

Restore `LOCAL_FILES_ONLY=true` for normal use. The app uses the Ollama URL configured in settings. Keep it on loopback for local-only processing. No Groq, Gemini or OpenAI credentials are used. If the installed Ollama version cannot load the model, check `ollama show qwen3-vl:4b` and update Ollama.

## Storage and compatibility

No configuration file is required. Optional overrides are listed in `.env.example`. The default SQLite library is `.local/library.db`. Original files, job state and image descriptions are under `.local/`. Images are under `assets/`. Keep both folders together when backing up the workspace. Stop the app before making a filesystem backup. Treat them as private study data.

For an existing PostgreSQL installation set `DATABASE_BACKEND=postgres` and the POSTGRES settings in `.env`. PostgreSQL needs pgvector and schema creation permissions. Run these commands against the intended database.

```powershell
.\.venv\Scripts\python.exe -B scripts/init_db.py
.\.venv\Scripts\python.exe -B scripts/reindex_local.py
```

The first creates missing tables and indexes. The second fills missing 384-dimensional local vectors in batches. Existing 1,024-dimensional vectors are preserved. SQLite and PostgreSQL are separate libraries. Changing the backend does not copy data. Use a separate DATA_DIR per PostgreSQL database. Old 1,024-dimensional model names in .env must be removed before using MiniLM.

## API

See the [guided study API](STUDY_API.md) for lesson sessions, source navigation, voice input and output, adaptive quizzes, and a PowerShell walkthrough.

```powershell
.\.venv\Scripts\python.exe -B -m uvicorn api.main:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000/docs for the interactive OpenAPI interface. Use a single worker and keep the app local. There is no authentication or user isolation.

| Method | Path | Input |
| --- | --- | --- |
| POST | /api/ingest/pdf, /api/ingest/pptx, /api/ingest/recording | multipart file, optional ?detailed=false |
| POST | /api/ingest/video | JSON with url and optional detailed |
| GET | /api/jobs or /api/jobs/{id} | progress, stage and warnings |
| POST | /api/jobs/{id}/{action} | pause, resume or enhance |
| POST | /api/ask | JSON with question, optional chat_history and document_id |
| GET | /api/graph/{concept} | learning path and graph HTML |

The import ID is also the document ID. HTTP 202 indicates queue acceptance. Check the job before querying. API imports default to detailed mode for compatibility.

## Validation

See [local validation results](VALIDATION.md) for measured times and test boundaries.

The doctor checks local model files, Ollama, FFmpeg, Python packages and database support without loading weights.

```powershell
.\.venv\Scripts\python.exe -B scripts/doctor.py
.\.venv\Scripts\python.exe -B -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -B scripts/check_workspace.py
.\.venv\Scripts\python.exe -B scripts/evaluate_local.py
.\.venv\Scripts\python.exe -B scripts/stress_local.py
```

For deeper checks, run `scripts/check_recovery.py` to interrupt a disposable process after two checkpoints and `scripts/check_large_uploads.py` to generate image-heavy PDF and PPTX files larger than 200 MiB. The latter test requires about 1 GiB of temporary disk space and replaces model calls with test doubles.

The unittest command runs isolated regressions. The other checks use local models and temporary libraries. The stress script generates a 1,000-page text PDF, a 400-slide text deck and a one-hour synthetic video. Supply a short spoken WAV as its first argument for a looped speech test. The evaluation fixture tests a small set of known answers, citations and abstentions. Its scores do not establish accuracy on other material.

## Limitations

- Visual processing uses selected page renders and embedded slide images. PowerPoint animations, some vector artwork, exact diagram geometry and complex layout can be lost. Export a deck to PDF when slide appearance matters.
- Audio is transcribed in minute-sized windows. Citation offsets are approximate. Frames are sampled every 15 seconds and similar frames skipped. Fast changes and words spanning window boundaries can be missed. The tiny Whisper model prioritizes memory usage.
- Generated passages, visual readings and self-verification are fallible. The same local model generates and checks answers. Inspect citations for important conclusions.
- SQLite uses a streaming cosine scan and FTS5. Large collections can benefit from PostgreSQL with HNSW. Search quality depends on the model language and source quality.
- A paused or failed job retains its original copy and checkpoint files. Job state and conversations are local. Streamlit tutor conversations persist in the study session. Guided study sessions persist in the database until deleted.
- The original architecture report is historical. See ARCHITECTURE.md for the current implementation.
