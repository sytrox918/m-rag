"""Generate study files on demand, using only the columns required for each export."""
from html import escape
from itertools import groupby
from io import StringIO

from sqlalchemy import select
from storage.postgres import ContentUnitModel as Unit, SessionLocal


def timecode(value):
    milliseconds = round(value * 1000)
    seconds, ms = divmod(milliseconds, 1000)
    minutes, sec = divmod(seconds, 60)
    hours, minute = divmod(minutes, 60)
    return f"{hours:02}:{minute:02}:{sec:02}.{ms:03}"


def transcript(doc_id):
    output = StringIO()
    output.write("WEBVTT\n\n")
    stmt = select(Unit.start_time, Unit.end_time, Unit.text).where(
        Unit.document_id == doc_id, Unit.start_time.is_not(None), Unit.end_time.is_not(None)
    ).order_by(Unit.start_time, Unit.metadata_json["position"].as_integer())
    with SessionLocal() as db:
        rows = db.execute(stmt.execution_options(yield_per=64))
        for (start, end), items in groupby(rows, lambda r: (r.start_time, r.end_time)):
            words = " ".join(" ".join((item.text or "").split()) for item in items).strip()
            if words and end > start:
                output.write(f"{timecode(start)} --> {timecode(end)}\n{escape(words)}\n\n")
    return output.getvalue()


def text_export(doc_id):
    stmt = select(Unit.page, Unit.slide, Unit.text, Unit.visual_description).where(
        Unit.document_id == doc_id
    ).order_by(Unit.page, Unit.slide, Unit.metadata_json["position"].as_integer())
    output = StringIO()
    with SessionLocal() as db:
        rows = db.execute(stmt.execution_options(yield_per=64))
        for (page, slide), items in groupby(rows, lambda r: (r.page, r.slide)):
            output.write(f"## Page {page}\n\n" if page else f"## Slide {slide}\n\n")
            readings = set()
            for item in items:
                if item.text:
                    output.write(item.text + "\n\n")
                if item.visual_description:
                    readings.add(item.visual_description)
            for reading in sorted(readings):
                output.write(f"**Generated image description**\n\n{reading}\n\n")
    return output.getvalue()


def notes(messages):
    output = StringIO()
    for message in messages:
        output.write(f"## {message['role'].title()}\n\n{message['content']}\n\n")
        result = message.get("result")
        if not result:
            continue
        used = {eid for claim in result["claims"] for eid in claim["evidence_ids"]}
        for item in result["evidence"]:
            if item["evidence_id"] not in used:
                continue
            if item.get("page"):
                label = f"p. {item['page']}"
            elif item.get("slide"):
                label = f"slide {item['slide']}"
            else:
                label = timecode(item["start_time"])
            output.write(f"- {item['document_name']} ({label})\n")
        output.write("\n")
    return output.getvalue()
