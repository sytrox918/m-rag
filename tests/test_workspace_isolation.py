import io
import tempfile
import unittest
from unittest.mock import patch

from config.settings import settings
from services import workspaces
from services.jobs import jobs
from storage.postgres import initialize, workspace_engine
from study import store, studio


class WorkspaceIsolation(unittest.TestCase):
    def test_previous_delete_only_removes_legacy_workspace_from_owlery(self):
        from fastapi.testclient import TestClient
        from api.main import app
        with tempfile.TemporaryDirectory() as root, patch.object(settings, "DATA_DIR", root), \
                patch("services.library_service.library", return_value={"doc":"Old"}), \
                patch.object(jobs, "start"), TestClient(app) as client:
            other = workspaces.create("Math")
            url = "/api/owlery/manage"
            self.assertIn("previous", client.get("/api/workspaces").json())
            self.assertEqual(client.post(url, json={"op":"delete"}).status_code, 400)
            headers = {"X-Study-Session":"previous"}
            self.assertEqual(client.post(url, json={"op":"delete"}, headers=headers).status_code, 200)
            self.assertEqual(client.get("/api/workspaces").json(), {other:"Math"})
            self.assertEqual(client.get("/api/owlery/dashboard", headers=headers).status_code, 404)

    def test_independent_jobs_lessons_conversations_and_studio(self):
        with tempfile.TemporaryDirectory() as root, patch.object(settings, "DATA_DIR", root):
            first, second = [workspaces.create(name) for name in ("Math", "Biology")]
            token = workspaces.active.set(first)
            try:
                initialize()
                first_job = jobs.submit("pdf", "math.pdf", io.BytesIO(b"shared"))
                lesson = store.create([first_job["id"]], "study_room")
                studio.create("Learner", "Drawing")
                workspaces.update_conversation(None, "General", [{"content": "matrix"}], append=True)
                first_folder = jobs.root
                workspaces.active.set(second)
                initialize()
                self.assertEqual(jobs.list(), [])
                self.assertEqual(store.sessions(), [])
                self.assertEqual(studio.profiles(), [])
                self.assertEqual(workspaces.conversations(None), {"General": []})
                second_job = jobs.submit("pdf", "biology.pdf", io.BytesIO(b"shared"))
                self.assertEqual(first_job["id"], second_job["id"])
                self.assertNotEqual(first_folder, jobs.root)
                self.assertEqual(jobs.get(first_job["id"])["name"], "biology.pdf")
                workspaces.active.set(first)
                self.assertEqual(jobs.get(first_job["id"])["name"], "math.pdf")
                self.assertEqual(store.read(lesson["session_id"])["phase"], "preparing")
                self.assertEqual(workspaces.conversations(None)["General"][0]["content"], "matrix")
            finally:
                for key in (first, second):
                    workspaces.active.set(key)
                    workspace_engine(workspaces.data_dir()).dispose()
                workspaces.active.reset(token)
