"""Local study workspace. Start with streamlit run app.py."""
from pathlib import Path
import time

import psutil
from urllib.parse import urlsplit

import streamlit as st
from config.settings import settings
from services import workspaces
from services.jobs import jobs
from services import exports, library_service, previews

st.set_page_config(page_title="Folio · M-RAG", page_icon="📚", layout="wide")
st.markdown("""<style>
.block-container { max-width: 1080px; padding-top: 3rem; }
h1,h2 { font-family: Georgia,serif !important; letter-spacing: -.035em; }
h1 { font-size: clamp(2.1rem,4vw,3.1rem) !important; }
[data-testid="stChatMessage"] { padding: 1.2rem; border-radius: .8rem; }
[data-testid="stChatMessage"] p { max-width: 68ch; line-height:1.65; }
[data-testid="stProgress"] { font-variant-numeric:tabular-nums; }
</style>""", unsafe_allow_html=True)

def open_workspace(key):
    st.session_state.clear()
    st.session_state.workspace_id = key
    st.query_params["session"] = key
    st.rerun()


available = workspaces.choices()
if (Path(settings.DATA_DIR) / "library.db").exists() or settings.DATABASE_BACKEND == "postgres":
    available["previous"] = "Previous library"
key = st.session_state.get("workspace_id", st.query_params.get("session"))
if key not in available:
    st.title("Study sessions")
    st.write("Create a session for a course or project. Its materials, conversations, and practice stay together.")
    with st.form("new_workspace"):
        name = st.text_input("Session name", placeholder="e.g. Physics midterm", max_chars=100)
        if st.form_submit_button("Create study session", type="primary"):
            if name.strip():
                open_workspace(workspaces.create(name))
            st.info("Enter a session name.")
    if available:
        selected = st.selectbox("Resume a session", list(available), format_func=available.get)
        if st.button("Open study session"):
            open_workspace(selected)
    st.stop()

st.session_state.workspace_id = key
workspaces.active.set(None if key == "previous" else key)
jobs.start()
with st.sidebar:
    st.title(available[key])
    if st.button("Switch or create session"):
        st.session_state.clear()
        st.query_params.clear()
        st.rerun()
    section = st.radio("Study tools", ["Library", "Study planner", "Reader", "Tutor", "Guided lessons", "Concept studio", "Learning paths"],
                       key="section")
    st.caption(f"Local inference / {settings.OLLAMA_MODEL}")


@st.fragment(run_every="10s")
def resources():
    ram = psutil.virtual_memory()
    disk = psutil.disk_usage(settings.DATA_DIR)
    st.progress(float(ram.percent / 100), text=f"RAM in use  {ram.percent:.0f}%")
    st.caption(f"{ram.available / 2**30:.1f} GiB RAM free  /  {disk.free / 2**30:.0f} GiB disk free")
    if ram.available < settings.RERANK_MIN_AVAILABLE_MB * 2**20:
        st.caption("Low memory. New queries can use hybrid search without loading BGE.")


with st.sidebar:
    resources()


@st.fragment(run_every="4s")
def queue():
    workspaces.active.set(None if key == "previous" else key)
    records = jobs.list()
    if not records:
        st.info("Your library is empty. Import a source to start studying.")
        return
    for job in records:
        with st.container(border=True):
            detail, action = st.columns([4, 1])
            with detail:
                st.write(job["name"])
                status = job["status"]
                st.caption(f"{job['kind'].upper()}  ·  {status.title()}  ·  {job['stage']}"
                           + (f"  ·  {job['units']} passages" if "units" in job else ""))
                if job["total"] and status != "ready":
                    st.progress(min(1., job["completed"] / job["total"]),
                                text=f"{job['completed']} / {job['total']}")
                    delta = job["completed"] - job.get("initial", job["completed"])
                    if status == "running" and delta >= 3:
                        remaining = (time.time() - job["started"]) * (job["total"] - job["completed"]) / delta
                        st.caption(f"Estimated time left: {max(1, round(remaining / 60))} min")
                if job.get("error"):
                    if job.get("url") and (jobs.root / job["id"] / "download.json").exists() and job["stage"] == "Downloading":
                        st.info("The recording is available locally. Resume to index it.")
                    else:
                        st.error(job["error"])
                if job["warnings"]:
                    st.warning(f"{job['warnings']} enrichment warnings. " + job.get("last_warning", ""))
            if status == "ready" and (not job["detailed"] or job["warnings"]):
                if action.button("Enrich", key="enrich_" + job["id"],
                                 help="Add topics, retry missing descriptions and refresh the index"):
                    jobs.control(job["id"], "enhance")
                    st.rerun()
            if status != "ready" and (status != "running" or job["stage"] != "Publishing"):
                command = "pause" if status in ("running", "queued") else "resume"
                if action.button(command.title(), key=job["id"]):
                    jobs.control(job["id"], command)
                    st.rerun(scope="app")


def library():
    from fastapi import HTTPException
    from types import SimpleNamespace
    from study.media import enqueue
    st.title("Session materials")
    st.write("Collect readings, slide decks and recordings. Ask questions across them or focus on one.")
    with st.container(border=True):
        method = st.segmented_control("Add a source", ["Upload", "Local path", "Video URL"],
                                      default="Upload", required=True)
        if method == "Upload":
            source = st.file_uploader("Files up to 200 MB · use Local path for larger recordings",
                                      type=["pdf", "ppt", "pptx", "mp4", "webm", "mkv", "mov", "mp3", "wav", "m4a", "avi"], accept_multiple_files=True)
        else:
            source = st.text_input("Absolute path on this laptop" if method == "Local path"
                                   else "Public video URL")
        detailed = st.checkbox("Extract topics and prerequisites", value=False,
                               help="Adds a local model call per passage. Enable for learning paths.")
        if st.button("Add to library", type="primary", disabled=not source):
            try:
                if method == "Upload":
                    for uploaded in source:
                        uploaded.seek(0)
                        job, = enqueue([SimpleNamespace(filename=uploaded.name, file=uploaded)], detailed=detailed)
                        st.success(f"{job['name']} / {job['status']}")
                elif method == "Video URL":
                    url = urlsplit(source)
                    if url.scheme not in ("http", "https") or not url.hostname:
                        raise ValueError("Enter an HTTP or HTTPS video URL.")
                    job = jobs.submit("video", url.hostname, url=source, detailed=detailed)
                else:
                    path = Path(source.strip().strip('"'))
                    with path.open("rb") as stream:
                        job, = enqueue([SimpleNamespace(filename=path.name, file=stream)], detailed=detailed)
                if method != "Upload":
                    st.success(f"{job['name']} / {job['status']}")
            except (OSError, ValueError, HTTPException) as exc:
                st.error(str(exc))
    docs = library_service.library()
    if docs:
        from study import store
        lessons = store.sessions()
        unfinished = next((item for item in lessons if item["phase"] != "ended"
                           and all(doc in docs for doc in item["document_ids"])), None)
        next_lesson = unfinished or next(iter(lessons), None)
        title = ("Resume lesson" if unfinished else "Review completed lesson") if next_lesson else "Plan a lesson"
        st.subheader("Study these materials")
        st.button("Plan coverage and daily review", on_click=st.session_state.update, args=({"section": "Study planner"},))
        lesson_col, tutor_col, map_col = st.columns(3)
        lesson_col.button(title, on_click=st.session_state.update,
                          args=({"section": "Guided lessons", "open_lesson":
                                 next_lesson["session_id"] if next_lesson else None},))
        tutor_col.button("Ask a question", on_click=st.session_state.update, args=({"section": "Tutor"},))
        map_col.button("Map concepts", on_click=st.session_state.update, args=({"section": "Concept studio"},))
    st.subheader("Imports")
    queue()


def preview(doc_id, page, timestamp, key):
    if page is None and timestamp is None:
        return
    source = previews.original(doc_id)
    if not source:
        return
    label = "Show original page" if page else "Play excerpt"
    if st.toggle(label, key=key):
        try:
            if page:
                st.image(previews.pdf_page(source, page))
            else:
                kind, clip = previews.recording_clip(source, timestamp)
                if kind == "video":
                    st.video(clip)
                else:
                    st.audio(clip, format="audio/mpeg")
        except Exception as exc:
            st.warning(f"Preview unavailable. {exc}")


def sources(result, message_id):
    st.caption(f"{result['grounding'].title()} support · {result['latency']['total']:.1f} s")
    cited = {eid for claim in result["claims"] for eid in claim["evidence_ids"]}
    for item in result["evidence"]:
        if item["evidence_id"] not in cited:
            continue
        location = (f"page {item['page']}" if item["page"] else f"slide {item['slide']}"
                    if item["slide"] else f"{item['start_time']:.0f}–{item['end_time']:.0f} s")
        with st.expander(f"{item['document_name']} · {location}"):
            for claim in result["claims"]:
                if item["evidence_id"] in claim["evidence_ids"]:
                    st.write(claim["text"])
            st.caption(item["page_content"])
            if item.get("visual_observation"):
                st.caption("Image reading \u00b7 " + item["visual_observation"])
            preview(item["document_id"], item["page"], item["start_time"],
                    f"source_{message_id}_{item['content_unit_id']}")
            for asset in item["asset_ids"] or []:
                for suffix in (".jpg", ".png"):
                    path = workspaces.assets_dir() / (asset + suffix)
                    if path.exists():
                        st.image(str(path))


def scoped_export(export, doc_id):
    from contextvars import copy_context
    ctx = copy_context()
    return lambda: ctx.copy().run(export, doc_id)


def reader():
    st.title("Read and recall")
    docs = library_service.library()
    if not docs:
        st.info("Import a source first. You can read the text here even when Ollama is offline.")
        return
    doc_id = st.selectbox("Open source", list(docs), format_func=docs.get)
    query = st.text_input("Find words", placeholder="Search the closest 60 matches")
    mode = st.segmented_control("View", ["Passages", "Practice cards"], default="Passages",
                                required=True, label_visibility="collapsed")
    key = ("reader", doc_id, query)
    if st.session_state.get("reader_view") != key:
        st.session_state.reader_view = key
        st.session_state.reader_page = 0
    page = st.session_state.reader_page
    total, units = library_service.passages(doc_id, query, page)
    if not units:
        st.info("No passages match. Try a different keyword.")
        return
    if units[0].source_type == "video":
        st.download_button("Download full transcript", scoped_export(exports.transcript, doc_id),
                           file_name="transcript.vtt", mime="text/vtt", on_click="ignore")
    else:
        st.download_button("Download reading", scoped_export(exports.text_export, doc_id),
                           file_name="reading.md", mime="text/markdown", on_click="ignore")
    prev, counter, after = st.columns([1, 3, 1])
    if prev.button("Previous", disabled=page == 0):
        st.session_state.reader_page -= 1
        st.rerun()
    counter.caption(f"{page * 12 + 1}\u2013{page * 12 + len(units)} of {total} passages")
    if after.button("Next", disabled=(page + 1) * 12 >= total):
        st.session_state.reader_page += 1
        st.rerun()
    if mode == "Practice cards":
        cards = [card for unit in units if (card := library_service.study_card(unit))]
        if not cards:
            st.info("This set needs more complete sentences to make practice cards.")
        for index, card in enumerate(cards, 1):
            with st.container(border=True):
                st.caption(f"Card {index}  \u00b7  {card['location']}")
                st.write(card["prompt"])
                with st.expander("Reveal answer"):
                    st.write(card["answer"])
                    st.caption(card["sentence"])
        return
    for unit in units:
        with st.container(border=True):
            st.caption(library_service.location(unit))
            st.write(unit.text or "")
            if unit.visual_description:
                st.caption("Image reading \u00b7 " + unit.visual_description)
            preview(unit.document_id, unit.page, unit.start_time, f"preview_{unit.id}")
            if unit.asset_ids and not unit.page:
                if st.toggle("Show images", key=f"images_{unit.id}"):
                    for asset in unit.asset_ids:
                        for suffix in (".jpg", ".png"):
                            path = workspaces.assets_dir() / (asset + suffix)
                            if path.is_file():
                                st.image(str(path))


def tutor():
    from services.answer_service import answer_service
    st.title("Study with your sources")
    docs = library_service.library()
    if not docs:
        st.info("Finish an import in Library before asking your first question.")
        return
    doc_id = st.selectbox("Search scope", [None, *docs], format_func=lambda k: docs.get(k, "All sources"))
    threads = workspaces.conversations(doc_id)
    with st.sidebar:
        name = st.text_input("New conversation")
        active_key = f"selected_{doc_id}"
        if st.button("Create conversation", disabled=not name.strip()):
            if name.strip() not in threads:
                workspaces.update_conversation(doc_id, name.strip(), [], create_only=True)
                threads[name.strip()] = []
            st.session_state[active_key] = name.strip()
        selected = st.radio("Conversations", list(threads), key=active_key)
        history = threads[selected]
        if st.button("Clear conversation"):
            workspaces.update_conversation(doc_id, selected, [])
            history.clear()
        st.download_button("Save notes", lambda: exports.notes(history),
                           file_name="study-notes.md", mime="text/markdown", disabled=not history)
    for message_id, message in enumerate(history):
        with st.chat_message(message["role"]):
            st.write(message["content"])
            if "result" in message:
                sources(message["result"], message_id)
    if prompt := st.chat_input("Ask about your sources", max_chars=600):
        with st.chat_message("user"):
            st.write(prompt)
        with st.spinner("Finding passages and checking claims…"):
            try:
                result = answer_service.answer_question(prompt, history[-4:], doc_id)
                result.pop("evidence_docs", None)
                workspaces.update_conversation(doc_id, selected, [dict(role="user", content=prompt),
                                dict(role="assistant", content=result["answer"], result=result)], append=True)
                st.rerun()
            except Exception as exc:
                st.error(f"Could not answer. {exc}")


def learning():
    from services.graph_service import graph_service
    st.title("Learning paths")
    st.write("Explore prerequisites from sources imported with topic extraction enabled.")
    target = st.text_input("Concept", placeholder="e.g. refraction")
    if target:
        graph = graph_service.build_graph()
        result = graph_service.get_learning_path(target, graph)
        if "error" in result:
            st.info(result["error"])
            return
        st.iframe(graph_service.generate_visual_graph(target, graph), height=520, alt="Prerequisite graph")
        for i, step in enumerate(result["path"], 1):
            st.subheader(f"{i}. {step['concept'].title()}")
            for source in step["recommended_sources"]:
                st.caption(source["document_name"])
            for edge in step["dependencies"]:
                origin = edge["evidence"]
                st.caption(f"Depends on {edge['concept']} according to {origin['document_name']}")


def guided_lessons():
    from fastapi import HTTPException
    from study import assessment, material, store, teacher
    from study.schemas import SessionStart, Simple, Navigate, Interrupt, StudentText, Submission

    st.title("Guided lessons")
    st.write("Study your indexed materials with a local AI teacher. Lessons and quiz progress are saved.")
    try:
        saved = store.sessions()
        docs = library_service.library()
    except Exception as exc:
        st.error(f"Could not load guided lessons. {exc}")
        return
    if not docs:
        st.info("Import and finish indexing a source in Library first.")
        return

    labels = {row["session_id"]: f"{docs.get(row['document_ids'][0], 'Lesson')} / "
              f"{row['completed']}/{row['topics']} topics / {row['created_at']:%b %d %H:%M} / {row['session_id'][:5]}"
              for row in saved}
    pending = st.session_state.pop("open_lesson", None)
    if pending in labels:
        st.session_state.lesson_picker = pending
    selected = st.selectbox("Saved lesson", [None, *labels], key="lesson_picker",
                            format_func=lambda key: "Start a new lesson" if key is None else labels[key])
    if selected is not None:
        state = store.read(selected)
        if state["phase"] == "preparing":
            if not all(doc_id in docs for doc_id in state["document_ids"]):
                st.info("Your lesson will be available once its materials finish indexing.")
                return
            try:
                with st.spinner("Preparing your lesson outline?"), store.edit(selected, state["revision"]) as current:
                    material.plan(current)
                state = store.read(selected)
            except Exception as exc:
                st.error(f"Could not prepare the lesson. {exc}")
                if st.button("Retry planning"):
                    st.rerun()
                return
        lesson = teacher.turn(state)
    else:
        with st.container(border=True):
            picked = st.multiselect("Course materials, in teaching order", list(docs),
                                    default=list(docs)[:32], format_func=docs.get, max_selections=32)
            environment = st.radio("Teaching style", ["study_room", "lecture_hall", "cafe"],
                                    format_func=lambda value: value.replace("_", " ").title(), horizontal=True)
            if st.button("Plan lesson", type="primary", disabled=not picked):
                try:
                    state = store.create(picked, environment)
                    st.session_state.open_lesson = state["session_id"]
                    st.rerun()
                except Exception as exc:
                    st.error(f"Could not plan this lesson. {exc}")
        return

    if lesson.outline:
        st.progress(lesson.lecture_progress, text=f"{len(lesson.completed_topics)} of {len(lesson.outline)} topics complete")
        with st.expander("Lesson outline", expanded=True):
            for topic in lesson.outline:
                marker = "✓ " if topic.index in lesson.completed_topics else "▶ " if topic.index == lesson.current_topic else ""
                st.write(f"{marker}{topic.index + 1}. **{topic.title}** — {topic.summary}")
                a, b = st.columns(2)
                if topic.index in lesson.started_topics and a.button("Repeat", key=f"repeat_{selected}_{topic.index}"):
                    with store.edit(selected, lesson.revision) as current:
                        teacher.dispatch(current, Navigate(type="repeat", topic_index=topic.index))
                    st.rerun()
                if b.button("Go to topic", key=f"goto_{selected}_{topic.index}"):
                    with store.edit(selected, lesson.revision) as current:
                        teacher.dispatch(current, Navigate(type="go_to_topic", topic_index=topic.index))
                    st.rerun()

    st.subheader("Teacher")
    segment = 0
    if len(lesson.speech) > 1:
        segment = st.radio("Passage", range(len(lesson.speech)), horizontal=True,
                           format_func=lambda i: str(i + 1), key=f"passage_{selected}_{lesson.revision}")
    ref = lesson.speech_sources[segment] if segment < len(lesson.speech_sources) else None
    if ref and ref.source_page:
        from study.media import visual_path
        try:
            st.image(previews.pdf_page(visual_path(state, ref.source_index), ref.source_page),
                     caption=f"{ref.source_name} · {ref.source_page}")
        except Exception as exc:
            st.caption(f"Source preview unavailable. {exc}")
    elif ref and ref.start_seconds is not None:
        preview(ref.document_id, None, ref.start_seconds, f"lesson_clip_{selected}_{ref.unit_id}")
    spoken = st.toggle("Read lesson aloud", value=True, key="guided_spoken")
    if spoken and lesson.speech:
        from study.media import synthesize

        turn_key = (selected, lesson.revision, segment)
        try:
            if st.session_state.get("guided_audio_turn") != turn_key:
                with st.spinner("Preparing the teacher's voice…"):
                    audio = synthesize(lesson.speech[segment], lesson.speech_rate)
                st.session_state.guided_audio = audio
                st.session_state.guided_audio_turn = turn_key
            autoplay = st.session_state.get("guided_played_turn") != turn_key
            st.audio(st.session_state.guided_audio, format="audio/wav", autoplay=autoplay)
            st.session_state.guided_played_turn = turn_key
        except Exception as exc:
            st.warning(f"Voice playback unavailable. {exc}")
    if lesson.speech:
        st.markdown(lesson.speech[segment])
    if ref:
        st.caption(ref.source_name)

    event_type = None
    if "continue" in lesson.available_events:
        if segment + 1 < len(lesson.speech):
            st.button("Next passage", type="primary", on_click=st.session_state.update,
                      args=({f"passage_{selected}_{lesson.revision}": segment + 1},))
        elif st.button("Continue", type="primary"):
            event_type = Simple(type="continue", revision=lesson.revision)
    if "raise_hand" in lesson.available_events and st.button("Ask a question"):
        event_type = Interrupt(type="raise_hand", segment_index=segment, revision=lesson.revision)
    if lesson.awaiting in ("answer", "question"):
        recording = st.audio_input("Record your response", key=f"voice_{selected}_{lesson.revision}")
        if recording and st.button("Transcribe recording"):
            from types import SimpleNamespace
            from study.media import transcribe
            try:
                recording.seek(0)
                field = "checkpoint" if lesson.awaiting == "answer" else "question"
                with st.spinner("Transcribing your response…"):
                    st.session_state[f"{field}_{selected}_{lesson.revision}"] = transcribe(
                        SimpleNamespace(file=recording))["text"][:2000]
            except Exception as exc:
                st.warning(f"Could not transcribe recording. {exc}")
    if lesson.awaiting == "answer":
        if state.get("attempts") and not state.get("adaptive_checkpoint") and st.button("Teach this another way"):
            from study import coach
            try:
                with st.spinner("Finding a different way to teach this passage…"):
                    with store.edit(selected, lesson.revision) as current:
                        q = current["pending"]
                        source = q["source"]
                        text = next(material.passages([source]))[1][:2200]
                        repair = dict(ref=source, text=text, exercise=q, last_answer=current.get("last_checkpoint_answer",""),
                                      stage="diagnose", asked=[q["question"]])
                        repair = coach.diagnose({"activity":repair})["activity"]
                        current["adaptive_checkpoint"] = repair
                        current["speech"] = [repair["probe"]["question"]]
                st.rerun()
            except Exception as exc:
                st.error(f"Could not prepare a diagnostic. {exc}")
        answer = st.text_input("Your answer", key=f"checkpoint_{selected}_{lesson.revision}")
        if st.button("Submit answer", disabled=not answer.strip()):
            event_type = StudentText(type="answer", text=answer, revision=lesson.revision)
    if lesson.awaiting == "question":
        question = st.text_input("Ask about this topic", key=f"question_{selected}_{lesson.revision}")
        if st.button("Send question", disabled=not question.strip()):
            event_type = StudentText(type="question", text=question, revision=lesson.revision)
    if "summary" in lesson.available_events and st.button("Review summary"):
        event_type = Simple(type="summary", revision=lesson.revision)
    if "finish_topic" in lesson.available_events and st.button("Finish topic"):
        event_type = Simple(type="finish_topic", revision=lesson.revision)
    if event_type:
        try:
            with store.edit(selected, event_type.revision) as current:
                teacher.dispatch(current, event_type)
            st.rerun()
        except Exception as exc:
            st.error(f"Could not update the lesson. {exc}")

    if lesson.quiz_available:
        st.divider()
        st.subheader("Review quiz")
        state = store.read(selected)
        quiz = state.get("quiz")
        if not quiz or quiz.get("result"):
            if st.button("Start adaptive quiz", type="primary"):
                try:
                    with store.edit(selected) as current:
                        assessment.start_quiz(current, "new")
                    st.rerun()
                except Exception as exc:
                    st.error(f"Could not create quiz. {exc}")
        else:
            answers = []
            with st.form(f"quiz_{selected}_{quiz['attempt']}"):
                for i, question in enumerate(quiz["items"]):
                    st.markdown(f"**{i + 1}. {question['question']}**")
                    if question["kind"] == "mcq":
                        choice = st.radio("Choose one", question["options"], index=None, key=f"quiz_{selected}_{quiz['attempt']}_{i}", label_visibility="collapsed")
                        answers.append(question["options"].index(choice) if choice else None)
                    else:
                        response = st.text_input("Your answer", key=f"quiz_{selected}_{quiz['attempt']}_{i}")
                        answers.append(response or None)
                submitted = st.form_submit_button("Grade quiz", type="primary")
            if submitted:
                try:
                    with store.edit(selected) as current:
                        assessment.submit(current, Submission(attempt=quiz["attempt"], answers=answers))
                    st.rerun()
                except Exception as exc:
                    st.error(f"Could not grade quiz. {exc}")
        if quiz and quiz.get("result"):
            result = quiz["result"]
            st.success(f"Score: {result['score']} / {result['total']}")
            for item in result["review"]:
                with st.expander(("✓ " if item["correct"] else "Review · ") + item["question"]):
                    st.write(item["feedback"])
                    st.caption(item["explanation"])
            if st.button("Retake with new questions"):
                with store.edit(selected) as current:
                    assessment.start_quiz(current, "new")
                st.rerun()

    if st.button("Delete saved lesson", type="secondary"):
        store.remove(selected)
        st.rerun()


from study.studio_ui import studio
from study.coach_ui import planner


{"Study planner": planner, "Concept studio": studio, "Library": library, "Reader": reader, "Tutor": tutor, "Guided lessons": guided_lessons,
 "Learning paths": learning}[section]()
