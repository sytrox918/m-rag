"""On-demand, bounded source previews for the local reader."""
import json
from pathlib import Path

from services.jobs import jobs


def original(doc_id):
    try:
        jobs.get(doc_id)
    except KeyError:
        return None
    folder = jobs.root / doc_id
    source = folder / "source"
    marker = folder / "download.json"
    if marker.exists():
        path, _ = json.loads(marker.read_text(encoding="utf8"))
        source = Path(path)
    if source.is_file() and source.resolve().is_relative_to(folder.resolve()):
        return source
    return None


def pdf_page(source, number):
    import pymupdf
    with pymupdf.open(source) as pdf:
        page = pdf[number - 1]
        scale = min(2, 1400 / max(page.rect.width, page.rect.height, 1))
        return page.get_pixmap(matrix=pymupdf.Matrix(scale, scale)).tobytes("jpeg", jpg_quality=85)


def recording_clip(source, seconds):
    import av
    from ingestion.video.parser import decode
    with av.open(str(source)) as media:
        video = bool(media.streams.video)
    start = max(0, seconds - 3)
    if video:
        return "video", decode(source, start, "-t", "22", "-vf", "scale=720:-2", "-r", "24",
                               "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
                               "-threads", "2", "-c:a", "aac", "-movflags", "frag_keyframe+empty_moov",
                               "-f", "mp4")
    return "audio", decode(source, start, "-t", "22", "-vn", "-ac", "1", "-f", "mp3")
