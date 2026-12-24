import tempfile
import unittest
from itertools import count
from unittest.mock import patch

import pymupdf
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from api.main import app
from config.settings import settings
from ingestion.common.batches import batch
from services.jobs import Jobs
from services.ollama_service import ollama, InferenceError
from storage.postgres import Base
from storage.vector_store import vector_store
from study import assessment, material, store


class GuidedStudyTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(settings, "DATA_DIR", folder))
        self.enterContext(patch.object(settings, "ASSETS_DIR", folder))
        engine = create_engine("sqlite:///" + folder + "/tests.db")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = sessionmaker(bind=engine)
        for module in ("api.study", "study.store", "study.material", "services.library_service",
                       "storage.vector_store", "services.jobs"):
            self.enterContext(patch(module + ".SessionLocal", self.db))
        self.jobs = Jobs()
        for module in ("api.main", "api.study", "study.media", "services.previews"):
            self.enterContext(patch(module + ".jobs", self.jobs))
        self.enterContext(patch.object(self.jobs, "start"))
        self.client = self.enterContext(TestClient(app))
        counter = count()

        def generate(prompt, schema, **kwargs):
            if schema is material.Heading:
                return schema(title="Temperature", summary="Compare measurements.")
            if schema is material.Explanation:
                return schema(explanation=prompt.splitlines()[-1])
            if schema is material.Reply:
                return schema(supported="unrelated" not in prompt, slide=1, answer="73 degrees")
            if schema is assessment.Mark:
                return schema(correct="seventy-three" in prompt, feedback="Check the source.")
            if schema in (assessment.Choice, assessment.Exercise):
                options = dict(distractors=["10", "20", "30"]) if schema is assessment.Choice else {}
                return schema(question=f"What was the temperature in trial {next(counter)}?",
                              answer="73", hint="Use the thermometer.", explanation="It reached 73.", **options)
            raise AssertionError(schema)

        self.generate = self.enterContext(patch.object(ollama, "generate", side_effect=generate))
        vector_store.save_batches(iter([batch("book", "book.pdf", "pdf", "First page says 73.", [], page=1),
                                        batch("book", "book.pdf", "pdf", "Second page says 73.", [], page=2)]))
        vector_store.save_document(batch("vid", "lecture.mp4", "video", "A recording about temperature.",
                                         [], start_time=45, end_time=60))

    def start(self, docs=("book",), env="study_room"):
        response = self.client.post("/api/sessions", json={"document_ids": docs, "environment": env})
        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        self.path = "/api/sessions/" + result["session_id"]
        return result

    def event(self, kind, status=200, **fields):
        response = self.client.post(self.path + "/events", json={"type": kind, **fields})
        self.assertEqual(response.status_code, status, response.text)
        return response.json()

    def complete(self, wrong=False):
        self.event("continue")
        self.event("continue")
        if wrong:
            hint = self.event("answer", text="20")
            self.assertIn("thermometer", hint["speech"][0])
            self.assertEqual(hint["awaiting"], "answer")
        result = self.event("answer", text="20" if wrong else "seventy-three")
        self.assertIn("73", result["speech"][0])
        self.assertEqual(self.event("continue")["phase"], "final_questions")
        return self.event("finish_topic")

    def test_interruption_and_summary_resume_exact_segment(self):
        opening = self.start(("book", "vid"))
        self.assertEqual(len(opening["outline"]), 2)
        self.event("answer", 409, text="early")
        teaching = self.event("continue", revision=opening["revision"])
        self.assertEqual(teaching["speech_slides"], [1, 2])
        self.event("raise_hand", 422, segment_index=3)
        self.event("raise_hand", segment_index=1)
        reply = self.event("question", text="What did page 1 say?")
        self.assertEqual(reply["current_source"]["source_page"], 1)
        self.event("summary")
        self.assertEqual(self.event("continue")["phase"], "reply")
        resumed = self.event("continue")
        self.assertEqual(resumed["speech"], teaching["speech"][1:])
        self.assertEqual(resumed["current_slide"], 2)
        self.assertEqual(self.client.get(self.path).json(), resumed)
        self.event("continue", 409, revision=0)
        self.event("raise_hand", segment_index=0)
        deferred = self.event("question", text="unrelated")
        self.assertEqual(deferred["deferred_questions"], ["unrelated"])
        self.event("continue")
        quiz = self.event("continue")
        self.assertEqual(quiz["awaiting"], "answer")
        self.assertNotIn("pending", quiz)
        video = self.event("go_to_topic", topic_index=1)
        self.assertEqual(video["current_source"]["start_seconds"], 45)
        self.assertEqual(video["current_source"]["source_index"], 1)
        self.assertEqual(video["current_slide"], 3)
        self.assertEqual(self.event("go_to_topic", topic_index=0)["phase"], "checkpoint")

    def test_later_question_preview_keeps_current_position(self):
        self.start()
        teaching = self.event("continue")
        self.event("raise_hand", segment_index=0)
        self.generate.side_effect = None
        self.generate.return_value = material.Reply(supported=True, slide=2, answer="It is 73. Extra detail.")
        reply = self.event("question", text="What happens on page 2?")
        self.assertIn("page 2", reply["speech"][0])
        self.assertNotIn("Extra detail", reply["speech"][0])
        self.assertEqual(self.event("continue")["current_slide"], teaching["current_slide"])

    def test_future_video_topic_excludes_other_sources(self):
        state = dict(cursor=0, topic=0, recent=[], outline=[dict(start_slide=1, end_slide=1)],
                     sources=[dict(slide=i, document_id=doc, start_seconds=sec)
                              for i, doc, sec in [(1,"a",0),(2,"a",125),(3,"b",32)]])
        self.generate.side_effect = None
        self.generate.return_value = material.Reply(supported=True, slide=2, answer="A later definition.")
        with patch.object(material, "passages", side_effect=lambda refs: [(ref,"merge rules") for ref in refs]):
            answer, ref = material.answer_question(state, "Explain merge rules")
            self.assertIn("2:05", answer)
            self.assertEqual(ref["slide"], 2)
            self.generate.return_value = material.Reply(supported=True, slide=3, answer="Wrong source.")
            self.assertIsNone(material.answer_question(state, "Explain merge rules"))

    def test_mode_guards_and_session_deletion(self):
        self.start(env="cafe")
        self.event("summary", 409)
        self.event("repeat", 409, topic_index=0)
        self.event("go_to_topic", 409, topic_index=77)
        self.assertEqual(self.client.post(self.path + "/quiz", json={}).status_code, 409)
        self.assertTrue(self.complete()["quiz_available"])
        self.assertEqual(self.event("repeat", topic_index=0)["phase"], "explaining")
        self.assertEqual(self.client.delete(self.path).status_code, 204)
        self.assertEqual(self.client.get(self.path).status_code, 404)
        self.assertEqual(len(self.client.get("/api/library").json()), 2)

    def test_adaptive_quiz_restart_and_history(self):
        self.start()
        ended = self.complete(wrong=True)
        self.assertEqual(ended["topics_to_improve"], [0])
        url = self.path + "/quiz"
        first = self.client.post(url, json={"mode": "new"}).json()
        self.assertEqual(first["focus_topics"][0]["index"], 0)
        self.assertEqual(len(first["questions"]), 5)
        self.assertEqual({q["kind"] for q in first["questions"]}, {"text", "mcq"})
        self.assertTrue(all("answer" not in q and "correct_index" not in q for q in first["questions"]))
        self.assertEqual(self.client.post(url, json={}).status_code, 409)
        answers = [q["options"].index("73") if q["kind"] == "mcq" else "seventy-three"
                   for q in first["questions"]]
        payload = dict(attempt=1, answers=answers)
        answers[0] = "wrong type"
        self.assertEqual(self.client.post(url + "/answers", json=payload).status_code, 422)
        answers[0] = None
        marked = self.client.post(url + "/answers", json=payload)
        self.assertEqual(marked.json()["score"], 4)
        self.assertEqual(self.client.post(url + "/answers", json=payload).status_code, 409)
        second = self.client.post(url, json={"mode": "restart"}).json()
        self.assertEqual(second["attempt"], 2)
        self.assertEqual(first["questions"], second["questions"])
        self.assertEqual(self.client.post(url + "/answers", json=payload).status_code, 409)
        payload["attempt"] = 2
        self.client.post(url + "/answers", json=payload).raise_for_status()
        new = self.client.post(url, json={}).json()
        self.assertEqual(new["focus_topics"], first["focus_topics"])
        self.assertEqual(len(self.client.get(url + "/history").json()), 2)
        self.assertTrue(set(q["question"] for q in new["questions"]).isdisjoint(
            q["question"] for q in first["questions"]))
        self.assertEqual(self.client.get(self.path).json()["lecture_progress"], 1)

    def test_upload_pending_and_original_pdf(self):
        with pymupdf.open() as pdf:
            pdf.new_page().insert_text((40, 40), "Measuring temperatures for the class.")
            payload = pdf.tobytes()
        response = self.client.post("/api/sessions", files={"media": ("course.pdf", payload)},
                                    data={"environment": "lecture_hall"})
        self.assertEqual(response.status_code, 202, response.text)
        path = "/api/sessions/" + response.json()["session_id"]
        with patch("services.ingestion_service.embedding_service.embed_batch", return_value=[[0.] * 384]):
            self.jobs.run_one()
        lesson = self.client.get(path)
        self.assertEqual(lesson.status_code, 200, lesson.text)
        self.assertEqual(lesson.json()["phase"], "opening")
        self.assertEqual(self.client.get(path + "/sources/default.pdf").content, payload)
        self.assertEqual(self.client.get(path + "/sources/0.pdf").content, payload)
        self.assertEqual(self.client.get(path + "/sources/5.pdf").status_code, 404)

    def test_failed_generation_rolls_back_event(self):
        self.start()
        teaching = self.event("continue")
        self.generate.side_effect = InferenceError("offline")
        self.event("continue", 503)
        self.assertEqual(self.client.get(self.path).json(), teaching)

    def test_optimistic_concurrency(self):
        key = self.start()["session_id"]
        from fastapi import HTTPException
        with self.assertRaises(HTTPException):
            with store.edit(key):
                with store.edit(key) as another:
                    another["deferred"] = ["saved"]
        self.assertEqual(store.read(key)["deferred"], ["saved"])

    def test_three_segment_private_lesson_checks_twice(self):
        vector_store.save_batches(iter(batch("extended", "optics.pdf", "pdf", f"Page {i} text.", [], page=i)
                                       for i in range(1, 6)))
        intro = self.start(("extended",))
        self.assertEqual(intro["outline"][0]["teaching_slides"], [1, 3, 5])
        self.assertEqual(self.event("continue")["speech_slides"], [1, 3])
        self.event("raise_hand", segment_index=1)
        self.event("question", text="What did page 1 say?")
        self.assertEqual(self.event("continue")["speech_slides"], [3])
        self.event("continue")
        self.event("summary")
        self.assertEqual(self.event("continue")["phase"], "checkpoint")
        self.event("answer", text="73")
        self.assertEqual(self.event("continue")["speech_slides"], [5])
        self.assertEqual(self.event("continue")["phase"], "checkpoint")
        self.event("answer", text="73")
        self.assertEqual(self.event("continue")["phase"], "final_questions")
        self.assertEqual(self.event("question", text="No more questions.")["phase"], "ended")

    def test_cafe_and_lecture_pacing(self):
        vector_store.save_batches(iter(batch("extended", "optics.pdf", "pdf", f"Page {i} text.", [], page=i)
                                       for i in range(1, 6)))
        for mode, count in (("cafe", 3), ("lecture_hall", 4)):
            intro = self.start(("extended",), env=mode)
            self.assertEqual(len(intro["outline"][0]["teaching_slides"]), count)
            first = self.event("continue")
            self.assertEqual(len(first["speech"]), 3 if mode == "cafe" else 2)
            self.assertFalse(first["summary_available"])

    def test_continue_cancels_raise_hand_and_resumes_segment(self):
        self.start(("book",))
        teaching = self.event("continue")
        listening = self.event("raise_hand", segment_index=0)
        self.assertEqual(listening["phase"], "listening")
        self.assertIn("continue", listening["available_events"])
        resumed = self.event("continue")
        self.assertEqual(resumed["phase"], "explaining")
        self.assertEqual(resumed["speech"], teaching["speech"])
        self.assertEqual(resumed["current_slide"], teaching["current_slide"])

    def test_skip_question_advances_past_teacher_checkpoint(self):
        vector_store.save_batches(iter(batch("skip_pdf", "optics.pdf", "pdf", f"Page {i} text.", [], page=i)
                                       for i in range(1, 4)))
        self.start(("skip_pdf",))
        self.event("continue")
        checkpoint = self.event("continue")
        self.assertEqual(checkpoint["phase"], "checkpoint")
        self.assertIn("skip_question", checkpoint["available_events"])
        next_slide = self.event("skip_question")
        self.assertEqual(next_slide["phase"], "explaining")
        self.assertEqual(next_slide["current_slide"], 3)
        end_checkpoint = self.event("continue")
        self.assertEqual(end_checkpoint["phase"], "checkpoint")
        final = self.event("skip_question")
        self.assertEqual(final["phase"], "final_questions")
        self.assertEqual(final["awaiting"], "question")

    def test_mixed_topics_adapt_to_live_mistakes(self):
        self.start(("book", "vid"))
        self.assertEqual(self.complete(wrong=True)["current_topic"], 1)
        self.event("continue")
        self.event("answer", text="73")
        self.event("continue")
        self.event("finish_topic")
        quiz = self.client.post(self.path + "/quiz", json={}).json()
        indices = [q["topic_index"] for q in quiz["questions"]]
        self.assertGreater(indices.count(0), indices.count(1))
        self.assertIn(1, indices)
        self.assertEqual(quiz["focus_topics"][0]["index"], 0)

    def test_transcription_is_editable_and_does_not_advance(self):
        before = self.start()
        with patch("study.media.transcribe", return_value={"text": "My question"}):
            result = self.client.post(self.path + "/transcribe", files={"audio": ("voice.wav", b"voice")})
        self.assertEqual(result.json()["text"], "My question")
        self.assertEqual(self.client.get(self.path).json(), before)
        with patch("study.media.synthesize", return_value=b"RIFF"):
            audio = self.client.post("/api/tutor-speech", json={"text": "Hello", "rate": 0.9})
            self.assertEqual(audio.headers["content-type"], "audio/wav")

    def test_source_routes_and_input_validation(self):
        self.assertEqual(self.client.post("/api/sessions", json={"document_ids": []}).status_code, 422)
        self.assertEqual(self.client.post("/api/sessions", json={"document_ids": ["missing"]}).status_code, 404)
        self.start(("vid", "book"))
        self.assertEqual(self.client.get(self.path + "/sources/0.pdf").status_code, 404)
        chunks = self.client.post("/api/lecture-chunks", json={"document_ids": ["vid", "book"]}).json()
        self.assertEqual([c["source_index"] for c in chunks["lecture_chunks"]], [0, 1, 1])
        self.assertEqual(chunks["lecture_chunks"][0]["start_seconds"], 45)
