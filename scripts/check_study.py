"""Local end-to-end teaching check using an isolated library and real Ollama calls."""
import os
import sys
import subprocess
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def check(root):
    os.environ.update(DATA_DIR=root, ASSETS_DIR=str(Path(root) / "assets"), DATABASE_BACKEND="sqlite")
    from api.main import app
    from ingestion.common.batches import batch
    from storage.vector_store import vector_store
    from storage.postgres import initialize
    from unittest.mock import patch
    initialize()
    pages = [
        "Light travels at about 300,000 kilometers per second in a vacuum. "
        "The speed of light is lower in glass. A lens bends light by refraction.",
        "A convex lens converges parallel rays to a focal point. A concave lens diverges them. "
        "The focal length is the distance between the lens center and the focal point.",
    ]
    vector_store.save_batches(iter(batch("optics", "optics.pdf", "pdf", text, [], page=i)
                                   for i, text in enumerate(pages, 1)))
    with patch("api.main.jobs.start"), TestClient(app) as client:
        def post(path, **body):
            r = client.post("/api/" + path, json=body)
            assert r.status_code == 200, r.text
            return r.json()

        lesson = post("sessions", document_ids=["optics"])
        path = "sessions/" + lesson["session_id"]
        event = path + "/events"
        print(lesson["outline"], flush=True)
        start = post(event, type="continue")
        interruption = post(event, type="raise_hand", segment_index=1)
        # A separate interpreter must be able to resume without model or
        # application memory from this one.
        recovered = subprocess.check_output([sys.executable, "-B", "-c",
            "from study.store import read; from study.teacher import turn; import sys; "
            "print(turn(read(sys.argv[1])).phase)", lesson["session_id"]], cwd=Path(__file__).resolve().parents[1])
        assert recovered.decode().strip() == interruption["phase"] == "listening"
        print("Recovered the interruption in another process", flush=True)
        reply = post(event, type="question", text="How fast is light in a vacuum on page 1?")
        print(reply["speech"], flush=True)
        assert reply["current_source"]["source_page"] == 1 and not reply["deferred_questions"]
        assert post(event, type="continue")["speech"] == start["speech"][1:]
        checkpoint = post(event, type="continue")
        assert checkpoint["awaiting"] == "answer"
        assert post(event, type="answer", text="I don't know.")["awaiting"] == "answer"
        assert post(event, type="answer", text="I don't know.")["phase"] == "feedback"
        post(event, type="continue")
        assert post(event, type="finish_topic")["quiz_available"]
        quiz = post(path + "/quiz", mode="new")
        assert quiz["focus_topics"][0]["index"] == 0
        items = quiz["questions"]
        assert len(items) >= 5 and all("answer" not in q for q in items)
        print("Quiz:", [q["question"] for q in items], flush=True)
        result = post(path + "/quiz/answers", attempt=quiz["attempt"],
                      answers=[0 if q["kind"] == "mcq" else "I don't know" for q in items])
        print("Score", result["score"], "/", result["total"], flush=True)
        retry = post(path + "/quiz", mode="restart")
        assert retry["questions"] == items
        post(path + "/quiz/answers", attempt=retry["attempt"], answers=[None] * len(items))
        fresh = post(path + "/quiz", mode="new")
        assert {q["question"] for q in fresh["questions"]}.isdisjoint(q["question"] for q in items)
        print("Retake and adaptive questions passed", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        try:
            check(folder)
        finally:
            if "storage.postgres" in sys.modules:
                sys.modules["storage.postgres"].engine.dispose()
