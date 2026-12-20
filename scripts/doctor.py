"""Check local prerequisites without loading models or downloading anything."""
import importlib.util
import json
import platform
import shutil
import sqlite3
import sys
from pathlib import Path
from urllib import request

import psutil

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from config.settings import settings


def inspect_system():
    from huggingface_hub import try_to_load_from_cache
    import imageio_ffmpeg

    yield "Python", platform.python_version(), sys.version_info >= (3, 11)
    for package in ("streamlit", "fastapi", "torch", "pymupdf", "av", "faster_whisper",
                    "sentence_transformers", "pyvis", "pgvector"):
        found = bool(importlib.util.find_spec(package))
        yield package, "installed" if found else "missing", found
    try:
        path = imageio_ffmpeg.get_ffmpeg_exe()
        yield "FFmpeg", Path(path).name, bool(shutil.which(path))
    except RuntimeError as exc:
        yield "FFmpeg", str(exc), False
    try:
        url = settings.OLLAMA_URL.rstrip("/") + "/api/tags"
        client = request.build_opener(request.ProxyHandler({}))
        with client.open(url, timeout=4) as reply:
            names = {item["name"] for item in json.load(reply)["models"]}
        yield "Ollama", settings.OLLAMA_MODEL, settings.OLLAMA_MODEL in names
    except OSError as exc:
        yield "Ollama", str(exc), False
    for model, weights in ((settings.EMBEDDING_MODEL, "model.safetensors"),
                           (settings.RERANKER_MODEL, "model.safetensors"),
                           ("Systran/faster-whisper-" + settings.WHISPER_MODEL, "model.bin")):
        path = try_to_load_from_cache(model, weights)
        yield "Local weights", model, isinstance(path, str) and Path(path).is_file()
    if settings.DATABASE_BACKEND == "sqlite":
        db = sqlite3.connect(":memory:")
        try:
            db.execute("CREATE VIRTUAL TABLE probe USING fts5(body)")
            yield "SQLite FTS5", sqlite3.sqlite_version, True
        except sqlite3.DatabaseError as exc:
            yield "SQLite FTS5", str(exc), False
        finally:
            db.close()
    else:
        from storage.postgres import engine
        from sqlalchemy.exc import SQLAlchemyError
        try:
            with engine.connect() as conn:
                version = conn.exec_driver_sql("SELECT extversion FROM pg_extension WHERE extname='vector'").scalar()
            yield "pgvector", version, bool(version)
        except SQLAlchemyError as exc:
            yield "PostgreSQL", str(exc.orig), False


if __name__ == "__main__":
    passed = True
    for name, detail, ok in inspect_system():
        print("[OK]" if ok else "[CHECK]", name, detail)
        passed &= ok
    print(f"RAM available {psutil.virtual_memory().available / 2**30:.1f} GiB")
    print(f"Disk available {shutil.disk_usage('.').free / 2**30:.1f} GiB")
    raise SystemExit(0 if passed else 1)
