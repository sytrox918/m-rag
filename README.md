# Owlery

Owlery is a local study workspace that turns course materials into a grounded learning flow. Import PDFs, slide decks and recordings, explore source-linked concepts, review prerequisites on the Marauder’s Map, ask questions across your library, and practise with multiple-choice quizzes or guided lessons.

The interface uses a wizarding academy theme. Teacher sessions support saved lessons, resumable explanations, speech controls and questions grounded in the selected study materials.

## Features

- Import and organise study materials into local sessions.
- Read and search source material with page or timestamp references.
- Chat with the documents in the current library.
- Explore a prerequisite concept graph and diagnose knowledge gaps.
- Practise with quizzes, mistake review and topic diagnostics.
- Study with a guided teacher, saved lessons and optional narration.
- Use the command palette with **Ctrl+K** and distraction-free focus mode with **Shift+M**.

## Requirements

- Windows 10 or 11 with PowerShell.
- Python 3.11 or later.
- Node.js and npm.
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
