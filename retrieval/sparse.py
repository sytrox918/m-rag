import re
from sqlalchemy import select, text
from storage.postgres import SessionLocal, ContentUnitModel


class SparseRetriever:
    def retrieve(self, query, top_k=20, document_id=None):
        tokens = re.findall(r"\w+", query)[:32]
        if not tokens:
            return []
        with SessionLocal() as db:
            if db.bind.dialect.name == "sqlite":
                stmt = """SELECT p.id, -bm25(passages) AS score FROM passages p
                          JOIN content_units u ON p.id=u.id WHERE passages MATCH :query"""
                query = " OR ".join(f'"{token}"' for token in tokens)
            else:
                stmt = """SELECT u.id, ts_rank_cd(to_tsvector('english', coalesce(searchable_text,'')),
                          websearch_to_tsquery('english', :query)) AS score FROM content_units u
                          WHERE to_tsvector('english', coalesce(searchable_text,''))
                          @@ websearch_to_tsquery('english', :query)"""
            if document_id:
                stmt += " AND u.document_id=:document_id"
            stmt += " ORDER BY score DESC LIMIT :limit"
            rows = db.execute(text(stmt), dict(query=query, limit=top_k, document_id=document_id)).all()
            units = {u.id: u for u in db.scalars(select(ContentUnitModel).where(
                ContentUnitModel.id.in_([row.id for row in rows])))}
            return [{"unit": units[row.id], "score": row.score} for row in rows if row.id in units]


sparse_retriever = SparseRetriever()
