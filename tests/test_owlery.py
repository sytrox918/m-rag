import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from fastapi.testclient import TestClient

from api.main import app
from api.owlery import public_activity
from config.settings import settings
from services import workspaces
from services.jobs import Jobs
from storage.postgres import initialize, workspace_engine


class OwleryRoutes(unittest.TestCase):
    def test_requires_explicit_session(self):
        client = TestClient(app)
        for path in ("/api/owlery/dashboard", "/api/owlery/source/example"):
            self.assertEqual(client.get(path).status_code, 400)
            response = client.get(path, headers={"X-Study-Session": "missing"})
            self.assertEqual(response.status_code, 404)

    def test_concurrent_streams_keep_their_workspace_and_revision(self):
        def save_and_read(key, goal):
            client = TestClient(app, headers={"X-Study-Session": key})
            body = dict(op="plan", revision=0, goal=goal, scope={}, minutes=30)
            result = client.post("/api/owlery/act", json=body)
            self.assertIn("result", json.loads(result.text.removeprefix("data: ")))
            stale = client.post("/api/owlery/act", json={**body, "goal": "stale"})
            self.assertIn("error", json.loads(stale.text.removeprefix("data: ")))
            return client.get("/api/owlery/dashboard").json()["goal"]

        with tempfile.TemporaryDirectory() as root, patch.object(settings, "DATA_DIR", root), \
                patch.object(Jobs, "start", lambda self: initialize()):
            names = ["Biology", "Math"]
            keys = [workspaces.create(n) for n in names]
            try:
                with ThreadPoolExecutor(max_workers=2) as pool:
                    self.assertEqual(list(pool.map(save_and_read, keys, names)), names)
            finally:
                for key in keys:
                    workspace_engine(workspaces.root() / key).dispose()

    def test_resuming_a_probe_hides_both_answer_keys(self):
        activity = dict(stage="probe", exercise=dict(question="First?", answer="a"),
                        probe=dict(question="Second?", expected="b"))
        public = public_activity(activity)
        self.assertEqual(public["exercise"], {"question": "First?"})
        self.assertEqual(public["probe"], {"question": "Second?"})
        self.assertEqual(activity["probe"]["expected"], "b")

    def test_howler_counts_distinct_consecutive_days_and_reset_is_scoped(self):
        from datetime import date, timedelta
        from api import owlery
        today = date.today()
        plan = dict(events=[], skipped={}, activity=dict(ref=dict(unit_id="a")),
                    skip_streak={"a":dict(date=(today-timedelta(days=1)).isoformat(),days=2),
                                 "b":dict(date=(today-timedelta(days=2)).isoformat(),days=3)})
        with patch.object(owlery.coach, "load", return_value=(4, plan)), \
             patch.object(owlery.coach, "save"), \
             patch.object(owlery.studio, "profiles", return_value=[]), \
             patch.object(owlery.library_service, "library", return_value={}), \
             patch.object(owlery.material, "sources", return_value=[dict(unit_id=k) for k in "ab"]):
            for uid in "aab":
                owlery.run(dict(op="skip", uid=uid, revision=4))
            self.assertEqual(plan["skip_streak"]["a"]["days"], 3)
            self.assertEqual(plan["skip_streak"]["b"]["days"], 1)
            owlery.run(dict(op="reset", uid="a", revision=4))
            self.assertNotIn("a", plan["skipped"])
            self.assertEqual(list(plan["skip_streak"]), ["b"])

    def test_pensieve_rechecks_after_teaching_before_one_save(self):
        from api import owlery
        plan = dict(activity=dict(stage="probe"))
        def advance(p, action, answer=None):
            if action=="teach":
                p["activity"].update(stage="teaching", explanation="Try a diagram.")
            elif action=="ask" and p["activity"]["stage"]=="teaching":
                p["activity"].update(stage="question",exercise=dict(question="A fresh check?",answer="key"))
        with patch.object(owlery.coach, "load", return_value=(4, plan)), \
             patch.object(owlery.coach, "save") as save, \
             patch.object(owlery.coach, "advance", side_effect=advance):
            result = owlery.run(dict(op="advance", revision=4, action="teach", fresh=True, answer="first"))
        save.assert_called_once()
        self.assertEqual(result["stage"], "question")
        self.assertEqual(result["explanation"], "Try a diagram.")
        self.assertEqual(result["exercise"], dict(question="A fresh check?"))

    def test_tutor_chat_includes_neighbors_history_and_no_fixed_seed(self):
        from types import SimpleNamespace
        from api import owlery
        from study import studio

        refs = [
            dict(unit_id="u1", document_id="doc1", source_type="video", source_page=None, start_seconds=60),
            dict(unit_id="u2", document_id="doc1", source_type="video", source_page=None, start_seconds=2130),
            dict(unit_id="u3", document_id="doc1", source_type="video", source_page=None, start_seconds=2160),
        ]
        texts = {
            "u1": "Earlier Reflexion Actor Trajectory Experience details.",
            "u2": "earlier idea of lighting models to self-reflect",
            "u3": "Reflexion diagram: Actor, Self-reflection, stoveburner1 example.",
        }
        distant_unit = SimpleNamespace(
            id="u1", title="Reflexion", text=texts["u1"], ocr_text="", visual_description="",
            document_name="Lecture 1", source_type="video", page=None, slide=None, start_time=60,
        )
        long_context = "x" * 1500
        long_history = [
            {"question": "Explain this page", "answer": "R" * 550, "label": "36:00"},
            {"question": "How does Reflexion work?", "answer": "A" * 550, "label": "35:30"},
        ]

        def fake_passages(items):
            for r in items:
                yield r, texts[r["unit_id"]]

        captured = {}

        def fake_generate(instruction, schema, **kwargs):
            captured["instruction"] = instruction
            captured["kwargs"] = kwargs
            return studio.Response(text="Step-by-step explanation with an example.")

        with patch.object(owlery.library_service, "library", return_value={"doc1": "Lecture 1"}), \
             patch.object(owlery.material, "sources", return_value=refs), \
             patch.object(owlery.material, "passages", side_effect=fake_passages), \
             patch.object(owlery.lecture, "lookup", return_value=None), \
             patch("retrieval.sparse.sparse_retriever.retrieve", return_value=[{"unit": distant_unit, "score": 1.0}]), \
             patch.object(owlery.ollama, "generate", side_effect=fake_generate):
            result = owlery.run(dict(
                op="chat",
                uid="u2",
                text="I still didn't understand it explain each part with an example",
                context=long_context,
                history=long_history,
            ))

        self.assertEqual(result["text"], "Step-by-step explanation with an example.")
        self.assertIsNone(captured["kwargs"].get("seed", "missing"))
        self.assertEqual(captured["kwargs"].get("temperature"), 0.5)
        self.assertEqual(captured["kwargs"].get("num_predict"), 1024)
        payload = json.loads(captured["instruction"].split("\n", 1)[1])
        self.assertIn("lighting models to self-reflect", payload["passage"])
        self.assertIn("stoveburner1", payload["passage"])
        self.assertIn("Earlier Reflexion Actor Trajectory Experience", payload["passage"])
        self.assertEqual(len(payload["history"]), 2)
        self.assertEqual(payload["history"][1]["question"], "How does Reflexion work?")

    def test_ollama_chat_options_omit_seed_and_honor_temperature(self):
        from rag.schemas import Query
        from services.ollama_service import ollama

        sent = {}

        def fake_send(payload):
            sent["payload"] = payload
            return {"response": '{"query": "ok"}', "done_reason": "stop"}

        with patch.object(settings, "OLLAMA_MODEL", "qwen3-vl:4b"), \
             patch.object(ollama, "_send", side_effect=fake_send):
            res = ollama.generate("test", Query, seed=None, temperature=0.5, num_predict=1024)

        self.assertEqual(res.query, "ok")
        options = sent["payload"]["options"]
        self.assertNotIn("seed", options)
        self.assertEqual(options["temperature"], 0.5)
        self.assertEqual(options["num_predict"], 1024)

    def test_tutor_chat_passes_recent_video_frame_image(self):
        from pathlib import Path
        from PIL import Image
        from api import owlery
        from storage.postgres import ContentUnitModel, DocumentModel, SessionLocal
        from study import studio

        with tempfile.TemporaryDirectory() as root, patch.object(settings, "DATA_DIR", root), \
                patch.object(settings, "ASSETS_DIR", str(Path(root) / "assets")):
            key = workspaces.create("Physics")
            token = workspaces.active.set(key)
            try:
                initialize()
                assets_dir = workspaces.assets_dir()
                assets_dir.mkdir(parents=True, exist_ok=True)
                frame = assets_dir / "frame_prev.jpg"
                Image.new("RGB", (64, 64)).save(frame)
                with SessionLocal() as db:
                    db.add(DocumentModel(id="docv", name="Lecture", source_type="video"))
                    db.flush()
                    db.add(ContentUnitModel(
                        id="u_prev", document_id="docv", document_name="Lecture", source_type="video",
                        text="Earlier frame", searchable_text="Earlier frame", start_time=10.0, end_time=25.0,
                        asset_ids=["frame_prev"],
                    ))
                    db.add(ContentUnitModel(
                        id="u_curr", document_id="docv", document_name="Lecture", source_type="video",
                        text="Current speech", searchable_text="Current speech", start_time=25.0, end_time=40.0,
                        asset_ids=[],
                    ))
                    db.commit()
                captured = {}

                def fake_generate(instruction, schema, **kwargs):
                    captured.update(kwargs)
                    return studio.Response(text="Explained from slide image.")

                with patch.object(owlery.lecture, "lookup", return_value=None), \
                     patch.object(owlery.ollama, "generate", side_effect=fake_generate):
                    res = owlery.run(dict(op="chat", uid="u_curr", text="Explain this diagram"))
                self.assertEqual(res["text"], "Explained from slide image.")
                self.assertEqual(captured["image"], frame)
            finally:
                workspaces.active.reset(token)
                workspace_engine(workspaces.root() / key).dispose()

    def test_delete_source_removes_document_assets_jobs_and_plan_references(self):
        import io
        from pathlib import Path
        from PIL import Image
        from api import owlery
        from storage.postgres import AssetModel, ContentUnitModel, DocumentModel, SessionLocal

        with tempfile.TemporaryDirectory() as root, patch.object(settings, "DATA_DIR", root), \
                patch.object(settings, "ASSETS_DIR", str(Path(root) / "assets")), \
                patch.object(Jobs, "start", lambda self: initialize()):
            key = workspaces.create("History")
            token = workspaces.active.set(key)
            try:
                initialize()
                job = owlery.jobs.submit("pdf", "notes.pdf", io.BytesIO(b"%PDF-1.4"))
                doc_id = job["id"]
                assets_dir = workspaces.assets_dir()
                assets_dir.mkdir(parents=True, exist_ok=True)
                img = assets_dir / "img1.jpg"
                Image.new("RGB", (16, 16)).save(img)
                with SessionLocal() as db:
                    db.add(DocumentModel(id=doc_id, name="notes.pdf", source_type="pdf"))
                    db.flush()
                    db.add(ContentUnitModel(
                        id="u_del", document_id=doc_id, document_name="notes.pdf", source_type="pdf",
                        text="World history", searchable_text="World history", page=1, asset_ids=["img1"],
                    ))
                    db.add(AssetModel(id="img1", document_id=doc_id, file_path=str(img), asset_type="image"))
                    db.commit()
                rev, plan = owlery.coach.load()
                plan["scope"][doc_id] = [None, None]
                plan["skipped"]["u_del"] = 9999999999
                plan["activity"] = {"ref": {"unit_id": "u_del", "document_id": doc_id}}
                owlery.coach.save(rev, plan)

                client = TestClient(app, headers={"X-Study-Session": key})
                res = client.delete(f"/api/owlery/source/{doc_id}")
                self.assertEqual(res.status_code, 200)
                self.assertEqual(res.json(), {"ok": True, "deleted": doc_id})
                self.assertFalse(img.exists())
                self.assertFalse((owlery.jobs.root / doc_id).exists())
                with SessionLocal() as db:
                    self.assertIsNone(db.get(DocumentModel, doc_id))
                    self.assertIsNone(db.get(ContentUnitModel, "u_del"))
                    self.assertIsNone(db.get(AssetModel, "img1"))
                _, updated = owlery.coach.load()
                self.assertNotIn(doc_id, updated["scope"])
                self.assertNotIn("u_del", updated["skipped"])
                self.assertIsNone(updated["activity"])
                self.assertEqual(client.delete(f"/api/owlery/source/{doc_id}").status_code, 404)
            finally:
                workspaces.active.reset(token)
                workspace_engine(workspaces.root() / key).dispose()

    def test_delete_and_chat_ignore_broken_zero_passage_documents(self):
        from api import owlery
        from storage.postgres import ContentUnitModel, DocumentModel, SessionLocal
        from study import studio

        with tempfile.TemporaryDirectory() as root, patch.object(settings, "DATA_DIR", root), \
                patch.object(Jobs, "start", lambda self: initialize()):
            key = workspaces.create("CS")
            token = workspaces.active.set(key)
            try:
                initialize()
                with SessionLocal() as db:
                    db.add(DocumentModel(id="doc_empty", name="broken.pdf", source_type="pdf"))
                    db.add(DocumentModel(id="doc_good", name="good.pdf", source_type="pdf"))
                    db.flush()
                    db.add(ContentUnitModel(
                        id="u_good", document_id="doc_good", document_name="good.pdf", source_type="pdf",
                        text="Reflexion loop", searchable_text="Reflexion loop", page=1,
                    ))
                    db.commit()
                with patch.object(owlery.lecture, "lookup", return_value=None), \
                     patch.object(owlery.ollama, "generate", return_value=studio.Response(text="Explained.")):
                    res = owlery.run(dict(op="chat", uid="u_good", text="Explain this page"))
                self.assertEqual(res["text"], "Explained.")
                client = TestClient(app, headers={"X-Study-Session": key})
                deleted = client.delete("/api/owlery/source/doc_empty")
                self.assertEqual(deleted.status_code, 200)
                with SessionLocal() as db:
                    self.assertIsNone(db.get(DocumentModel, "doc_empty"))
            finally:
                workspaces.active.reset(token)
                workspace_engine(workspaces.root() / key).dispose()
