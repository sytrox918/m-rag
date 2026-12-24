from config.settings import settings
from storage.postgres import LocalEmbedding, SessionLocal, DocumentModel, AssetModel, ContentUnitModel
from ingestion.common.content_units import ParsedDocument


class VectorStore:
    def save_document(self, parsed: ParsedDocument):
        self.save_batches(iter([parsed]))

    def save_batches(self, batches):
        from itertools import chain
        parsed = next(batches, None)
        if not parsed or not parsed.units:
            return
        first = parsed.units[0]
        with SessionLocal.begin() as db:
            db.add(DocumentModel(id=first.document_id, name=first.document_name, source_type=first.source_type))
            db.flush()  # Insert the parent before either set of foreign keys.
            for batch in chain([parsed], batches):
                self.append_batch(db, first.document_id, batch)

    def append_batch(self, db, document_id, batch):
        for asset in batch.assets:
            db.add(AssetModel(document_id=document_id, **asset.model_dump()))
        for unit in batch.units:
            if unit.document_id != document_id:
                raise ValueError("Mixed documents in one transaction")
            fields = unit.model_dump(exclude={"metadata", "embedding"})
            db.add(ContentUnitModel(**fields, metadata_json=unit.metadata))
        db.flush()
        for unit in batch.units:
            if unit.embedding is not None:
                db.add(LocalEmbedding(unit_id=unit.id, model=settings.EMBEDDING_MODEL,
                                      vector=unit.embedding))
        db.flush()


vector_store = VectorStore()
