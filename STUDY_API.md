# Guided study API

Folio implements the teaching workflows from [StudyMate](https://github.com/bushramagdy3/StudyMate/) in its own FastAPI backend. There is no frontend change. The existing document library, uploads, Q&A, and local model configuration still work.

## What was integrated

| StudyMate behavior | Folio implementation |
| --- | --- |
| [Media and session routes](https://github.com/bushramagdy3/StudyMate/blob/main/backend/main.py) | Ordered library IDs or multipart uploads, queued indexing, original PDFs, slide previews, recording seeks, voice I/O |
| [Teacher contract](https://github.com/bushramagdy3/StudyMate/blob/main/backend/agent/contract.py) | Typed events, speech segments, aligned source references, available actions and progress |
| [Teaching loop](https://github.com/bushramagdy3/StudyMate/blob/main/backend/agent/teacher.py) | Explicit Python transitions with SQL snapshots, topic bookmarks, interruption recovery, final questions and summaries |
| [Planning](https://github.com/bushramagdy3/StudyMate/blob/main/backend/agent/planning.py) and [personalities](https://github.com/bushramagdy3/StudyMate/blob/main/backend/agent/personalities.py) | Ordered source sections, Qwen-selected teaching passages and summaries, three presentation styles and checkpoint schedules |
| [Assessment](https://github.com/bushramagdy3/StudyMate/blob/main/backend/agent/quiz.py) | Multiple-choice and written answers, grading, missed-topic weighting, answer reviews, restarts and new quizzes |

This is an independent local implementation. It does not run StudyMate's React application or require its Fish Audio, Groq, Featherless or LangGraph services. The interfaces below describe the differences a new client must handle, especially asynchronous imports, WAV speech and saved quiz attempts.

## Start the backend

Start Ollama, then run from the project root.

```powershell
.\.venv\Scripts\python.exe -B -m uvicorn api.main:app --host 127.0.0.1 --port 8000
```

Use [interactive docs](http://127.0.0.1:8000/docs) or [OpenAPI](http://127.0.0.1:8000/openapi.json). Restart an already running backend to register the routes and create the additive study_sessions table. The Streamlit process alone does not expose these routes. The API is local and unauthenticated. For a separate browser client, set STUDY_CLIENT_ORIGINS to an explicit comma-separated list of trusted origins such as http://localhost:5173. The default is same-origin access.

## First session in PowerShell

```powershell
$api = "http://127.0.0.1:8000/api"
$library = Invoke-RestMethod "$api/library"
$library | Format-Table
$ids = @($library | Select-Object -First 2 -ExpandProperty document_id)
$body = @{document_ids=$ids; environment="study_room"} | ConvertTo-Json
$lesson = Invoke-RestMethod "$api/sessions" -Method Post -ContentType "application/json" -Body $body
$session = "$api/sessions/$($lesson.session_id)"
$lesson.outline | Format-Table
$event = @{type="continue"; revision=$lesson.revision} | ConvertTo-Json
$lesson = Invoke-RestMethod "$session/events" -Method Post -ContentType "application/json" -Body $event
$lesson.speech
$lesson.speech_sources
```

The order of document_ids is the teaching order. Select only the desired course materials. Library sessions can mix the pages of one document with slides or video excerpts from other sources. A session keeps its own lesson position, attempt history, and weak topics. It references original library entries rather than copying their text or vectors.

## Inputs and synchronization

All paths below are relative to /api.

| Method and path | Purpose |
| --- | --- |
| GET /library | List indexed IDs and display names |
| POST /sessions | JSON with document_ids and environment, or multipart with repeated media fields and environment. A single pdf field is also accepted. |
| GET /sessions | List saved lessons and completion counts |
| GET /sessions/{id} | Restore current turn. For pending uploads, poll until indexing finishes and the first lesson plan is returned. |
| DELETE /sessions/{id} | Remove this lesson and its assessment history. The library and ingestion jobs remain. |
| POST /upload-pdf or /upload-media | Stage files under pdf or media without starting a lesson |
| POST /lecture-chunks | JSON with ordered document_ids. Read all indexed chunks after upload. Large responses are intended for explicit export. |
| GET /sessions/{id}/sources/default.pdf | First available visual source |
| GET /sessions/{id}/sources/{index}.pdf | Original PDF or a cached slide PDF |
| GET /sessions/{id}/sources/{index}/recording | Original recording with byte-range support |

Uploads are queued and return HTTP 202 until indexed. Keep the session_id and inspect jobs for progress or failure. Resolve failed or paused imports through POST /jobs/{job_id}/resume, then fetch the session again. Large local files can also enter through scripts/import_local.py. The existing /ingest/video endpoint handles video URLs. Pass the resulting document ID to /sessions.

Each response contains speech, speech_sources and speech_slides. Use the matching speech_sources entry while playing each segment. A global slide is a one-based passage number. The zero-based source_index identifies the file. The one-based source_page identifies an actual page or slide. Video entries have start_seconds and end_seconds for the original recording. Do not use the global number as a PDF page. A closing message can have no reference.

PowerPoint or LibreOffice converts legacy PPT to PPTX and can render PPTX as a PDF. Without a renderer, PPTX has a page-aligned text preview. Legacy PPT needs a local converter. Only open trusted presentations. Windows automation uses read-only mode with macros disabled.

## Event loop

POST /sessions/{id}/events with a JSON event. Send revision from the last returned turn to reject duplicate or stale playback callbacks. On HTTP 409 fetch the latest session. The API advertises available_events and awaiting. Only send continue after playing the complete speech list.

| Event JSON | Meaning |
| --- | --- |
| {"type":"continue"} | Advance the explanation, enter a checkpoint or resume the interrupted turn |
| {"type":"raise_hand","segment_index":1} | Pause at the second speech segment of this turn |
| {"type":"question","text":"What did page 1 mean?"} | Ask about the current topic. The answer can display an earlier source. Unsupported questions are recorded in deferred_questions. |
| {"type":"answer","text":"My answer"} | Respond to the teacher. First miss gives a hint, second miss reveals the solution. |
| {"type":"finish_topic"} | Close final-question time and mark the topic complete |
| {"type":"go_to_topic","topic_index":1} | Select a zero-based topic. Partially completed topics have bookmarks. |
| {"type":"repeat","topic_index":0} | Teach an already started topic again using a different explanation prompt |
| {"type":"summary"} | Open the study_room revision recap. Continue restores the prior turn. |

The lecture_hall mode selects up to four explanations per topic, study_room up to three, and cafe up to three with one checkpoint. Short sections use fewer segments. A guide is a sampled overview. It does not narrate all passages of a large document. All indexed passages in the active section remain eligible for student questions. Topic boundaries follow ordered document sections and Qwen selects examples from a bounded sample. Planning and explanation can fall back to excerpts. A model outage during question generation returns HTTP 503 without advancing the turn.

## Speech

POST /tutor-speech with JSON {"text":"Welcome to this lesson.","rate":1.0}. The response is WAV. Windows uses SAPI through pywin32. Other operating systems require eSpeak NG or eSpeak. The suggested rate is in each lesson turn.

POST /sessions/{id}/transcribe with multipart audio for a local Whisper transcript. The recording limit is 12 MiB and two minutes. Review or edit the returned text and submit it as an answer or question event. Transcription alone does not change progress.

## Assessment

Once quiz_available is true, use POST /sessions/{id}/quiz with {"mode":"new"}. The initial focus comes from live mistakes. Later quizzes prioritize misses on the latest submitted attempt. Questions hide solutions until grading. GET /sessions/{id}/quiz restores the active attempt. Use POST /sessions/{id}/quiz/answers with the returned attempt and one ordered entry per question, for example {"attempt":1,"answers":[0,"refraction",2,null,1]}. Options are zero-based integers. Written answers are strings. Use null to skip.

Results include score, total, explanations, correct options, expected text, original supporting references and topics_to_improve. A submitted quiz can be restarted with {"mode":"restart"} for the same items and a new attempt number. A new quiz avoids exact prior question wording. Similar concepts can recur. If a source is too short to generate new questions the API can return 409. GET /sessions/{id}/quiz/history lists submissions without changing the lesson.

Grading compares MCQ options directly. Written answers use local semantic grading with a conservative offline word-match fallback. Model-produced explanations, questions and grades can be wrong. Use the linked originals to check them.

## Checks

```powershell
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
.\.venv\Scripts\python.exe -B scripts/check_study.py
```

The second command uses an isolated library, local Ollama and a second interpreter to verify checkpoint recovery. It intentionally supplies wrong answers to exercise hints and adaptive focus.
