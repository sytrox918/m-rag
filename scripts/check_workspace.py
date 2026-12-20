"""Exercise the UI, visual QA, citations and metadata in a disposable library."""
import base64
import io
import os
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

import pymupdf
from streamlit.testing.v1 import AppTest
from benchmark_ollama import chart

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def check(root):
    os.environ.update(DATA_DIR=str(root), ASSETS_DIR=str(root / "assets"), DATABASE_BACKEND="sqlite")
    from services.jobs import jobs
    from storage.postgres import initialize
    from services.answer_service import answer_service
    from services.library_service import passages
    from services.embedding_service import embedding_service
    initialize()
    with pymupdf.open() as pdf:
        page = pdf.new_page(width=480, height=340)
        page.insert_image((0, 0, 480, 300), stream=base64.b64decode(chart()))
        page.insert_text((15, 325), "The chart compares the number of completed exercises for three groups.")
        data = pdf.tobytes()
    key = jobs.submit("pdf", "Exercises.pdf", io.BytesIO(data), detailed=False)["id"]
    # The large-file test covers real embeddings. Exercise precise page lookup here.
    with patch.object(embedding_service, "embed_batch", return_value=[[0.] * 384]):
        jobs.run_one()
        assert jobs.get(key)["status"] == "ready", jobs.get(key)
        jobs.control(key, "enhance")
        jobs.run_one()
        assert jobs.get(key)["status"] == "ready", jobs.get(key)
        count, units = passages(key, "exercises")
        print("Matching passages:", count, units[0].topics, flush=True)
        assert count == 1 and units[0].topics
    from services.previews import original, pdf_page
    assert pdf_page(original(key), 1).startswith(bytes([255, 216]))
    result = answer_service.answer_question("Which group has the highest count in the chart on page 1 "
                                            "and what is the count?", document_id=key)
    print("Visual answer:", result["answer"], result["claims"], flush=True)
    assert "28" in result["answer"] and "B" in result["answer"] and result["claims"]
    answer = answer_service.answer_question("On page 1, what is the capital of Italy?", document_id=key)
    assert answer["grounding"] == "INSUFFICIENT", answer
    with patch.object(jobs, "start"):
        app = AppTest.from_file(str(ROOT / "app.py"), default_timeout=30).run()
        for section in ["Library", "Reader", "Tutor", "Learning paths"]:
            app.radio[0].set_value(section).run()
            assert not app.exception, app.exception
            if section == "Reader":
                app.text_input[0].set_value("exercises").run()
                assert not app.exception
                assert app.toggle, "Expected a PDF source preview"
                app.toggle[0].set_value(True).run()
            if section == "Tutor":
                with patch.object(answer_service, "answer_question", return_value=result):
                    app.chat_input[0].set_value("What is the highest count?").run()
                assert app.chat_message and app.expander, "Expected an answer and its citation"
            if section == "Learning paths":
                app.text_input[0].set_value(units[0].topics[0]).run()
            assert not app.exception, app.exception
            print("Rendered:", section, flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        try:
            check(Path(directory))
        finally:
            if "storage.postgres" in sys.modules:
                sys.modules["storage.postgres"].engine.dispose()
