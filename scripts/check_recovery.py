"""Crash a disposable worker after a checkpoint and recover it in a new process."""
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def run_worker(mode):
    import pymupdf
    from filelock import FileLock
    from services.jobs import jobs
    from storage.postgres import initialize, SessionLocal, ContentUnitModel, DocumentModel

    initialize()
    if mode == "interrupt":
        with pymupdf.open() as doc:
            for n in range(6):
                doc.new_page().insert_text((70, 70), f"Page {n + 1} about waves, optics and refraction.")
            jobs.submit("pdf", "recovery.pdf", io.BytesIO(doc.tobytes()), detailed=False)
    else:
        job, = jobs.list()
        assert job["completed"] == 2 and job["status"] == "running"
        with SessionLocal() as db:
            assert db.query(DocumentModel).count() == 0

    processed = []

    def embed(texts):
        if mode == "interrupt" and len(processed) == 2:
            os._exit(27)  # Only this test's disposable child reaches this line.
        processed.extend(texts)
        return [[0.] * 384 for _ in texts]

    with patch("services.ingestion_service.embedding_service.embed_batch", side_effect=embed):
        with FileLock(jobs.root / "worker.lock", timeout=5):
            jobs.run_one()
    assert mode == "recover" and len(processed) == 4
    assert jobs.list()[0]["status"] == "ready"
    with SessionLocal() as db:
        assert db.query(ContentUnitModel).count() == 6
        assert db.query(DocumentModel).count() == 1
    print("Recovered 2 committed checkpoints. Processed 4 remaining pages. Published 1 document.")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        if not os.environ.get("FOLIO_RECOVERY_CHILD"):
            raise SystemExit("Run without arguments to use a disposable library.")
        run_worker(sys.argv[1])
    else:
        with tempfile.TemporaryDirectory() as folder:
            env = dict(os.environ, DATA_DIR=folder, ASSETS_DIR=str(Path(folder) / "assets"),
                       DATABASE_BACKEND="sqlite", FOLIO_RECOVERY_CHILD="1")
            command = [sys.executable, "-B", __file__]
            result = subprocess.run([*command, "interrupt"], env=env, timeout=60)
            assert result.returncode == 27, result.returncode
            subprocess.run([*command, "recover"], env=env, check=True, timeout=60)
