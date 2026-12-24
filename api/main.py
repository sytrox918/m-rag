import asyncio
from contextlib import asynccontextmanager
from contextvars import copy_context
import json
import queue
import threading
from typing import Literal

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, HttpUrl

from api.study import router as study_router
from config.settings import settings
from services.jobs import jobs
from services import workspaces
from starlette.concurrency import run_in_threadpool
from services.ollama_service import InferenceError


@asynccontextmanager
async def lifespan(app):
    jobs.start()
    yield


app = FastAPI(title="M-RAG · Local library", lifespan=lifespan)


origins = [value.strip() for value in settings.STUDY_CLIENT_ORIGINS.split(",") if value.strip()]
if origins:
    app.add_middleware(CORSMiddleware, allow_origins=origins,
                       allow_methods=["GET", "POST", "DELETE"], allow_headers=["Content-Type", "Range", "X-Study-Session"],
                       expose_headers=["Content-Range", "Accept-Ranges"])
from api.owlery import router as owlery_router
app.include_router(owlery_router)
app.include_router(study_router)


@app.middleware("http")
async def select_study_workspace(request, call_next):
    key = request.headers.get("X-Study-Session")
    if request.url.path.startswith("/api/owlery/source/") and not key:
        key=request.query_params.get("session")
    if key == "previous" and workspaces.previous_deleted().exists():
        return JSONResponse({"detail": "Previous library was deleted"}, status_code=404)
    if key is not None and key != "previous" and key not in workspaces.choices():
        return JSONResponse({"detail": "Unknown study session"}, status_code=404)
    token = workspaces.active.set(None if key=="previous" else key)
    try:
        if key:
            await run_in_threadpool(jobs.start)
        return await call_next(request)
    finally:
        workspaces.active.reset(token)


class WorkspaceName(BaseModel):
    name: str = Field(min_length=1, max_length=100)


@app.get("/api/workspaces")
def list_workspaces():
    from services.library_service import library
    result = workspaces.choices()
    token = workspaces.active.set(None)
    try:
        if not workspaces.previous_deleted().exists() and library():
            result["previous"] = "Previous library"
    finally:
        workspaces.active.reset(token)
    return result


@app.post("/api/workspaces", status_code=201)
def new_workspace(body: WorkspaceName):
    try:
        return {"id": workspaces.create(body.name), "name": body.name.strip()}
    except ValueError as exc:
        raise HTTPException(422, str(exc))


@app.exception_handler(InferenceError)
async def inference_unavailable(request, exc):
    return JSONResponse({"detail": str(exc)}, status_code=503)


class VideoRequest(BaseModel):
    url: HttpUrl
    detailed: bool = True


@app.post("/api/ingest/video", status_code=202)
def video(request: VideoRequest):
    return jobs.submit("video", request.url.host, url=str(request.url), detailed=request.detailed)


@app.post("/api/ingest/{kind}", status_code=202)
def upload(kind: Literal["pdf", "pptx", "recording"], file: UploadFile, detailed: bool = True):
    return jobs.submit("video" if kind == "recording" else kind,
                       file.filename or f"upload.{kind}", file.file, detailed=detailed)


@app.get("/api/jobs")
def list_jobs():
    return jobs.list()


@app.get("/api/jobs/{key}")
def get_job(key: str):
    try:
        return jobs.get(key)
    except KeyError:
        raise HTTPException(404, "Unknown job")


@app.post("/api/jobs/{key}/{action}")
def update_job(key: str, action: Literal["pause", "resume", "enhance"]):
    try:
        return jobs.control(key, action)
    except KeyError:
        raise HTTPException(404, "Unknown job")
    except ValueError as exc:
        raise HTTPException(409, str(exc))


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=600)
    chat_history: list[Message] = Field(default_factory=list)
    document_id: str | None = None
    beyond_sources: bool = False


@app.post("/api/ask")
def ask_question(request: AskRequest):
    from services.answer_service import answer_service
    try:
        result = answer_service.answer_question(
            request.question,
            [m.model_dump() for m in request.chat_history],
            request.document_id,
            beyond_sources=request.beyond_sources,
        )
        result.pop("evidence_docs", None)
        return result
    except InferenceError as exc:
        raise HTTPException(503, str(exc))


@app.post("/api/ask/stream")
async def ask_question_stream(request: AskRequest):
    from services.answer_service import answer_service
    messages = queue.Queue()

    def work():
        try:
            result = answer_service.answer_question(
                request.question,
                [m.model_dump() for m in request.chat_history],
                request.document_id,
                beyond_sources=request.beyond_sources,
                on_stage=lambda stage: messages.put({"stage": stage}),
                on_token=lambda token: messages.put({"token": token}),
            )
            result.pop("evidence_docs", None)
            messages.put({"result": result})
        except Exception as exc:
            messages.put({"error": str(exc) or "Unable to answer right now."})

    threading.Thread(target=copy_context().run, args=(work,), daemon=True).start()

    async def event_stream():
        while True:
            try:
                event = await asyncio.to_thread(messages.get, True, 10)
            except queue.Empty:
                yield ": waiting\n\n"
                continue
            yield "data: " + json.dumps(event) + "\n\n"
            if "result" in event or "error" in event:
                break

    return StreamingResponse(event_stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})


@app.get("/api/graph/{concept}")
def get_graph(concept: str):
    from services.graph_service import graph_service
    graph = graph_service.build_graph()
    return {"path_data": graph_service.get_learning_path(concept, graph),
            "html_data": graph_service.generate_visual_graph(concept, graph)}

from pathlib import Path
from fastapi.staticfiles import StaticFiles
web = Path(__file__).resolve().parents[1] / "frontend" / "out"
if web.is_dir():
    app.mount("/", StaticFiles(directory=web,html=True), name="owlery")
