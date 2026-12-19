from sqlalchemy import select
from storage.postgres import get_db, ContentUnitModel
from services.embedding_service import embedding_service
from typing import List, Dict, Any

class DenseRetriever:
    def retrieve(self, query: str, top_k: int = 20) -> List[Dict[str, Any]]:
        query_embedding = embedding_service.embed_text(query)
        db = next(get_db())
        try:
            cosine_dist = ContentUnitModel.embedding.cosine_distance(query_embedding)
            stmt = select(
                ContentUnitModel,
                (1 - cosine_dist).label("similarity")
            ).order_by(cosine_dist).limit(top_k)
            
            rows = db.execute(stmt).all()
            
            output = [{
                "unit": row[0],
                "score": float(row[1]) if row[1] is not None else 0.0
            } for row in rows]
            
            db.expunge_all()
            return output
        finally:
            db.close()

dense_retriever = DenseRetriever()

