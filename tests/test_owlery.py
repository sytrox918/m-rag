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
