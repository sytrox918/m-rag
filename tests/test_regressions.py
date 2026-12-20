import sys
import unittest
from unittest.mock import MagicMock, patch

from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.schema import CreateTable

from ingestion.common.content_units import ContentUnit, ParsedDocument, ParsedAsset
from storage.postgres import Base, DocumentModel, ContentUnitModel, AssetModel
from storage.vector_store import vector_store


class RegressionTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", poolclass=StaticPool,
                               connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        with engine.begin() as conn:
            conn.exec_driver_sql("PRAGMA foreign_keys=ON")
            for table in Base.metadata.sorted_tables:
                conn.execute(CreateTable(table))
        self.session = sessionmaker(bind=engine)
        self.enterContext(patch("storage.vector_store.SessionLocal", self.session))

    def test_rollback(self):
        unit = ContentUnit(id="u", document_id="d", document_name="a.pdf", source_type="pdf")
        asset = ParsedAsset(id="a", file_path="a.png", asset_type="pdf_page")
        with self.assertRaises(IntegrityError):
            vector_store.save_document(ParsedDocument(units=[unit, unit], assets=[asset]))
        with self.session() as db:
            for model in (DocumentModel, AssetModel, ContentUnitModel):
                self.assertEqual(db.query(model).count(), 0)

    def test_grounding_logits(self):
        import torch
        with patch.dict(sys.modules, {"sentence_transformers": MagicMock()}):
            from services.reranker_service import RerankerService
            service = RerankerService()
            service.model.predict.side_effect = lambda pairs, activation_fn, **kwargs: activation_fn(torch.tensor([-2., 0., 2.]))
            ranked = service.rerank("query", ["a", "b", "c"])
            self.assertEqual([r["score"] for r in ranked], [2., 0., -2.])

    def test_later_batch_failure_rolls_back_first_batch_and_parent(self):
        from storage.postgres import LocalEmbedding
        unit = ContentUnit(id="one", document_id="doc", document_name="book.pdf",
                           source_type="pdf", embedding=[0.0] * 384)
        first = ParsedDocument(units=[unit])
        second = ParsedDocument(units=[unit.model_copy(update={"document_id": "other"})])
        with self.assertRaisesRegex(ValueError, "Mixed documents"):
            vector_store.save_batches(iter([first, second]))
        with self.session() as db:
            for model in (DocumentModel, ContentUnitModel, LocalEmbedding):
                self.assertEqual(db.query(model).count(), 0)
