"""Fill missing MiniLM vectors for an existing library without rewriting legacy embeddings."""
import sys
from pathlib import Path

from sqlalchemy import select, or_

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from config.settings import settings
from storage.postgres import initialize, SessionLocal, ContentUnitModel as Unit, LocalEmbedding
from services.embedding_service import embedding_service


def reindex():
    initialize()
    count = 0
    while True:
        with SessionLocal() as db:
            rows = db.execute(select(Unit.id, Unit.searchable_text, Unit.text)
                              .outerjoin(LocalEmbedding, LocalEmbedding.unit_id == Unit.id)
                              .where(or_(LocalEmbedding.model.is_(None),
                                         LocalEmbedding.model != settings.EMBEDDING_MODEL))
                              .order_by(Unit.id).limit(32)).all()
        if not rows:
            return count
        vectors = embedding_service.embed_batch([row.searchable_text or row.text or "" for row in rows])
        with SessionLocal.begin() as db:
            for row, vector in zip(rows, vectors, strict=True):
                db.merge(LocalEmbedding(unit_id=row.id, model=settings.EMBEDDING_MODEL, vector=vector))
        count += len(rows)
        print(f"Reindexed {count} passages", flush=True)


if __name__ == "__main__":
    print("Updated vectors:", reindex())
