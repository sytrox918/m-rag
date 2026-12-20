import heapq
import numpy as np
from sqlalchemy import select

from config.settings import settings
from storage.postgres import SessionLocal, LocalEmbedding, ContentUnitModel
from services.embedding_service import embedding_service


class DenseRetriever:
    def retrieve(self, query, top_k=20, document_id=None):
        with SessionLocal() as db:
            stmt = select(LocalEmbedding.unit_id, LocalEmbedding.vector).where(
                LocalEmbedding.model == settings.EMBEDDING_MODEL)
            if document_id:
                stmt = stmt.join(ContentUnitModel).where(ContentUnitModel.document_id == document_id)
            if not db.execute(stmt.limit(1)).first():
                return []
            query_vector = np.asarray(embedding_service.embed_text(query), dtype=np.float32)
            if db.bind.dialect.name == "sqlite":
                rows = db.execute(stmt.execution_options(yield_per=128))
                best = heapq.nlargest(top_k, ((float(np.dot(query_vector, vector)), uid)
                                              for uid, vector in rows))
            else:
                distance = LocalEmbedding.vector.cosine_distance(query_vector)
                result = db.execute(stmt.with_only_columns(LocalEmbedding.unit_id, distance)
                                    .order_by(distance).limit(top_k))
                best = [(1 - dist, uid) for uid, dist in result]
            units = {u.id: u for u in db.scalars(select(ContentUnitModel).where(
                ContentUnitModel.id.in_([uid for _, uid in best])))}
            return [{"unit": units[uid], "score": score} for score, uid in best if uid in units]


dense_retriever = DenseRetriever()
