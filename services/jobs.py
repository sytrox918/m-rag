"""Single laptop worker shared across Streamlit and API processes via file locks."""
import hashlib
import json
import logging
import shutil
import threading
import time
from pathlib import Path
from uuid import uuid4
from urllib.parse import parse_qs, urlsplit
import re

from filelock import FileLock, Timeout
from config.settings import settings
from services.ingestion_service import ingestion_service
from storage.postgres import DocumentModel, SessionLocal, initialize


def canonical_url(url):
    parsed = urlsplit(url)
    host = parsed.hostname
    parts = parsed.path.strip("/").split("/")
    video_id = None
    if host == "youtu.be":
        video_id = parts[0]
    elif host in {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}:
        if parsed.path == "/watch":
            video_id = parse_qs(parsed.query).get("v", [None])[0]
        elif len(parts) == 2 and parts[0] in {"shorts", "embed", "live"}:
            video_id = parts[1]
    if video_id and re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        return "https://youtu.be/" + video_id
    return url


class Paused(Exception):
    pass


from services import workspaces
from contextvars import copy_context


class Jobs:
    def __init__(self):
        self.root = workspaces.data_dir() / "jobs" / ("sqlite" if workspaces.active.get() else settings.DATABASE_BACKEND)
        self.root.mkdir(parents=True, exist_ok=True)
        self.lock = FileLock(self.root / "queue.lock")
        self.thread = None

    def start(self):
        with self.lock:
            if not self.thread or not self.thread.is_alive():
                initialize()
                self.thread = threading.Thread(target=copy_context().run, args=(self.loop,), daemon=True, name="library-worker")
                self.thread.start()

    def _write(self, job):
        folder = self.root / job["id"]
        temp = folder / "status.tmp"
        temp.write_text(json.dumps(job), encoding="utf8")
        temp.replace(folder / "status.json")
        return job

    def get(self, key):
        if len(key) != 64 or any(c not in "0123456789abcdef" for c in key):
            raise KeyError(key)
        with self.lock:
            path = self.root / key / "status.json"
            if not path.exists():
                raise KeyError(key)
            return json.loads(path.read_text(encoding="utf8"))

    def list(self):
        with self.lock:
            return sorted((self.get(p.parent.name) for p in self.root.glob("*/status.json")),
                          key=lambda j: j["created"], reverse=True)

    def submit(self, kind, name, stream=None, *, url=None, detailed=True):
        name = Path(name.replace("\\", "/")).name or "upload." + kind
        digest = hashlib.sha256(kind.encode())
        temp = self.root / (uuid4().hex + ".part")
        try:
            if url:
                url = canonical_url(url)
                digest.update(url.encode())
            else:
                with temp.open("wb") as output:
                    while chunk := stream.read(1024 * 1024):
                        digest.update(chunk)
                        output.write(chunk)
            key = digest.hexdigest()
            folder = self.root / key
            with self.lock:
                if url:
                    # Include jobs queued before normalization. Prefer an already
                    # indexed source or a completed download over another retry.
                    matches = [j for j in self.list() if j.get("url") and canonical_url(j["url"]) == url]
                    if matches:
                        return max(matches, key=lambda j: (j["status"] == "ready",
                                   j["status"] in ("running", "queued"),
                                   (self.root / j["id"] / "download.json").exists()))
                if (folder / "status.json").exists():
                    return self.get(key)
                folder.mkdir(exist_ok=True)
                if not url:
                    temp.replace(folder / "source")
                return self._write(dict(id=key, name=name, kind=kind, url=url, detailed=detailed,
                                        status="queued", completed=0, total=0, stage="Waiting",
                                        created=time.time(), warnings=0))
        finally:
            temp.unlink(missing_ok=True)

    def control(self, key, action):
        with self.lock:
            job = self.get(key)
            if job["stage"] == "Publishing" and job["status"] == "running":
                raise ValueError("Already committing this import")
            if action == "enhance" and job["status"] == "ready" and (not job["detailed"] or job["warnings"]):
                job.update(status="queued", stage="Waiting", enhance=True, completed=0,
                           total=job.get("units", 0), warnings=0, error="")
            elif action == "pause" and job["status"] in ("queued", "running"):
                job["status"] = "paused"
            elif action == "resume" and job["status"] in ("paused", "failed"):
                job.update(status="queued", stage="Waiting", error="")
            else:
                raise ValueError("Action unavailable for this job")
            return self._write(job)

    def delete(self, key):
        if len(key) != 64 or any(c not in "0123456789abcdef" for c in key):
            return
        with self.lock:
            folder = self.root / key
            status = folder / "status.json"
            if status.exists():
                job = json.loads(status.read_text(encoding="utf8"))
                if job.get("status") == "running":
                    raise ValueError("Pause this import before deleting it.")
            if folder.exists():
                shutil.rmtree(folder, ignore_errors=True)

    def loop(self):
        while True:
            try:
                with FileLock(Path(settings.DATA_DIR) / "worker.lock", timeout=0):
                    self.run_one()
            except Timeout:
                pass
            except Exception:
                logging.exception("Ingestion worker")
            time.sleep(1)

    def run_one(self):
        with self.lock:
            pending = [j for j in self.list() if j["status"] in ("running", "queued")]
            if not pending:
                return
            job = pending[-1]
            job.update(status="running", started=time.time(), initial=job["completed"])
            self._write(job)
        key = job["id"]
        folder = self.root / key

        def progress(**changes):
            with self.lock:
                current = self.get(key)
                if current["status"] != "running":
                    raise Paused
                self._write({**current, **changes})

        try:
            with SessionLocal() as db:
                published = db.get(DocumentModel, key) is not None
            result = {}
            if job.get("enhance") and published:
                from services.enhancement import enhance
                result = enhance(key, progress)
            elif not published:
                result = ingestion_service.process(job["kind"], job["url"] or folder / "source",
                                                   job["name"], key, folder, progress, job["detailed"])
            with self.lock:
                self._write({**self.get(key), **result, "status": "ready", "stage": "Indexed"})
            for file in folder.glob("*.gz"):
                file.unlink(missing_ok=True)
        except Paused:
            return
        except Exception as exc:
            if isinstance(exc, (ValueError, OSError)) or exc.__class__.__module__.startswith("yt_dlp"):
                logging.error("Import failed for %s: %s", job["name"], exc)
            else:
                logging.exception("Import failed: %s", key)
            with self.lock:
                current = self.get(key)
                if current["status"] == "running":
                    self._write({**current, "status": "failed", "error": str(exc)[:500]})


class WorkspaceJobs:
    def __init__(self):
        self.instances = {}
        self.registry_lock = threading.Lock()

    def __getattr__(self, name):
        key = workspaces.data_dir().resolve()
        with self.registry_lock:
            if key not in self.instances:
                self.instances[key] = Jobs()
            instance = self.instances[key]
        return getattr(instance, name)


jobs = WorkspaceJobs()
