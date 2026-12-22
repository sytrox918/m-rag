"""Backend-only teaching, source synchronization, voice and assessment routes."""
from fastapi import APIRouter, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile as StarletteUpload

from services.jobs import jobs
from services.library_service import library
from services.previews import original
from storage.postgres import SessionLocal, DocumentModel
from study import assessment, material, media, store, teacher
from study.schemas import SessionStart, Speech, StudentEvent, Submission, QuizRequest, Turn, Quiz, Result

router = APIRouter(prefix="/api", tags=["Guided study"])


def pending(ids):
    result = []
    with SessionLocal() as db:
        for key in ids:
            if db.get(DocumentModel, key):
                continue
            try:
                job = jobs.get(key)
            except KeyError:
                raise HTTPException(404, "Unknown source ID")
            result.append({k: job[k] for k in ("id", "status", "completed", "total", "stage", "error")
                           if k in job})
    return result


def prepare(state):
    if state["phase"] == "preparing":
        waiting = pending(state["document_ids"])
        if waiting:
            return JSONResponse(teacher.turn(state, waiting).model_dump(), status_code=202)
        with store.edit(state["session_id"], state["revision"]) as state:
            material.plan(state)
    return teacher.turn(state)


def create_session(body):
    pending(body.document_ids)
    return prepare(store.create(body.document_ids, body.environment))


def upload(files):
    results = media.enqueue(files)
    ids = [job["id"] for job in results]
    if waiting := pending(ids):
        return JSONResponse(dict(document_ids=ids, jobs=waiting), status_code=202)
    return chunks(ids)


def chunks(ids):
    return dict(document_ids=ids, lecture_chunks=[dict(**ref, text=text)
                for ref, text in material.passages(material.sources(ids))])


@router.get("/library")
def documents():
    return [{"document_id": key, "name": name} for key, name in library().items()]


@router.post("/upload-pdf")
def upload_pdf(pdf: UploadFile = File(...)):
    return upload([pdf])


@router.post("/upload-media")
def upload_media(media: list[UploadFile] = File(...)):
    return upload(media)


@router.post("/lecture-chunks")
def lecture_chunks(body: SessionStart):
    return chunks(body.document_ids)


@router.get("/sessions")
def list_sessions():
    return store.sessions()


@router.post("/sessions", response_model=Turn, responses={202: {"model": Turn}}, openapi_extra={
    "requestBody": {"required": True, "content": {
        "application/json": {"schema": SessionStart.model_json_schema()},
        "multipart/form-data": {"schema": {"type": "object", "properties": {
            "media": {"type": "array", "items": {"type": "string", "format": "binary"}},
            "environment": {"type": "string", "default": "study_room"}}}}}}})
async def start(request: Request):
    """Send ordered Folio document IDs or multipart uploads. Poll the returned session if HTTP 202."""
    try:
        if request.headers.get("content-type", "").startswith("multipart/form-data"):
            async with request.form(max_files=32) as form:
                files = form.getlist("media") or form.getlist("pdf")
                if not all(isinstance(f, StarletteUpload) for f in files):
                    raise HTTPException(422, "Expected uploaded files.")
                body = SessionStart(document_ids=["pending"], environment=form.get("environment", "study_room"))
                queued = await run_in_threadpool(media.enqueue, files)
                body.document_ids = [j["id"] for j in queued]
        else:
            body = SessionStart.model_validate_json(await request.body())
    except ValidationError as exc:
        raise HTTPException(422, exc.errors(include_input=False, include_url=False)) from exc
    return await run_in_threadpool(create_session, body)


@router.get("/sessions/{key}", response_model=Turn, responses={202: {"model": Turn}})
def session(key: str):
    return prepare(store.read(key))


@router.delete("/sessions/{key}", status_code=204)
def delete(key: str):
    store.remove(key)


@router.post("/sessions/{key}/events", response_model=Turn)
def send_event(key: str, event: StudentEvent):
    with store.edit(key, event.revision) as state:
        teacher.dispatch(state, event)
    return teacher.turn(state)


@router.get("/sessions/{key}/sources/default.pdf")
def first_visual(key: str):
    state = store.read(key)
    index = next((r["source_index"] for r in state["sources"] if r["source_type"] != "video"), -1)
    return FileResponse(media.visual_path(state, index), media_type="application/pdf")


@router.get("/sessions/{key}/sources/{index}.pdf")
def visual(key: str, index: int):
    return FileResponse(media.visual_path(store.read(key), index), media_type="application/pdf")


@router.get("/sessions/{key}/sources/{index}/recording")
def recording(key: str, index: int):
    state = store.read(key)
    ref = next((s for s in state["sources"] if s["source_index"] == index and s["source_type"] == "video"), None)
    source = original(ref["document_id"]) if ref else None
    if not source:
        raise HTTPException(404, "Recording unavailable")
    import mimetypes
    mime = mimetypes.guess_type(ref["source_name"])[0] or mimetypes.guess_type(str(source))[0]
    return FileResponse(source, media_type=mime or "application/octet-stream")


@router.post("/sessions/{key}/transcribe")
def voice_input(key: str, audio: UploadFile = File(...)):
    store.read(key)
    return media.transcribe(audio)


@router.post("/tutor-speech")
def voice_output(speech: Speech):
    if speech.voice != "local":
        import asyncio
        import aiohttp
        import edge_tts

        async def render():
            rate = f"{round((speech.rate - 1) * 100):+d}%"
            speaker = edge_tts.Communicate(speech.text, speech.voice, rate=rate)
            return b"".join([part["data"] async for part in speaker.stream() if part["type"] == "audio"])

        try:
            audio = asyncio.run(asyncio.wait_for(render(), timeout=25))
        except (aiohttp.ClientError, edge_tts.exceptions.EdgeTTSException, TimeoutError, OSError) as exc:
            raise HTTPException(503, "Regional voice unavailable. Choose local speech or captions.") from exc
        return Response(audio, media_type="audio/mpeg")
    return Response(media.synthesize(speech.text, speech.rate), media_type="audio/wav")


@router.post("/sessions/{key}/quiz", response_model=Quiz)
def quiz(key: str, body: QuizRequest):
    with store.edit(key) as state:
        return assessment.start_quiz(state, body.mode)


@router.get("/sessions/{key}/quiz", response_model=Quiz)
def get_quiz(key: str):
    return assessment.public_quiz(store.read(key))


@router.post("/sessions/{key}/quiz/answers", response_model=Result)
def mark_quiz(key: str, body: Submission):
    with store.edit(key) as state:
        return assessment.submit(state, body)


@router.get("/sessions/{key}/quiz/history", response_model=list[Result])
def quiz_history(key: str):
    return store.read(key)["history"]
