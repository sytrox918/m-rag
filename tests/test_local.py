import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pymupdf
from fastapi.testclient import TestClient
from langchain_core.documents import Document
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from config.settings import settings
from services.jobs import Jobs
from services.ollama_service import ollama, InferenceError
from services.embedding_service import embedding_service
from storage.vector_store import vector_store
from storage.postgres import Base, DocumentModel, ContentUnitModel, AssetModel
from rag.chain import RAGChain, ABSTAIN
from rag.schemas import Answer, Verification, Query


class LocalTests(unittest.TestCase):
    def setUp(self):
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(settings, "DATA_DIR", root))
        self.enterContext(patch.object(settings, "ASSETS_DIR", str(Path(root) / "assets")))
        engine = create_engine("sqlite:///" + str(Path(root) / "test.db"))
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = sessionmaker(bind=engine)
        self.enterContext(patch("storage.vector_store.SessionLocal", self.db))
        self.enterContext(patch("services.jobs.SessionLocal", self.db))
        self.jobs = Jobs()
        self.embed = self.enterContext(patch.object(embedding_service, "embed_batch",
            side_effect=lambda group: [[0.0] * 384 for _ in group]))

    def test_restart_and_dedup(self):
        with pymupdf.open() as pdf:
            for i in range(3):
                pdf.new_page().insert_text((30, 60), f"Lesson {i}. Light bends at a boundary.")
            data = pdf.tobytes()
        key = self.jobs.submit("pdf", "a.pdf", io.BytesIO(data), detailed=False)["id"]
        self.assertEqual(self.jobs.submit("pdf", "b.pdf", io.BytesIO(data))["id"], key)
        self.jobs.control(key, "pause")
        self.jobs.run_one()
        self.assertEqual(self.jobs.get(key)["status"], "paused")
        self.jobs.control(key, "resume")
        self.embed.side_effect = [[[0.] * 384], RuntimeError("out of memory")]
        with self.assertLogs(level="ERROR"):
            self.jobs.run_one()
        self.assertEqual(self.jobs.get(key)["completed"], 1)
        with self.db() as db:
            self.assertIsNone(db.get(DocumentModel, key))
        self.embed.side_effect = lambda group: [[0.] * 384 for _ in group]
        restarted = Jobs()
        restarted.control(key, "resume")
        restarted.run_one()
        self.assertEqual(restarted.get(key)["status"], "ready")
        self.assertEqual(self.embed.call_count, 4)
        with self.db() as db:
            self.assertEqual(db.query(ContentUnitModel).count(), 3)
            self.assertEqual(db.query(AssetModel).count(), 0)

    def test_upload_and_enrichment(self):
        from pptx import Presentation
        from api.main import app
        from services.metadata_service import metadata_service
        self.enterContext(patch("api.main.jobs", self.jobs))
        self.enterContext(patch.object(self.jobs, "start"))
        with pymupdf.open() as pdf:
            pdf.new_page().insert_text((30, 50), "lesson")
            pdf_bytes = pdf.tobytes()
        slides = Presentation()
        slides.slides.add_slide(slides.slide_layouts[0]).shapes.title.text = "lesson"
        ppt = io.BytesIO()
        slides.save(ppt)
        inputs = []

        def enrich(units):
            inputs.append(units[0].searchable_text)
            units[0].topics = ["science"]

        self.enterContext(patch.object(metadata_service, "enrich_units", side_effect=enrich))
        self.enterContext(patch("services.vlm_service.vlm_service.describe_image", return_value="chart"))
        with TestClient(app) as client:
            for kind, data in [("pdf", pdf_bytes), ("pptx", ppt.getvalue())]:
                response = client.post("/api/ingest/" + kind, files={"file": ("folder/lesson." + kind, data)})
                self.assertEqual(response.status_code, 202)
                self.jobs.run_one()
                job = client.get("/api/jobs/" + response.json()["id"]).json()
                self.assertEqual(job["status"], "ready", job)
        self.assertEqual(inputs, ["lesson | [Visual: chart]", "lesson"])
        for call, initial in zip(self.embed.call_args_list, inputs, strict=True):
            self.assertEqual(call.args[0], [initial + " | Topics: science"])
        with self.db() as db:
            names = {"lesson.pdf", "lesson.pptx"}
            self.assertEqual(set(db.scalars(select(DocumentModel.name))), names)
            self.assertEqual(set(db.scalars(select(ContentUnitModel.document_name))), names)
            self.assertEqual(db.query(AssetModel).count(), 1)

    def test_incomplete_output_retries(self):
        with patch.object(ollama, "_send", side_effect=[{"done_reason": "length"},
                          {"response": '{"query":"ready"}'}]) as send:
            self.assertEqual(ollama.generate("test", Query).query, "ready")
            self.assertEqual(send.call_count, 2)
        with patch.object(ollama, "_send", return_value={"response": ""}) as send:
            with self.assertRaises(InferenceError):
                ollama.generate("test", Query)
            self.assertEqual(send.call_count, 2)

    def test_only_verified_claims_reach_user(self):
        doc = Document(page_content="The water is cold.", metadata={
            "evidence_id": "evidence_1", "source_type": "pdf", "page": 1})
        draft = Answer(claims=[dict(text=t, evidence_ids=[eid]) for t, eid in [
            ("It is cold.", "evidence_1"), ("It is blue.", "evidence_1"), ("Other", "bad")]])
        with patch("rag.chain.HybridRetriever.invoke", return_value=[doc]), patch.object(
            ollama, "generate", side_effect=[draft, Verification(coverage="FULL", supported=[1])]):
            response = RAGChain().process("Is the water cold and blue?")
        self.assertEqual(response["grounding"], "PARTIAL")
        self.assertNotIn("blue", response["answer"])
        self.assertNotIn("Other", response["answer"])
        with patch("rag.chain.HybridRetriever.invoke", return_value=[]):
            self.assertEqual(RAGChain().process("test")["answer"], ABSTAIN)

    def test_enrich_existing_index_without_duplicate_document(self):
        with pymupdf.open() as pdf:
            pdf.new_page().insert_text((30, 60), "Refraction is a change of direction at a boundary.")
            data = pdf.tobytes()
        key = self.jobs.submit("pdf", "lesson.pdf", io.BytesIO(data), detailed=False)["id"]
        self.jobs.run_one()
        self.jobs.control(key, "enhance")
        with patch("services.enhancement.SessionLocal", self.db), patch(
                "services.enhancement.metadata_service.enrich_units",
                side_effect=lambda group: setattr(group[0], "topics", ["Optics"])):
            self.jobs.run_one()
        result = self.jobs.get(key)
        self.assertEqual(result["status"], "ready", result)
        with self.db() as db:
            self.assertEqual(db.query(DocumentModel).count(), 1)
            unit = db.query(ContentUnitModel).one()
            self.assertIn("Topics: Optics", unit.searchable_text)
            self.assertTrue(unit.metadata_json["enriched"])

    def test_timecoded_export_orders_and_escapes(self):
        from services.exports import transcript, timecode
        from ingestion.common.batches import batch
        parsed = batch("v", "talk", "video", "Light < water & air", [], start_time=3599, end_time=3600)
        vector_store.save_document(parsed)
        with patch("services.exports.SessionLocal", self.db):
            output = transcript("v")
        self.assertEqual(timecode(3600.05), "01:00:00.050")
        self.assertIn("00:59:59.000 --> 01:00:00.000", output)
        self.assertIn("Light &lt; water &amp; air", output)

    def test_graph_is_attributed_and_offline(self):
        from services.graph_service import graph_service
        from ingestion.common.batches import batch
        parsed = batch("doc", "course.pdf", "pdf", "lesson", [], page=12)
        unit = parsed.units[0]
        unit.topics = ["Geometric Optics"]
        unit.prerequisites = ["Light", "  LIGHT "]
        vector_store.save_document(parsed)
        with patch("services.graph_service.SessionLocal", self.db):
            graph = graph_service.build_graph()
        result = graph_service.get_learning_path("optics", graph)
        self.assertEqual([s["concept"] for s in result["path"]], ["light", "geometric optics"])
        self.assertEqual(result["path"][1]["dependencies"][0]["evidence"]["page"], 12)
        html = graph_service.generate_visual_graph("optics", graph)
        self.assertNotIn("cdn.jsdelivr.net/npm/bootstrap", html)

    def test_youtube_variants_share_one_job(self):
        variants = ["https://www.youtube.com/watch?v=FE-hM1kRK4Y&t=15",
                    "https://youtu.be/FE-hM1kRK4Y?si=123", "https://youtube.com/embed/FE-hM1kRK4Y"]
        keys = {self.jobs.submit("video", "video", url=url)["id"] for url in variants}
        self.assertEqual(len(keys), 1)
        self.assertEqual(len(self.jobs.list()), 1)

    def test_split_download_uses_merged_file(self):
        from ingestion.video.parser import download
        import yt_dlp
        from unittest.mock import MagicMock
        media = MagicMock()
        media.streams.video = [object()]
        media.streams.audio = [object()]
        with patch.object(yt_dlp, "YoutubeDL") as ydl, patch("ingestion.video.parser.av.open") as opened:
            opened.return_value.__enter__.return_value = media
            client = ydl.return_value.__enter__.return_value
            client.extract_info.return_value = {"filepath": "recording.webm", "title": "lecture"}
            with patch("ingestion.video.parser.shutil.which", return_value="node.exe"):
                self.assertEqual(download("https://youtu.be/FE-hM1kRK4Y", self.jobs.root),
                                 ("recording.webm", "lecture"))
            options = ydl.call_args.args[0]
            self.assertIn("+ba", options["format"])
            self.assertIn("node", options["js_runtimes"])
            opened.assert_called_once_with("recording.webm")
            client.prepare_filename.assert_not_called()

    def test_vision_output_limit_preserves_source_and_later_pages(self):
        from services.vlm_service import vlm_service
        from services.ollama_service import InvalidOutput
        with pymupdf.open() as pdf:
            pdf.new_page().insert_text((30, 50), "cover")
            pdf.new_page().insert_text((30, 50), "The prism separates white light into many colors.")
            data = pdf.tobytes()
        key = self.jobs.submit("pdf", "book.pdf", io.BytesIO(data), detailed=False)["id"]
        with patch.object(vlm_service, "describe_image", side_effect=InvalidOutput("token limit")):
            self.jobs.run_one()
        self.assertEqual(self.jobs.get(key)["status"], "ready")
        self.assertEqual(self.jobs.get(key)["warnings"], 1)
        with self.db() as db:
            self.assertEqual(db.query(ContentUnitModel).count(), 2)
            self.assertEqual(db.query(AssetModel).count(), 1)

    def test_beyond_sources_fallback_explains_when_grounding_insufficient(self):
        from rag.schemas import FreeformAnswer
        doc = Document(page_content="Agents reflect on feedback.", metadata={
            "evidence_id": "evidence_1", "source_type": "video", "start_time": 2130})
        draft = Answer(claims=[])
        extra = FreeformAnswer(text="Reflexion pairs an Actor, Evaluator, and Self-Reflection memory.")
        with patch("rag.chain.HybridRetriever.invoke", return_value=[doc]), patch.object(
            ollama, "generate", side_effect=[draft, extra]
        ):
            response = RAGChain().process("How does Reflexion work?", beyond_sources=True)
        self.assertEqual(response["grounding"], "INSUFFICIENT")
        self.assertEqual(response["claims"], [])
        self.assertIn("Actor, Evaluator", response["beyond_answer"])
        self.assertEqual(response["answer"], response["beyond_answer"])

    def test_vtt_parser_prefers_subtitles_over_whisper(self):
        import tempfile
        from types import SimpleNamespace
        from ingestion.video.parser import VideoParser, _parse_vtt
        with tempfile.TemporaryDirectory() as folder:
            vtt = Path(folder) / "recording.en.vtt"
            vtt.write_text(
                "WEBVTT\n\n"
                "00:00:02.000 --> 00:00:05.000\n"
                "Reflexion<00:00:03.000><c> agents</c> self-reflect.\n\n"
                "00:00:05.000 --> 00:00:08.000\n"
                "Reflexion agents self-reflect.\n"
                "They store verbal feedback.\n",
                encoding="utf8",
            )
            cues = _parse_vtt(vtt)
            self.assertEqual(cues, [(2, "Reflexion agents self-reflect."), (5, "They store verbal feedback.")])
            video_path = Path(folder) / "recording.mp4"
            video_path.write_bytes(b"stub")
            container = SimpleNamespace(
                streams=SimpleNamespace(audio=[object()], video=[]),
                duration=30 * 1_000_000,
            )
            with patch("ingestion.video.parser.av.open") as opened, \
                 patch("ingestion.video.parser.av.time_base", 1_000_000), \
                 patch("faster_whisper.WhisperModel", side_effect=AssertionError("Whisper should not run")):
                opened.return_value.__enter__.return_value = container
                _, _, parsed = next(VideoParser().batches(video_path, "vid", "Lecture"))
            self.assertIn("Reflexion agents self-reflect.", parsed.units[0].text)
            self.assertIn("They store verbal feedback.", parsed.units[0].text)

    def test_ask_stream_emits_stages_tokens_and_result(self):
        import json
        from fastapi.testclient import TestClient
        from api.main import app

        def fake_answer(question, chat_history=None, document_id=None, beyond_sources=False,
                        on_stage=None, on_token=None):
            if on_stage:
                on_stage("Searching sources…")
            if on_token:
                on_token("Hello ")
                on_token("world")
            return {
                "answer": "Hello world",
                "beyond_answer": "Hello world",
                "claims": [],
                "grounding": "INSUFFICIENT",
                "evidence": [],
                "evidence_docs": ["drop-me"],
            }

        with patch("services.answer_service.answer_service.answer_question", side_effect=fake_answer), \
             TestClient(app) as client:
            res = client.post("/api/ask/stream", json={"question": "How?", "beyond_sources": True})
        self.assertEqual(res.status_code, 200)
        events = [
            json.loads(line.removeprefix("data: "))
            for line in res.text.splitlines()
            if line.startswith("data: ")
        ]
        self.assertIn({"stage": "Searching sources…"}, events)
        self.assertIn({"token": "Hello "}, events)
        result_event = next(e["result"] for e in events if "result" in e)
        self.assertEqual(result_event["answer"], "Hello world")
        self.assertNotIn("evidence_docs", result_event)

    def test_partial_beyond_sources_preserves_both_verified_and_beyond_in_answer(self):
        import json
        from fastapi.testclient import TestClient
        from api.main import app
        from rag.schemas import FreeformAnswer
        doc = Document(page_content="Reflexion uses verbal feedback.", metadata={
            "evidence_id": "evidence_1", "source_type": "pdf", "page": 1})
        draft = Answer(claims=[dict(text="Reflexion uses verbal feedback.", evidence_ids=["evidence_1"])])
        verdict = Verification(coverage="PARTIAL", supported=[1])
        extra = FreeformAnswer(text="The Actor tries an action and the Evaluator scores it.")

        with patch("rag.chain.HybridRetriever.invoke", return_value=[doc]), patch.object(
            ollama, "generate", side_effect=[draft, verdict, extra, draft, verdict, extra]
        ), TestClient(app) as client:
            sync_res = client.post("/api/ask", json={"question": "How does Reflexion work?", "beyond_sources": True}).json()
            stream_text = client.post("/api/ask/stream", json={"question": "How does Reflexion work?", "beyond_sources": True}).text
        stream_res = next(
            json.loads(line.removeprefix("data: "))["result"]
            for line in stream_text.splitlines()
            if line.startswith("data: ") and '"result"' in line
        )
        for payload in (sync_res, stream_res):
            self.assertEqual(payload["grounding"], "PARTIAL")
            self.assertIn("Reflexion uses verbal feedback.", payload["answer"])
            self.assertIn("The Actor tries an action", payload["answer"])
            self.assertEqual(set(sync_res), set(stream_res))
