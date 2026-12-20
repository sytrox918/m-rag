from pathlib import Path
from sqlalchemy import event, Column, String, Integer, Float, Text, JSON, DateTime, ForeignKey, Index
from sqlalchemy import text as sql_text
from sqlalchemy.orm import declarative_base, sessionmaker
from sqlalchemy import create_engine
from sqlalchemy.sql import func
from pgvector.sqlalchemy import Vector
from config.settings import settings

Base = declarative_base()

class StudyPlan(Base):
    __tablename__ = "study_plan"
    id = Column(Integer, primary_key=True)
    revision = Column(Integer, nullable=False)
    data = Column(JSON, nullable=False)


class StudySession(Base):
    __tablename__ = "study_sessions"
    id = Column(String, primary_key=True)
    revision = Column(Integer, nullable=False)
    data = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class DocumentModel(Base):
    __tablename__ = 'documents'
    
    id = Column(String, primary_key=True)
    name = Column(String, nullable=False)
    source_type = Column(String, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class ContentUnitModel(Base):
    __tablename__ = 'content_units'
    
    id = Column(String, primary_key=True)
    document_id = Column(String, ForeignKey('documents.id'), nullable=False)
    document_name = Column(String, nullable=False)
    source_type = Column(String, nullable=False)
    
    title = Column(Text, nullable=True)
    text = Column(Text, nullable=True)
    searchable_text = Column(Text, nullable=True)
    ocr_text = Column(Text, nullable=True)
    visual_description = Column(Text, nullable=True)
    
    extraction_methods = Column(JSON, nullable=True)
    extraction_confidence = Column(JSON, nullable=True)
    parent_unit_id = Column(String, nullable=True)
    metadata_json = Column(JSON, nullable=True)
    
    equations = Column(JSON, nullable=True)
    tables = Column(JSON, nullable=True)
    topics = Column(JSON, nullable=True)
    concepts = Column(JSON, nullable=True)
    prerequisites = Column(JSON, nullable=True)
    
    page = Column(Integer, nullable=True)
    slide = Column(Integer, nullable=True)
    start_time = Column(Float, nullable=True)
    end_time = Column(Float, nullable=True)
    bbox = Column(JSON, nullable=True)
    asset_ids = Column(JSON, nullable=True)
    
    embedding = Column(Vector(1024), nullable=True)
    
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    
    __table_args__ = (
        Index('idx_content_units_embedding', 'embedding', postgresql_using='hnsw',
              postgresql_with={'m': 16, 'ef_construction': 64},
              postgresql_ops={'embedding': 'vector_cosine_ops'}).ddl_if(dialect='postgresql'),
        Index('idx_content_units_searchable_text', sql_text("to_tsvector('english', coalesce(searchable_text, ''))"), postgresql_using='gin').ddl_if(dialect='postgresql'),
    )

class AssetModel(Base):
    __tablename__ = 'assets'
    
    id = Column(String, primary_key=True)
    document_id = Column(String, ForeignKey('documents.id'), nullable=False)
    file_path = Column(String, nullable=False)
    asset_type = Column(String, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class LocalEmbedding(Base):
    __tablename__ = "local_embeddings"
    unit_id = Column(String, ForeignKey("content_units.id", ondelete="CASCADE"), primary_key=True)
    model = Column(String, nullable=False)
    vector = Column(Vector(384), nullable=False)
    __table_args__ = (Index("local_embedding_hnsw", "vector", postgresql_using="hnsw",
                            postgresql_ops={"vector": "vector_cosine_ops"}).ddl_if(dialect="postgresql"),)


Path(settings.DATA_DIR).mkdir(parents=True, exist_ok=True)
engine = create_engine(settings.database_url, pool_pre_ping=True)
if engine.dialect.name == "sqlite":
    @event.listens_for(engine, "connect")
    def configure_sqlite(connection, _):
        connection.execute("PRAGMA busy_timeout=30000")
        connection.execute("PRAGMA foreign_keys=ON")


from functools import lru_cache
from services import workspaces


@lru_cache(maxsize=128)
def workspace_engine(folder):
    scoped = create_engine("sqlite:///" + folder.resolve().as_posix() + "/library.db", pool_pre_ping=True)
    def configure(connection, _):
        connection.execute("PRAGMA busy_timeout=30000")
        connection.execute("PRAGMA foreign_keys=ON")
    event.listen(scoped, "connect", configure)
    return scoped


def current_engine():
    return workspace_engine(workspaces.data_dir()) if workspaces.active.get() else engine


def initialize():
    engine = current_engine()
    with engine.begin() as conn:
        if engine.dialect.name == "sqlite":
            conn.exec_driver_sql("PRAGMA journal_mode=WAL")
        else:
            conn.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS vector")
        Base.metadata.create_all(conn)
        if engine.dialect.name == "sqlite":
            conn.exec_driver_sql("CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5(id UNINDEXED, body)")
            conn.exec_driver_sql("""CREATE TRIGGER IF NOT EXISTS index_passage AFTER INSERT ON content_units
                BEGIN INSERT INTO passages(id, body) VALUES (new.id, new.searchable_text); END""")
            conn.exec_driver_sql("""CREATE TRIGGER IF NOT EXISTS update_passage AFTER UPDATE OF searchable_text
                ON content_units BEGIN UPDATE passages SET body=new.searchable_text WHERE id=new.id; END""")
            conn.exec_driver_sql("""CREATE TRIGGER IF NOT EXISTS delete_passage AFTER DELETE ON content_units
                BEGIN DELETE FROM passages WHERE id=old.id; END""")


class SessionFactory:
    def __call__(self):
        return sessionmaker(autoflush=False, bind=current_engine())()

    def begin(self):
        return sessionmaker(autoflush=False, bind=current_engine()).begin()


SessionLocal = SessionFactory()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
