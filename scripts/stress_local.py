"""Synthetic, isolated end-to-end import check. Requires cached models and Ollama."""
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import imageio_ffmpeg
import pymupdf
from pptx import Presentation
from sqlalchemy import select, func

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def fixtures(root):
    with pymupdf.open() as pdf:
        for i in range(1000):
            pdf.new_page().insert_text((50, 70), f"Chapter {i+1}. The sample reached 73 degrees Celsius in trial K.")
        pdf.save(root / "book.pdf")
    deck = Presentation()
    for i in range(400):
        slide = deck.slides.add_slide(deck.slide_layouts[0])
        slide.shapes.title.text = f"Optics lesson {i+1}: Refraction of light"
    deck.save(root / "lessons.pptx")
    # Two alternating frames test timeline alignment and image cache hits.
    for i, label in enumerate(("Wave optics", "Geometric optics")):
        with pymupdf.open() as image:
            page = image.new_page(width=640, height=360)
            page.draw_rect((0, 0, 640, 360), fill=(1, 1, 1) if i else (.65, .65, .65))
            page.insert_text((60, 180), label, fontsize=42)
            page.get_pixmap().save(str(root / f"frame{i}.png"))
    audio = (["-stream_loop", "-1", "-i", sys.argv[1]] if len(sys.argv) > 1
             else ["-f", "lavfi", "-i", "sine=frequency=600:duration=2", "-af", "apad=whole_dur=3600"])
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-stream_loop", "-1",
                    "-framerate", "1/60", "-i", str(root / "frame%d.png"), *audio,
                    "-t", "3600", "-r", "1", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-threads", "2", "-g", "10", "-c:a", "aac",
                    str(root / "hour.mp4")], check=True)


def main(root):
    os.environ.update(DATA_DIR=str(root), ASSETS_DIR=str(root / "assets"), DATABASE_BACKEND="sqlite")
    from services.jobs import jobs
    from storage.postgres import initialize, SessionLocal, ContentUnitModel, LocalEmbedding
    initialize()
    fixtures(root)
    for kind, name, expected in [("video", "hour.mp4", 60), ("pdf", "book.pdf", 1000),
                                 ("pptx", "lessons.pptx", 400)]:
        start = time.monotonic()
        with (root / name).open("rb") as stream:
            key = jobs.submit(kind, name, stream, detailed=False)["id"]
        jobs.run_one()
        job = jobs.get(key)
        print(name, job, round(time.monotonic() - start, 2), flush=True)
        assert job["status"] == "ready" and job["completed"] == expected
        with SessionLocal() as db:
            count = db.scalar(select(func.count()).select_from(LocalEmbedding).join(ContentUnitModel)
                              .where(ContentUnitModel.document_id == key))
            assert count == job["units"] and count >= expected
            if kind == "video" and len(sys.argv) > 1:
                first = db.scalar(select(ContentUnitModel).where(ContentUnitModel.document_id == key)
                                  .order_by(ContentUnitModel.start_time))
                print("First transcript:", first.text, flush=True)
                assert first.text and count >= 180
    from services.answer_service import answer_service
    response = answer_service.answer_question("What temperature was reached in trial K?")
    print(response["answer"], response["grounding"])
    assert "73" in response["answer"] and response["claims"]


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        try:
            main(Path(directory))
        finally:
            if "storage.postgres" in sys.modules:
                sys.modules["storage.postgres"].engine.dispose()
