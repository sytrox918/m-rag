"""Add topics after fast ingestion without rerunning OCR, parsing or transcription."""
from sqlalchemy import select, func

from config.settings import settings
from ingestion.common.content_units import ContentUnit
from services.embedding_service import embedding_service
from services.metadata_service import metadata_service
from services.vlm_service import vlm_service
from storage.postgres import SessionLocal, ContentUnitModel as Unit, AssetModel, LocalEmbedding


def index_missing_figures(doc_id, progress):
    from ingestion.pdf.figures import figure_batches
    from services.previews import original
    from services.ingestion_service import ingestion_service
    from storage.postgres import DocumentModel
    from storage.vector_store import vector_store
    import pymupdf

    with SessionLocal() as db:
        document = db.get(DocumentModel, doc_id)
        if not document or document.source_type != "pdf":
            return
        name = document.name
    source = original(doc_id)
    if source:
        with pymupdf.open(source) as pdf:
            for page in pdf:
                progress(stage="Indexing PDF figures", total=len(pdf), completed=page.number)
                for figure in figure_batches(page, doc_id, name):
                    key = figure.units[0].id
                    with SessionLocal() as db:
                        if db.get(Unit, key):
                            continue
                    ingestion_service.enrich(figure, False)
                    with SessionLocal.begin() as db:
                        if not db.get(Unit, key):
                            vector_store.append_batch(db, doc_id, figure)


def enhance(doc_id, progress):
    index_missing_figures(doc_id, progress)
    with SessionLocal() as db:
        total = db.scalar(select(func.count()).select_from(Unit).where(Unit.document_id == doc_id))
    last_id = ""
    completed = 0
    while True:
        with SessionLocal() as db:
            rows = list(db.scalars(select(Unit).where(Unit.document_id == doc_id, Unit.id > last_id)
                                   .order_by(Unit.id).limit(16)))
        if not rows:
            break
        for row in rows:
            last_id = row.id
            progress(stage="Adding topics", total=total, completed=completed)
            info = dict(row.metadata_json or {})
            if not info.get("enriched"):
                unit = ContentUnit(id=row.id, document_id=doc_id, source_type=row.source_type,
                                   document_name=row.document_name, title=row.title, text=row.text,
                                   visual_description=row.visual_description, ocr_text=row.ocr_text)
                if row.asset_ids and (not row.visual_description or info.get("warnings")):
                    with SessionLocal() as db:
                        paths = list(db.scalars(select(AssetModel.file_path)
                                                .where(AssetModel.id.in_(row.asset_ids))))
                    unit.visual_description = "\n".join(vlm_service.describe_image(p) for p in paths)
                unit.searchable_text = unit.build_searchable_text()
                metadata_service.enrich_units([unit])
                text = unit.build_searchable_text()
                vector = embedding_service.embed_text(text)
                with SessionLocal.begin() as db:
                    record = db.get(Unit, row.id)
                    record.topics, record.concepts = unit.topics, unit.concepts
                    record.prerequisites = unit.prerequisites
                    record.visual_description = unit.visual_description
                    record.searchable_text = text
                    info.pop("warnings", None)
                    record.metadata_json = {**info, "enriched": True}
                    db.merge(LocalEmbedding(unit_id=row.id, model=settings.EMBEDDING_MODEL, vector=vector))
            completed += 1
    return dict(completed=completed, total=total, detailed=True, enhance=False, warnings=0, last_warning="")
