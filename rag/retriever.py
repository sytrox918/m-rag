import re
from itertools import zip_longest

from langchain_core.documents import Document
from langchain_core.retrievers import BaseRetriever
from sqlalchemy import select

from rag.planning import subqueries
from retrieval.dense import dense_retriever
from retrieval.sparse import sparse_retriever
from retrieval.fusion import rrf
from storage.postgres import ContentUnitModel, SessionLocal


class HybridRetriever(BaseRetriever):
    top_k: int = 4
    document_id: str | None = None

    def _location(self, query):
        location = re.search(r"\b(page|slide)\s*#?\s*(\d{1,6})\b", query, re.I)
        timestamp = re.search(r"\b(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)\b", query)
        if location:
            column = ContentUnitModel.page if location[1].lower() == "page" else ContentUnitModel.slide
            stmt = select(ContentUnitModel).where(column == int(location[2]))
        elif timestamp:
            seconds = int(timestamp[1] or 0) * 3600 + int(timestamp[2]) * 60 + int(timestamp[3])
            stmt = select(ContentUnitModel).where(ContentUnitModel.start_time <= seconds,
                                                  ContentUnitModel.end_time > seconds)
        else:
            return None
        if self.document_id:
            stmt = stmt.where(ContentUnitModel.document_id == self.document_id)
        with SessionLocal() as db:
            return [{"unit": u} for u in db.scalars(stmt.limit(self.top_k * 3))]

    def _ranked(self, query):
        fused = self._location(query)
        if fused is None:
            dense = dense_retriever.retrieve(query, top_k=self.top_k * 3, document_id=self.document_id)
            sparse = sparse_retriever.retrieve(query, top_k=self.top_k * 3, document_id=self.document_id)
            fused = rrf.fuse(dense, sparse, top_n=self.top_k * 2)
        if not fused:
            return []
        if len(fused) == 1:
            ranked = [{"index": 0, "score": None}]
        else:
            from services.reranker_service import reranker_service
            passages = [item["unit"].searchable_text or "" for item in fused]
            ranked = reranker_service.rerank(query, passages, top_k=self.top_k)

        return [(fused[r["index"]]["unit"], r["score"]) for r in ranked]

    def _get_relevant_documents(self, query, *, run_manager):
        # Interleave both sides so one comparison target cannot consume the budget.
        groups = [self._ranked(part) for part in subqueries(query)]
        selected = {}
        for items in zip_longest(*groups):
            for item in items:
                if item:
                    selected.setdefault(item[0].id, item)
        docs = []
        for rank, (unit, score) in enumerate(list(selected.values())[:self.top_k], 1):
            # Generated graph labels can retrieve a passage but cannot serve as evidence.
            evidence = "\n".join(x for x in (unit.title, unit.text, unit.ocr_text,
                                               unit.visual_description) if x)[:900]
            metadata = {key: getattr(unit, key) for key in (
                "source_type", "document_name", "document_id", "page", "slide", "start_time",
                "end_time", "bbox", "asset_ids", "topics", "concepts", "prerequisites")}
            metadata.update(evidence_id=f"evidence_{rank}", content_unit_id=unit.id,
                            score=score, page_content=evidence)
            docs.append(Document(page_content=evidence, metadata=metadata))
        return docs
