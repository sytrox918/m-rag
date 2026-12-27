# Owlery

Owlery is a local study app for students working from their own textbooks, slides and recorded lectures. Import a chapter and a lecture into the same workspace, ask how the lecturer explained a concept, then open the cited page or timestamp to check the answer. The wizarding academy interface connects that reading to lessons, practice and scheduled review.

> **Frontend Demo Only:** A static UI preview is hosted at **https://sytrox918.github.io/m-rag/** with preloaded sample materials (`CS329Z · AI Agents`). It is **not** the full working app—live local AI inference (Ollama), file/video uploads, and speech synthesis require running Owlery locally (see setup below).

## Choose an entry point

| Interface | Use it for | Windows launcher |
| --- | --- | --- |
| Owlery | The academy dashboard, classroom lessons, concept maps and Practice Hall | `./owlery.ps1` |
| Folio | The earlier Streamlit library, import jobs, reader and tutor | `./run.ps1` |
| FastAPI | Inspecting or integrating the API while Owlery is running | [Interactive API](http://127.0.0.1:8000/docs) |

## Inside a study session

| Destination | What you can do |
| --- | --- |
| Study Planner | Set a study budget and decide which passages to cover or review today. |
| Reading desk and library chat | Open a source, take notes and ask questions about indexed materials. Citations identify the evidence behind an answer. |
| Marauder's Map | Browse concepts by source or across the session. Follow prerequisites and open a node for evidence or a diagnostic. |
| Teacher | Create a lesson or resume one from Saved lessons. Choose a classroom, listen or read captions, and raise your hand to ask a question. |
| Practice Hall | Start a quick quiz, revisit mistakes or open a concept diagnostic. Return to the hall and resume an active quiz from its menu. |
| Wand Bar | Press **Ctrl/Cmd+K** to find material and cast commands such as **Lumos**, **Nox** and **Protego**. |

## Requirements

- Windows 10 or 11 with PowerShell.
- Python with the Windows `py` launcher. The project workspace uses Python 3.14.3.
- Node.js and npm for the Owlery frontend. The project workspace uses Node.js 24.
- Ollama with the `qwen3-vl:4b` model available.
- FFmpeg is recommended for audio and video processing.

Install Python and Node.js using their standard Windows installers. Install Ollama, then pull the model from PowerShell:

```powershell
ollama pull qwen3-vl:4b
```

## Install and run Owlery

From the repository root, create and prepare the Python environment:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

### Download the local models

Ollama supplies the language and vision model. Semantic search, reranking and transcription use separate model files. On a fresh installation, run the following once with internet access in the same PowerShell window. The last command restores the normal offline setting for these models.

```powershell
$env:LOCAL_FILES_ONLY = "false"
.\.venv\Scripts\python.exe -c "from services.embedding_service import embedding_service; embedding_service.embed_text('setup')"
.\.venv\Scripts\python.exe -c "from services.reranker_service import reranker_service; print(reranker_service.model)"
.\.venv\Scripts\python.exe -c "from faster_whisper import WhisperModel; WhisperModel('tiny', device='cpu', compute_type='int8')"
$env:LOCAL_FILES_ONLY = "true"
```

### Launch the academy

Start Ollama if it is not already running, then launch Owlery:

```powershell
ollama serve
```

In another PowerShell window, from the repository root:

```powershell
.\owlery.ps1
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). On first launch, the script installs the frontend dependencies, builds the Next.js frontend and starts the FastAPI server. Press **Ctrl+C** in the server window to stop it.

To rebuild the frontend after making changes, run:

```powershell
.\owlery.ps1 -Build
```

## Get started

1. Create a study session or open an existing library.
2. Add course PDFs, PowerPoint decks or lecture recordings.
3. Set a study goal and adjust assigned material in **Study Planner**.
4. Start a session from the home page, open the reader, or visit **Practice Hall**.
5. Use the **Marauder’s Map** to explore concepts and prerequisite relationships.
6. Open **Teacher** to create or resume a guided classroom lesson.

The independent library chat can answer questions across the current session’s imported sources. Review the displayed citations against the original material, especially for important conclusions.

## Legacy Folio Streamlit app

The repository also includes the earlier Folio interface. Install the requirements above, then run:

```powershell
.\.venv\Scripts\python.exe -B -m streamlit run app.py --server.address 127.0.0.1
```

Or use the helper script:

```powershell
.\run.ps1
```

Streamlit opens on a local address. Use it to manage the earlier study-library workflow and imports.

## Configuration and data

Optional settings are listed in [.env.example](.env.example). Defaults use Ollama at `http://127.0.0.1:11434` with `qwen3-vl:4b`, and store local data under `.local/` with assets under `assets/`.

This is a local, single-user application. The server binds to loopback and does not provide authentication or user isolation. Keep `.local/` private and include it in backups if you need to preserve local library data. The browser also stores some interface preferences and notes in its local profile.

For API details, interactive documentation is available at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) while Owlery is running. See [STUDY_API.md](STUDY_API.md) for guided-study endpoints, and [ARCHITECTURE.md](ARCHITECTURE.md) for the current architecture.

### Back up your work

Stop the app before copying its data. Back up both `.local/` and `assets/`, or their configured equivalents. Named study workspaces live under `.local/study-workspaces/`. Keep the same browser profile and local URL for browser-saved notes and preferences. Regional classroom voices send narration text to Microsoft's speech service. Select the local voice for on-device synthesis.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The launcher cannot find Python | Run the virtual environment commands from the repository root. Both launchers expect `.venv/Scripts/python.exe`. |
| A model cannot load | Run `ollama list` and the doctor command below. Download any missing model weights before enabling offline mode. |
| A new document has no search results | Check its import job. Search becomes available after the document is published. Resume a paused job or inspect its warning if it failed. |
| The teacher takes time to speak | In **Teacher > Saved lessons**, open the playback timing report after a voiced turn. Compare time to first text with time to first playback for the selected voice. |
| Frontend changes are missing | Stop the running launcher and start it again with `./owlery.ps1 -Build`. |

```powershell
.\.venv\Scripts\python.exe scripts/doctor.py
```

## Development checks

Run the backend test suite and build the frontend with:

```powershell
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
npm.cmd --prefix frontend run build
```

## Known limitations

- Document parsing and generated explanations can miss details in complex diagrams, layouts, animations or fast-changing video. Export slide decks to PDF when visual fidelity matters.
- Audio transcription and video timestamps are approximate.
- AI-generated explanations and answers can contain errors. Check the source citation for claims that matter.
- The app is designed for local use and is not configured as a public multi-user service.
