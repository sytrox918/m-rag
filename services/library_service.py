"""Read-only library browsing and source-backed study cards without model calls."""
import re
from sqlalchemy import select, func

from retrieval.sparse import sparse_retriever
from storage.postgres import ContentUnitModel as Unit, SessionLocal, DocumentModel


def location(unit):
    if unit.page is not None:
        return f"Page {unit.page}"
    if unit.slide is not None:
        return f"Slide {unit.slide}"
    seconds = int(unit.start_time or 0)
    return f"{seconds // 60:02}:{seconds % 60:02}"


def library():
    with SessionLocal() as db:
        return dict(db.execute(select(DocumentModel.id, DocumentModel.name)
                               .order_by(DocumentModel.created_at.desc())).all())


def passages(document_id, query="", page=0, limit=12):
    if query.strip():
        results = sparse_retriever.retrieve(query, top_k=60, document_id=document_id)
        return len(results), [r["unit"] for r in results[page * limit:(page + 1) * limit]]
    with SessionLocal() as db:
        stmt = select(Unit).where(Unit.document_id == document_id)
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        stmt = stmt.order_by(Unit.page, Unit.slide, Unit.start_time, Unit.metadata_json["position"].as_integer(), Unit.id)
        return total, list(db.scalars(stmt.offset(page * limit).limit(limit)))


def study_card(unit):
    # Cloze cards are verbatim excerpts. Do not invent a solution or a distractor.
    words = re.compile(r"\b[A-Za-z][A-Za-z-]{5,}\b")
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", unit.text or ""):
        if not 35 <= len(sentence) <= 320:
            continue
        terms = sorted(words.findall(sentence), key=len, reverse=True)
        for term in [*(unit.concepts or []), *terms]:
            if term and term in sentence and len(term) < len(sentence) // 2:
                return {"prompt": sentence.replace(term, "______"), "answer": term,
                        "location": location(unit), "sentence": sentence}
    return None
