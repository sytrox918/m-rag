"""Exercise file staging, parsing, image resizing and database writes above 200 MiB.

Synthetic uncompressed images stress input size. Inference is stubbed here.
Use stress_local.py and check_workspace.py for local inference checks.
"""
import io
import os
import sys
import tempfile
import time
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import psutil
import pymupdf
from PIL import Image
from pptx import Presentation
from pptx.util import Inches

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
N = 24


def png(index, size):
    image = Image.new("RGB", (size, size), (index * 8, 70, 90))
    data = io.BytesIO()
    image.save(data, "PNG", compress_level=0)
    return data.getvalue()


def generate(root):
    deck = Presentation()
    for index in range(N):
        slide = deck.slides.add_slide(deck.slide_layouts[0])
        slide.shapes.title.text = f"Demonstration image number {index + 1}"
        slide.shapes.add_picture(io.BytesIO(png(index, 32)), 0, 0, Inches(5), Inches(5))
    small = io.BytesIO()
    deck.save(small)
    with ZipFile(small) as source, ZipFile(root / "images.pptx", "w") as target:
        for name in source.namelist():
            if name.startswith("ppt/media/image"):
                data = png(int(Path(name).stem[5:]) - 1, 1800)
            else:
                data = source.read(name)
            target.writestr(name, data)
    pdf = root / "images.pdf"
    for index in range(N):
        with (pymupdf.open(pdf) if index else pymupdf.open()) as doc:
            page = doc.new_page()
            page.insert_text((36, 50), f"Demonstration image number {index + 1}")
            page.insert_image((36, 120, 536, 620), stream=png(index, 1800))
            if index:
                doc.saveIncr()
            else:
                doc.save(pdf)


def check(root):
    os.environ.update(DATA_DIR=str(root), ASSETS_DIR=str(root / "assets"), DATABASE_BACKEND="sqlite")
    from services.jobs import jobs
    from storage.postgres import initialize, SessionLocal, AssetModel
    initialize()
    generate(root)
    for kind in ("pdf", "pptx"):
        path = root / ("images." + kind)
        size = path.stat().st_size / 2**20
        assert size >= 200, size
        start = time.monotonic()
        with path.open("rb") as stream:
            job = jobs.submit(kind, path.name, stream, detailed=False)
        with patch("services.vlm_service.vlm_service.describe_image", return_value="color swatch"), patch(
                "services.embedding_service.embedding_service.embed_batch",
                side_effect=lambda texts: [[0.] * 384 for _ in texts]):
            jobs.run_one()
        result = jobs.get(job["id"])
        assert result["status"] == "ready" and result["completed"] == N, result
        with SessionLocal() as db:
            assert db.query(AssetModel).filter_by(document_id=job["id"]).count() == N
        memory = psutil.Process().memory_info()
        print(f"{kind}: {size:.1f} MiB, {N} images, {time.monotonic() - start:.1f}s, "
              f"process peak {getattr(memory, 'peak_wset', memory.rss) / 2**20:.0f} MiB", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        try:
            check(Path(directory))
        finally:
            if "storage.postgres" in sys.modules:
                sys.modules["storage.postgres"].engine.dispose()
