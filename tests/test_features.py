import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock
from types import SimpleNamespace

from fastapi.testclient import TestClient
from PIL import Image

from config.settings import settings
from services.library_service import study_card, location
from services.vlm_service import vlm_service, Description
from services.reranker_service import RerankerService
from services.ollama_service import ollama


class FeatureTests(unittest.TestCase):
    def test_shortage_preserves_rrf_order(self):
        with patch("services.reranker_service.psutil.virtual_memory",
                   return_value=SimpleNamespace(available=0)):
            service = RerankerService()
            ranked = service.rerank("test", ["one", "two", "three"], 2)
            self.assertEqual(ranked, [{"index": 0, "score": None}, {"index": 1, "score": None}])
            self.assertIsNone(service._model)

    def test_visual_cache_is_model_specific(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(settings, "DATA_DIR", directory))
        image = Path(directory) / "slide.jpg"
        Image.new("RGB", (100, 100)).save(image)
        with patch.object(ollama, "generate", return_value=Description(description="test")) as generate:
            self.assertEqual(vlm_service.describe_image(image), "test")
            self.assertEqual(vlm_service.describe_image(image), "test")
            self.assertEqual(generate.call_count, 1)
            with patch.object(settings, "OLLAMA_MODEL", "other"):
                vlm_service.describe_image(image)
            self.assertEqual(generate.call_count, 2)

    def test_cards_preserve_the_passage(self):
        sentence = "Refraction occurs when light crosses a boundary between two materials."
        unit = SimpleNamespace(text=sentence, concepts=["Refraction"], page=None, slide=None,
                               start_time=3630)
        card = study_card(unit)
        self.assertEqual(card["prompt"].replace("______", card["answer"]), sentence)
        self.assertEqual(location(unit), "60:30")

    def test_video_url_and_upload_are_separate(self):
        from api.main import app
        with patch("api.main.jobs") as jobs:
            jobs.submit.return_value = {"id": "test"}
            with TestClient(app) as client:
                url = "https://example.org/lecture"
                self.assertEqual(client.post("/api/ingest/video", json={"url": url}).status_code, 202)
                self.assertEqual(jobs.submit.call_args.kwargs["url"], url)
                response = client.post("/api/ingest/recording", files={"file": ("recording.mp4", b"ok")})
                self.assertEqual(response.status_code, 202)
                self.assertEqual(jobs.submit.call_args.args[:2], ("video", "recording.mp4"))
                self.assertEqual(client.post("/api/ingest/video", json={"url": "file:///x"}).status_code, 422)

    def test_missing_source_fails_closed(self):
        from rag.citations import citation_validator
        document = SimpleNamespace(metadata={"source_type": "video", "start_time": None,
                                              "evidence_id": "evidence_1"})
        claims = [{"text": "No timestamp", "evidence_ids": ["evidence_1", "missing"]}]
        self.assertEqual(citation_validator.validate(claims, [document]), [])

    def test_scoped_location_never_falls_back_to_another_source(self):
        from rag.retriever import HybridRetriever
        scoped = HybridRetriever(document_id="doc")
        db = MagicMock()
        db.return_value.__enter__.return_value.scalars.return_value = []
        with patch("rag.retriever.SessionLocal", db), patch("rag.retriever.dense_retriever.retrieve") as dense:
            self.assertEqual(scoped.invoke("What happens at 01:20:15?"), [])
            self.assertEqual(scoped.invoke("What is shown on slide 37?"), [])
            dense.assert_not_called()

    def test_comparison_plan_is_bounded(self):
        from rag.planning import subqueries
        self.assertEqual(subqueries("Compare pages 5 and 12"), ["page 5", "page 12"])
        self.assertEqual(subqueries("Compare light with sound."), ["light", "sound"])
        self.assertEqual(subqueries("What is reflection?"), ["What is reflection?"])

    def test_citing_missing_information_is_an_abstention(self):
        from rag.grounding import grounding_checker
        from rag.schemas import Answer
        doc = SimpleNamespace(metadata={"source_type": "pdf", "page": 1, "evidence_id": "p"})
        draft = Answer(claims=[dict(text="The name is not mentioned in the passage.", evidence_ids=["p"])])
        with patch.object(ollama, "generate") as verify:
            result = grounding_checker.verify("What is the name?", "A chart", draft, [doc])
            self.assertEqual(result, ("INSUFFICIENT", []))
            verify.assert_not_called()

    def test_slide_table_speaker_notes_and_embedded_image(self):
        import io
        from pptx import Presentation
        from pptx.util import Inches
        from ingestion.pptx.parser import PPTXParser
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(settings, "ASSETS_DIR", folder))
        deck = Presentation()
        slide = deck.slides.add_slide(deck.slide_layouts[6])
        table = slide.shapes.add_table(2, 2, Inches(1), Inches(1), Inches(2), Inches(1)).table
        table.cell(0, 0).text = "Group"
        table.cell(1, 0).text = "Finch"
        table.cell(1, 1).text = "28"
        slide.notes_slide.notes_text_frame.text = "Discuss completion rates."
        image = io.BytesIO()
        Image.new("RGB", (256, 256)).save(image, format="PNG")
        slide.shapes.add_picture(image, Inches(1), Inches(2))
        path = Path(folder) / "deck.pptx"
        deck.save(path)
        _, total, parsed = next(PPTXParser().batches(path, "deck", "deck.pptx"))
        self.assertEqual(total, 1)
        self.assertEqual(len(parsed.assets), 1)
        for phrase in ["Finch", "28", "Discuss completion rates."]:
            self.assertIn(phrase, parsed.units[0].text)

    def test_image_only_errors_can_be_retried(self):
        from ingestion.common.batches import batch
        from services.ingestion_service import ingestion_service
        from services.ollama_service import InferenceError
        parsed = batch("doc", "scan.pdf", "pdf", "", [Path("scan.jpg")], page=1)
        with patch.object(vlm_service, "describe_image", side_effect=InferenceError("offline")):
            with self.assertRaises(InferenceError):
                ingestion_service.enrich(parsed, False)

    def test_ollama_recovers_after_transport_failure(self):
        from services.ollama_service import InferenceError
        from rag.schemas import Query
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(settings, "DATA_DIR", folder))
        with patch.object(ollama, "_send", side_effect=[OSError("offline"),
                           {"response": '{"query":"valid"}'}]):
            with self.assertRaises(InferenceError):
                ollama.generate("question", Query)
            self.assertFalse(ollama.active)
            self.assertEqual(ollama.generate("question", Query, background=True).query, "valid")

    def test_ollama_requests_are_serialized(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Lock
        import time
        from rag.schemas import Query
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(settings, "DATA_DIR", folder))
        active = 0
        peak = 0
        lock = Lock()

        def request(payload):
            nonlocal active, peak
            with lock:
                active += 1
                peak = max(peak, active)
            time.sleep(.02)
            with lock:
                active -= 1
            return {"response": '{"query":"ok"}'}

        with patch.object(ollama, "_send", side_effect=request), ThreadPoolExecutor(4) as executor:
            futures = [executor.submit(ollama.generate, "question", Query, background=i % 2 == 0)
                       for i in range(6)]
            self.assertEqual([f.result(timeout=5).query for f in futures], ["ok"] * 6)
        self.assertEqual(peak, 1)

    def test_notes_include_only_cited_locations(self):
        from services.exports import notes
        result = {"claims": [{"evidence_ids": ["evidence_1"]}],
                  "evidence": [{"evidence_id": "evidence_1", "document_name": "book", "page": 9},
                               {"evidence_id": "evidence_2", "document_name": "other", "page": 7}]}
        output = notes([dict(role="assistant", content="Answer", result=result)])
        self.assertIn("book (p. 9)", output)
        self.assertNotIn("other", output)

    def test_qwen_image_has_raw_prompt_and_single_image(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(settings, "DATA_DIR", directory))
        self.enterContext(patch.object(settings, "OLLAMA_MODEL", "qwen3-vl:4b"))
        image = Path(directory) / "page.jpg"
        Image.new("RGB", (100, 100)).save(image)
        with patch.object(ollama, "_send", side_effect=[{"done_reason": "length"},
                          {"response": '{"description":"cover"}'}]) as send:
            answer = ollama.generate("test", Description, image=image)
            self.assertEqual(answer.description, "cover")
            payload = send.call_args.args[0]
            self.assertTrue(payload["raw"])
            self.assertEqual(payload["prompt"].count("[img-0]"), 1)
            self.assertEqual(len(payload["images"]), 1)
            self.assertEqual(payload["options"]["num_predict"], 1200)

    def test_malformed_output_does_not_embed_empty_placeholder(self):
        from ingestion.common.batches import batch
        from services.ingestion_service import ingestion_service
        from services.ollama_service import InvalidOutput
        parsed = batch("doc", "scan.pdf", "pdf", "", [Path("scan.jpg")], page=1)
        with patch.object(vlm_service, "describe_image", side_effect=InvalidOutput("limit")):
            warnings = ingestion_service.enrich(parsed, False)
        self.assertEqual(warnings, ["limit"])
        self.assertIsNone(parsed.units[0].embedding)
        self.assertEqual(parsed.units[0].asset_ids, ["scan"])
