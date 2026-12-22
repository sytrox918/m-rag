from collections import defaultdict
import time
import unittest
from unittest.mock import patch

from study import lecture, coach


class LecturePlan(unittest.TestCase):
    def setUp(self):
        self.refs = [dict(document_id="lecture", source_type="video", unit_id=str(i),
                          source_name="Lecture: Compression", start_seconds=15*i,
                          end_seconds=15*(i+1), slide=i+1) for i in range(10)]
        self.graph = dict(nodes={}, bridges=[], history=[])
        self.plan = dict(minutes=20, scope={}, goal="", events=[], skipped={}, exam=None)
        self.stats = defaultdict(lambda: dict(correct=0, tests=0, taught=False, outcome=None, last=0))
        self.nodes = {
            "first":dict(ref=self.refs[2], title="Vocabulary", until=75, parents=[], mastery=.2),
            "next":dict(ref=self.refs[6], title="Compression", until=135, parents=["first"], mastery=.2)
        }

    def schedule(self, status="ready"):
        result = dict(status=status)
        if status == "ready":
            result["nodes"] = self.nodes
        with patch.object(lecture, "prepare", return_value=result):
            return lecture.schedule(self.plan,self.refs,self.refs,self.graph,self.stats)

    def test_concept_queue_orders_prerequisites_and_retains_clips(self):
        selected, rows, graph, _ = self.schedule()
        self.assertEqual([r["uid"] for r in rows], ["2","6"])
        self.assertEqual(len(selected), 2)
        self.assertEqual(len(self.refs), 10)
        self.assertEqual(self.refs[6]["concept_end"], 135)
        self.assertEqual(graph["nodes"]["next"]["parents"], ["first"])
        self.assertEqual(rows[0]["reason"], "New concept")

    def test_no_segment_fallback_on_failure_or_pending(self):
        for status in ("running", "error"):
            self.assertEqual(self.schedule(status)[1], [])

    def test_skipped_foundation_delays_dependent(self):
        self.plan["skipped"]["2"]=time.time()+3600
        self.assertEqual(self.schedule()[1], [])

    def test_completed_anchor_updates_mastery(self):
        self.plan["events"]=[["2","correct",time.time()]]
        self.assertGreater(self.schedule()[2]["nodes"]["first"]["mastery"],.75)

    def test_question_uses_concept_evidence(self):
        with patch.object(coach.assessment, "exercise",return_value={"question":"What?"}) as ask:
            coach.ask(dict(activity=dict(ref=self.refs[2],concept="Vocabulary",text="Several clips")))
            self.assertEqual(ask.call_args.kwargs["evidence"],"Several clips")

    def test_every_transcript_segment_is_processed(self):
        spans=list(lecture.sections(["abc"]*100,limit=100))
        self.assertEqual([i for first,last in spans for i in range(first,last)],list(range(100)))


    def test_earlier_clip_can_be_resumed_without_replacing_concepts(self):
        from api import owlery
        plan = dict(self.plan, activity=dict(stage="teaching",ref=self.refs[0],text="intro"))
        with patch.object(coach,"load",return_value=(1,plan)), patch.object(coach,"save"), \
             patch.object(owlery.library_service,"library",return_value={"lecture":"Compression"}), \
             patch.object(owlery.material,"sources",return_value=self.refs), \
             patch.object(lecture,"lookup",return_value=self.nodes["first"]), \
             patch.object(coach,"start",side_effect=lambda p,*a,mcq:p.update(activity=None)) as start:
            owlery.run(dict(op="start",revision=1,uid="2",reason="New concept"))
            self.assertTrue(start.call_args.kwargs["mcq"])
            self.assertEqual(plan["paused_clip"]["text"],"intro")
            owlery.run(dict(op="resumeClip",revision=1))
            self.assertEqual(plan["activity"]["text"],"intro")
            self.assertFalse(owlery.legacy_clip(plan["activity"]))

